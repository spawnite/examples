import {
    box,
    createQuery,
    defineCommand,
    definePlugin,
    defineSystem,
    defineTrait,
    destroy,
    findEntity,
    Phase,
    Reach,
    readCommands,
    readEach,
    RigidBodyType,
    setTrait,
    spawn,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { Quaternion } from "three";
import { CarTrait, readCarStance, facingBlueYaw, resetCar } from "../car/car";
import { isInActiveCourt, runEachCourt } from "./courts";
import { prepareServeRebuild, readJoinObstacles } from "../practice/drills";
import { isPrivateMatch } from "../lobby/matchRoomRecord";
import { isAnyCourtInMatch } from "../rules/matchState";
import {
    applyStagedArena,
    clearArenaRebuild,
    isArenaRebuildPending,
    isProductionMatch,
    readAppliedTuning,
    readTuning,
} from "../tuning/tuning";
import {
    ArenaPart,
    buildArena,
    findCourtSpot,
    readArenaNumbers,
    readBoxTurn,
    type ArenaBox,
    type ArenaBoxes,
    type ArenaNumbers,
    type CourtSpotObstacle,
} from "./dimensions";

//  The arena's colliders, spawned by the room from the tuning record's
//  numbers, and spawned again on a rebuild. Every page reads the numbers
//  they stand at from the arena's record, so the court it draws and the
//  ball's flight match the colliders, never a slider not yet applied.

/** The numbers the arena's colliders stand at, and how many times they
 *  were built: the ball's flight is rewritten when the count moves. On an
 *  entity of its own, since a trait of the world entity reaches no page in
 *  a room. */
export const ArenaTrait = defineTrait(
    "courtArena",
    {
        version: 0,
        length: 0,
        width: 0,
        netHeight: 0,
        roofHeight: 0,
        cornerCut: 0,
        topEdge: 0,
        netThickness: 0,
        curveRadius: 0,
    },
    { reach: Reach.Everyone },
);

/** Marks a collider of the arena, by the part it is. */
export const ArenaPieceTrait = defineTrait(
    "courtArenaPiece",
    { part: ArenaPart.Floor },
    { reach: Reach.Everyone },
);

const pieces = createQuery(ArenaPieceTrait);
const arenaRecords = createQuery(ArenaTrait);

/** The arena as it stands: the numbers its colliders were built from, and
 *  how many times it was built, which moves on every rebuild, one at the
 *  same numbers included. */
export interface AppliedArena extends ArenaNumbers {
    version: number;
}

/** The arena as the world's record holds it, or null before it is built
 *  or before the page holds its record. */
export function readArena(world: World): AppliedArena | null {
    const arena = findEntity(world, arenaRecords)?.get(ArenaTrait);
    return arena ? { ...arena } : null;
}

/** Every box of the world's arena as it stands, or null before it is
 *  built: the court's view and the ball's flight read it. */
export function readArenaBoxes(world: World): ArenaBoxes | null {
    const numbers = readArena(world);
    return numbers ? buildArena(numbers) : null;
}

/** Metres between cars a spot is found for. */
const carSpacing = 4;
const placedCars = createQuery(CarTrait, TransformTrait);

/** Where a car may be placed on the half `from` is on, nearest `from`:
 *  inside the court `numbers` describe, clear of the net wall and of every
 *  car but `moving`, with room for the held ball. If omitted, the
 *  obstacles reserve the held ball, and in Serve the tee, for a joining
 *  car. */
export function findFreeCarSpot(
    world: World,
    from: { x: number; z: number },
    {
        numbers = readArena(world) ?? readArenaNumbers(readTuning(world)),
        moving,
        obstacles = readJoinObstacles(world, numbers),
        ignoring = [],
    }: {
        numbers?: ArenaNumbers;
        moving?: Entity;
        obstacles?: readonly CourtSpotObstacle[];
        /** Cars that leave as the step ends, such as bots sent home. */
        ignoring?: readonly Entity[];
    } = {},
): { x: number; z: number } {
    const taken: { x: number; z: number }[] = [];
    readEach(world, placedCars, ([, { position }], car) => {
        if (
            car !== moving &&
            !ignoring.includes(car) &&
            isInActiveCourt(world, car)
        )
            taken.push({ x: position.x, z: position.z });
    });
    const spot = findCourtSpot(numbers, from, taken, {
        radius: readCarStance(readAppliedTuning(world)).footprintRadius,
        spacing: carSpacing,
        obstacles,
    });
    if (!spot)
        throw new Error(
            `No spot on the court for a car near (${from.x}, ${from.z}): the half holds ${taken.length} cars already.`,
        );
    return spot;
}

/** Sets cars down at the nearest legal spot on the new floor. Serve
 *  refits a parked server with its ball after the arena has been built. */
function setCarsDown(step: AuthoritativeStep, numbers: ArenaNumbers) {
    const serve = prepareServeRebuild(step, numbers);
    const cars: Entity[] = [];
    readEach(step.world, placedCars, (_traits, car) => {
        if (isInActiveCourt(step.world, car)) cars.push(car);
    });
    for (const car of cars) {
        if (car === serve?.parked) continue;
        const at = car.get(TransformTrait)?.position;
        if (!at) continue;
        const spot = findFreeCarSpot(
            step.world,
            { x: at.x, z: at.z },
            { numbers, moving: car, obstacles: serve?.obstacles ?? [] },
        );
        //  Upright, facing the net from its half, with the reset's fresh
        //  state: a rebuild is a reset.
        resetCar(step, car, {
            x: spot.x,
            z: spot.z,
            yaw: spot.x < 0 ? facingBlueYaw : -facingBlueYaw,
        });
    }
}

//  ponytail: the room holds each piece's pose as the stream sends it, at
//  the millimetre and a turn's components at the thousandth, so a page's
//  colliders stand where the room's do and a car predicted against a
//  tilted piece replays as the room ran it. A rounding the engine made on
//  the room for a spawned fixed body, as its baked map colliders get,
//  lifts it.

/** `value` at the millimetre, a streamed position's and turn's step. */
function roundAsStreamed(value: number) {
    return Math.round(value * 1000) / 1000 + 0;
}

/** The turn `piece` stands at, each component as the stream sends it. */
function readStreamedTurn(piece: ArenaBox) {
    const turn = readBoxTurn(piece);
    return new Quaternion(
        roundAsStreamed(turn.x),
        roundAsStreamed(turn.y),
        roundAsStreamed(turn.z),
        roundAsStreamed(turn.w),
    );
}

/** Applies the tuning record's staged arena keys and stands the arena
 *  from them: the Rebuild arena button's work. */
export function rebuildArena(step: AuthoritativeStep) {
    applyStagedArena(step);
    standAppliedArena(step);
}

/** Takes the arena's colliders down and stands them again at the arena
 *  keys as applied, and sets every car down at rest on the new court. The
 *  ball's flight follows from `ArenaTrait`'s new version. */
function standAppliedArena(step: AuthoritativeStep) {
    const standing: Entity[] = [];
    readEach(step.world, pieces, (_traits, piece) => standing.push(piece));
    for (const piece of standing) destroy(step, piece);
    const numbers = readArenaNumbers(readAppliedTuning(step.world));
    for (const piece of buildArena(numbers).colliders)
        spawn(step, {
            position: [
                roundAsStreamed(piece.position[0]),
                roundAsStreamed(piece.position[1]),
                roundAsStreamed(piece.position[2]),
            ],
            rotation: readStreamedTurn(piece),
            body: { bodyType: RigidBodyType.Fixed },
            collider: { shape: box({ size: [...piece.size] }) },
            traits: [ArenaPieceTrait({ part: piece.part })],
        });
    runEachCourt(step.world, () => setCarsDown(step, numbers));
    const record = findEntity(step.world, arenaRecords);
    if (record) {
        const version = (record.get(ArenaTrait)?.version ?? 0) + 1;
        setTrait(step, record, ArenaTrait, { version, ...numbers });
    } else spawn(step, { traits: [ArenaTrait({ version: 1, ...numbers })] });
}

/** Why the room refused a Rebuild arena. */
export enum ArenaRefusal {
    /** The arena belongs to a match. */
    InMatch = "in-match",
}

/** Answers each creator's Rebuild arena of this step, and makes the
 *  rebuild a preset that changed an arena key asked for: one rebuild,
 *  however many the step holds. */
function takeRebuildCommands(step: AuthoritativeStep) {
    const pressed = [...readCommands(step, [arenas.commands.rebuildArena])];
    if (pressed.length === 0 && !isArenaRebuildPending(step.world)) return;
    //  The arena stands for every court, so any court's match keeps it.
    const isInMatch = isAnyCourtInMatch(step.world);
    if (isProductionMatch(step.world) || isInMatch) {
        for (const command of pressed) command.refuse(ArenaRefusal.InMatch);
        // A private contest applies its stock arena before it starts. The creator cannot request a rebuild.
        if (
            isPrivateMatch(step.world) &&
            !isInMatch &&
            isArenaRebuildPending(step.world)
        ) {
            standAppliedArena(step);
            clearArenaRebuild(step);
        }
        return;
    }
    //  A press applies the record; a preset's rebuild stands what it
    //  applied, whatever a later write of its tick staged.
    if (pressed.length > 0) rebuildArena(step);
    else standAppliedArena(step);
    clearArenaRebuild(step);
    for (const command of pressed) command.accept();
}

/** The arena: stands the colliders and its record on the room's first
 *  tick, and stands them again on the creator's `rebuildArena`. */
export const arenas = definePlugin(() => ({
    name: "arenas",
    commands: {
        /** Stands the arena again at the tuning record's numbers. */
        rebuildArena: defineCommand(
            {},
            { creator: true, refusals: Object.values(ArenaRefusal) },
        ),
    },
    systems: [
        defineSystem({
            name: "standArena",
            phase: Phase.Rules,
            run: (step: AuthoritativeStep) => {
                if (!findEntity(step.world, arenaRecords)) rebuildArena(step);
            },
        }),
        defineSystem({
            name: "rebuildCommands",
            phase: Phase.Rules,
            answers: ["rebuildArena"],
            run: takeRebuildCommands,
        }),
    ],
}));
