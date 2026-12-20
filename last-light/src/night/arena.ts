import {
    capsule,
    CharacterTrait,
    characterMovementSettings,
    createQuery,
    DownedTrait,
    findCharacterPlayer,
    GroundTrait,
    measureLength,
    MovementTrait,
    overlapShape,
    pushCharacter,
    QueryCharacters,
    readEach,
    readInput,
    readMoveSpeed,
    ReadOnly,
    readPlayerId,
    readTickIndex,
    readUnixSeconds,
    teleport,
    TransformTrait,
    VelocityTrait,
    With,
    type AuthoritativeStep,
    type Entity,
    type PredictedEntity,
    type PredictedStep,
    type World,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { settleQueuedCoverAt } from "../gathering/nodeEntities";
import { readLanternLight } from "../lantern/lantern";
import { isPineSiege } from "../pine/eventTrait";
import { isUnderWaterAt, readGroundHeight } from "./ground";
import {
    arenaHoldReach,
    readBellAtSeconds,
    readSealedAccounts,
    SiegeStage,
    SiegeTrait,
} from "./siege";
import { arenaPastRim, arenaRiseClear, wallMargin } from "./table";
import { arrival } from "./arrival";
import {
    isInLandingBand,
    listLandings,
    pickLanding,
    type LandingArea,
    type LandingLimit,
    type LandingPoint,
    type LandingRegion,
} from "./landing";

//  The home night's arena: the column's wall, `arenaPastRim` past the
//  light. From the bell to the night's end a defender cannot walk out of
//  the nights they defend, held at the coming line before the wall rises,
//  so nobody escapes their own night by running. From the bell a player
//  off its list cannot walk in, and one inside as it rings is stood
//  outside at once, as the mark's hold stands a marked player outside a
//  claim's light, and while the wall rises nobody stands on its line. A
//  predicted system, so the page and the room agree. A
//  defender is held by their home arena: the nearest of their nights'
//  arenas whose wall or hold's reach they stand within, so a defender on
//  two rosters is never held by both, and never stood out of a
//  neighbour's that overlaps it. A character walking into the wall is
//  held by its move: before the characters' move, the part of a step that
//  would cross the wall is taken out of it, by a push of one step at the
//  rest of the step's velocity, so the move itself stops at the wall. Only
//  one that stands on the wrong side after the move, as one a knockback
//  carried, or one inside as the wall closes, is stood back with a
//  teleport, which costs about 1 M instructions a call in the engine's
//  swept place (measured on the night-cap bench, 2026-11-22). The teleport
//  lands on dry floor clear of every solid, at the floor's height there:
//  a stranger clear of every arena that holds them, a defender at a point
//  legal in every night they defend: the nearest point across the line
//  first, then the floor near it, then a slice of the whole legal area
//  that turns with the tick, as `holdArena` searches.

/** One home night's arena this step, and whether its wall rises now. */
interface Arena {
    siege: Entity;
    defenders: Set<string>;
    x: number;
    z: number;
    wall: number;
    isRising: boolean;
}

//  The characters the hold walks, read alone: each walker's push and
//  landing go through the step, so the passes take no writable record. And
//  the arenas of the step, written in place.
const walkers = createQuery(TransformTrait, With(CharacterTrait));
const sieges = createQuery(ReadOnly(SiegeTrait));
const arenas: Arena[] = [];
const arenaPool: Arena[] = [];
//  The world and tick `arenas` holds, which `steerArena` reads before the
//  move and `holdArena` takes after it in the same tick.
let arenasWorld: World | null = null;
let arenasTick = -1;

/** Reads each home night from its bell to its end into `arenas`. */
function readArenas(step: PredictedStep | AuthoritativeStep) {
    arenasWorld = step.world;
    arenasTick = readTickIndex(step.tick);
    for (const arena of arenas) arenaPool.push(arena);
    arenas.length = 0;
    readEach(step.world, sieges, ([record], siege) => {
        if (
            record.stage !== SiegeStage.Ready &&
            record.stage !== SiegeStage.Wave &&
            record.stage !== SiegeStage.Gap
        )
            return;
        if (!record.lantern || isPineSiege(siege)) return;
        const since = readUnixSeconds(step) - readBellAtSeconds(record);
        const isReady = record.stage === SiegeStage.Ready;
        const light = readLanternLight(step, record.lantern);
        if (!light) return;
        const arena = arenaPool.pop() ?? {
            siege,
            defenders: new Set<string>(),
            x: 0,
            z: 0,
            wall: 0,
            isRising: false,
        };
        arena.siege = siege;
        arena.defenders.clear();
        for (const account of readSealedAccounts(siege))
            arena.defenders.add(account);
        arena.x = light.position.x;
        arena.z = light.position.z;
        arena.wall = light.radius + arenaPastRim;
        arena.isRising =
            isReady && since >= arrival.wall.from && since < arrival.wall.to;
        arenas.push(arena);
    });
}

/** Where a character of `account` standing `away` metres from the middle
 *  of `arena` is held: the distance from the middle it must not pass, and
 *  which way, or undefined where `arena` holds it nowhere. A defender
 *  inside or within the hold's reach past the wall stays inside it, clear
 *  of the line while it rises, and clear of the line of each other night
 *  they defend while that rises. From the bell a player off its list
 *  stays outside it, clear of the line while it rises. */
interface ArenaHold {
    limit: number;
    /** Whether it keeps the character inside the limit, else outside. */
    isInside: boolean;
}
const hold: ArenaHold = { limit: 0, isInside: true };

// The visited walker's standing in each arena, by its place in `arenas`.
const defends: boolean[] = [];
const defenderDistances: number[] = [];

/** Reads whether `account` defends each arena, for one walker's visit. */
function readDefends(account: string) {
    for (let index = 0; index < arenas.length; index++)
        defends[index] = arenas[index].defenders.has(account);
}

const readWallClearance = (arena: Arena) =>
    arena.isRising ? arenaRiseClear + wallMargin : wallMargin;

function readHold(
    index: number,
    away: number,
    home: Arena | undefined,
): ArenaHold | undefined {
    const arena = arenas[index];
    const { wall, isRising } = arena;
    //  The margin past the rise's clearance too, so a move the trim stops
    //  on the limit stays clear of the line through the move's rounding.
    const clearance = readWallClearance(arena);
    if (defends[index]) {
        if (arena === home) {
            if (away > wall + arenaHoldReach) return undefined;
            hold.limit = wall - clearance;
            hold.isInside = true;
            return hold;
        }
        //  Another night they defend keeps them off its line while it
        //  rises, on the side they stand, as the correction does.
        if (!isRising) return undefined;
        hold.isInside = away <= wall;
        hold.limit = hold.isInside ? wall - clearance : wall + clearance;
        return hold;
    }
    //  The list closed at the bell: whoever is off it stays outside.
    if (home !== undefined) return undefined;
    hold.limit = wall + clearance;
    hold.isInside = false;
    return hold;
}

/** Whether `away` metres from an arena's middle keeps to `held`, the
 *  margin's give either way. */
const isWithinHold = (held: ArenaHold, away: number) =>
    held.isInside
        ? away <= held.limit + wallMargin
        : away >= held.limit - wallMargin;

/** The arena that holds `account`'s character at `x`, `z` as a defender:
 *  of the nights it defends whose wall or hold's reach it stands within,
 *  the one it stands least far past, deepest inside where it is inside
 *  several, or undefined. */
function findHomeArena(x: number, z: number) {
    let home: Arena | undefined;
    let least = arenaHoldReach;
    for (let index = 0; index < arenas.length; index++) {
        if (!defends[index]) continue;
        const arena = arenas[index];
        const away = measureLength(x - arena.x, z - arena.z);
        defenderDistances[index] = away;
        const past = away - arena.wall;
        if (past > least || (home && past === least)) continue;
        least = past;
        home = arena;
    }
    return home;
}

/** Metres a second at most the hold's push carries a character back
 *  toward its side of the wall in one step, a sprint's: farther than a
 *  step's reach, the teleport after the move stands it there. */
const holdPushSpeed = 6.25;

//  The step's predicted velocity, written in place.
const predicted = { x: 0, z: 0 };

/** The velocity `character` would move at this step, as the characters'
 *  steer ramps its last toward its input at its acceleration: an
 *  estimate, since the push that holds it replaces the steer for the
 *  step. */
function predictVelocity(character: Entity, deltaSeconds: number) {
    const velocity = character.get(VelocityTrait);
    const move = readInput(character, characters.inputs.move);
    const heading = readInput(character, characters.inputs.heading);
    const push = Math.min(measureLength(move.x, move.y), 1);
    const speed = readMoveSpeed(character) * push;
    //  The input's forward, y, runs down -z at a heading of 0.
    const length = measureLength(move.x, move.y) || 1;
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    const wayX = (move.x * cos - move.y * sin) / length;
    const wayZ = (-move.x * sin - move.y * cos) / length;
    const fromX = velocity?.x ?? 0;
    const fromZ = velocity?.z ?? 0;
    const gapX = wayX * speed - fromX;
    const gapZ = wayZ * speed - fromZ;
    const gap = measureLength(gapX, gapZ);
    const { acceleration } =
        character.get(MovementTrait) ?? characterMovementSettings;
    const share =
        gap > 0 ? Math.min((acceleration * deltaSeconds) / gap, 1) : 0;
    predicted.x = fromX + gapX * share;
    predicted.z = fromZ + gapZ * share;
    return predicted;
}

/** Passes of the trim at most: a trim against one wall can carry a step
 *  across another where two meet, so each pass trims again against every
 *  wall, and a step still crossing one after the last stands still. */
const trimPasses = 3;

/** Trims `velocity`, written in place, so a step of `seconds` from `dx`,
 *  `dz` off `arena`'s middle ends on `held`'s side of its limit, sliding
 *  along it; whether it changed. */
function trimToHold(
    velocity: { x: number; z: number },
    dx: number,
    dz: number,
    away: number,
    held: ArenaHold,
    seconds: number,
) {
    const next = measureLength(
        dx + velocity.x * seconds,
        dz + velocity.z * seconds,
    );
    if (held.isInside ? next <= held.limit : next >= held.limit) return false;
    const outX = dx / away;
    const outZ = dz / away;
    const along = velocity.x * outX + velocity.z * outZ;
    const acrossX = velocity.x - outX * along;
    const acrossZ = velocity.z - outZ * along;
    const across = measureLength(acrossX, acrossZ) * seconds;
    //  The radial speed that ends the step on the limit.
    const reach = Math.sqrt(
        Math.max(held.limit * held.limit - across * across, 0),
    );
    const radial = Math.min(
        Math.max((reach - away) / seconds, -holdPushSpeed),
        holdPushSpeed,
    );
    velocity.x = acrossX + outX * radial;
    velocity.z = acrossZ + outZ * radial;
    return true;
}

/** Takes out of each held character's next move the part that would carry
 *  it across a wall that holds it, before the characters' move: a push of
 *  one step at its predicted velocity with that part removed, so the move
 *  stops at the wall and slides along it. Every arena that holds the
 *  character trims the velocity, in passes, so where two keep-outs meet
 *  the step keeps outside both. The push is the characters' own move, so
 *  it meets every solid as a walk does. A predicted system, so the page
 *  and the room hold it alike. */
export function steerArena(step: PredictedStep) {
    readArenas(step);
    if (arenas.length === 0) return;
    const seconds = step.deltaSeconds;
    if (!(seconds > 0)) return;
    const reach = holdPushSpeed * seconds + 1;
    step.readEachPredicted(walkers, ([{ position }], character) => {
        if (character.has(DownedTrait)) return;
        const player = findCharacterPlayer(step.world, character);
        const account = player ? readPlayerId(player) : "";
        if (!account) return;
        readDefends(account);
        const home = findHomeArena(position.x, position.z);
        let velocity: { x: number; z: number } | null = null;
        let isTrimmed = false;
        for (let pass = 0; pass <= trimPasses; pass++) {
            let isPassTrimmed = false;
            for (let index = 0; index < arenas.length; index++) {
                const arena = arenas[index];
                const dx = position.x - arena.x;
                const dz = position.z - arena.z;
                const outer = arena.wall + readWallClearance(arena) + reach;
                if (Math.abs(dx) > outer || Math.abs(dz) > outer) continue;
                const away = defends[index]
                    ? defenderDistances[index]
                    : measureLength(dx, dz);
                const held = readHold(index, away, home);
                if (!held || away === 0 || Math.abs(away - held.limit) > reach)
                    continue;
                velocity ??= { ...predictVelocity(character, seconds) };
                if (pass === trimPasses) {
                    //  Still crossing a wall after every pass: stand.
                    const next = measureLength(
                        dx + velocity.x * seconds,
                        dz + velocity.z * seconds,
                    );
                    if (held.isInside ? next > held.limit : next < held.limit) {
                        velocity.x = 0;
                        velocity.z = 0;
                        isTrimmed = true;
                    }
                    continue;
                }
                if (trimToHold(velocity, dx, dz, away, held, seconds))
                    isPassTrimmed = isTrimmed = true;
            }
            if (!isPassTrimmed) break;
        }
        if (!isTrimmed || !velocity) return;
        pushCharacter(step, character, {
            velocity: { x: velocity.x, y: 0, z: velocity.z },
            seconds,
        });
    });
}

/** The character the hold walks: its account and where it stands. */
const walker = { account: "", x: 0, z: 0 };

/** Metres past each limit that holds a stranger the hold samples their
 *  floor: a stranger with none clear that near stays put. */
const strangerReach = 8;

//  The walker's legal area, written in place for each search from pools.
const region: LandingRegion = {
    anyOf: [],
    allOf: [],
    bands: [],
    clear: arenaRiseClear,
    edges: [],
    areas: [],
};
const limits: LandingLimit[] = [];
let limitCount = 0;
const areaPool: LandingArea[] = [];
let areaCount = 0;

function clearRegion() {
    region.anyOf.length = 0;
    region.allOf.length = 0;
    region.bands.length = 0;
    region.edges.length = 0;
    region.areas.length = 0;
    limitCount = 0;
    areaCount = 0;
}

/** A circle `radius` round `x`, `z`, from the pool, kept to every limit
 *  or not as `isInside` says. */
function takeLimit(x: number, z: number, radius: number, isInside = true) {
    const limit = (limits[limitCount++] ??= {
        x: 0,
        z: 0,
        radius: 0,
        isInside: true,
    });
    limit.x = x;
    limit.z = z;
    limit.radius = radius;
    limit.isInside = isInside;
    return limit;
}

/** The band from `from` to `to` metres round `x`, `z`, from the pool. */
function takeArea(x: number, z: number, from: number, to: number) {
    const area = (areaPool[areaCount++] ??= { x: 0, z: 0, from: 0, to: 0 });
    area.x = x;
    area.z = z;
    area.from = from;
    area.to = to;
    return area;
}

/** Whether a held defender already stands somewhere they could land. */
function isDefenderPositionLegal() {
    let isInside = false;
    for (let index = 0; index < arenas.length; index++) {
        if (!defends[index]) continue;
        const { wall, isRising } = arenas[index];
        const away = defenderDistances[index];
        if (isRising && isInLandingBand(away - wall, arenaRiseClear))
            return false;
        isInside ||= away <= wall;
    }
    return isInside;
}

/** Writes into `region` where the walker, a defender `home` holds, may
 *  stand: inside a night they defend, 2 m clear of each line of one that
 *  rises. Its edges are those walls, drawn in by the margin or out to the
 *  rise's clearance, and its floor is sampled over their home and each
 *  night of theirs that meets it. */
function readDefenderRegion(home: Arena) {
    clearRegion();
    for (let index = 0; index < arenas.length; index++) {
        if (!defends[index]) continue;
        const { x, z, wall, isRising } = arenas[index];
        region.anyOf.push(takeLimit(x, z, wall));
        if (isRising) {
            region.bands.push(takeLimit(x, z, wall));
            region.edges.push(takeLimit(x, z, wall - arenaRiseClear));
            region.edges.push(takeLimit(x, z, wall + arenaRiseClear));
        } else region.edges.push(takeLimit(x, z, wall - wallMargin));
        if (measureLength(x - home.x, z - home.z) < wall + home.wall)
            region.areas.push(takeArea(x, z, 0, wall));
    }
}

/** Writes into `region` the inside of `home` alone, its rise's clearance
 *  in, for a defender between two rising walls too close to clear both. */
function readHomeRegion(home: Arena) {
    clearRegion();
    const limit = home.wall - (home.isRising ? arenaRiseClear : wallMargin);
    region.anyOf.push(takeLimit(home.x, home.z, limit));
    region.edges.push(takeLimit(home.x, home.z, limit));
    region.areas.push(takeArea(home.x, home.z, 0, limit));
}

/** Whether a walker with no home arena needs to be placed back. */
function isStrangerPositionHeld() {
    for (let index = 0; index < arenas.length; index++) {
        const arena = arenas[index];
        if (defends[index] && !arena.isRising) continue;
        const dx = walker.x - arena.x;
        const dz = walker.z - arena.z;
        const outer = arena.wall + readWallClearance(arena);
        if (Math.abs(dx) > outer || Math.abs(dz) > outer) continue;
        const away = defends[index]
            ? defenderDistances[index]
            : measureLength(dx, dz);
        const held = readHold(index, away, undefined);
        if (held && !isWithinHold(held, away)) return true;
    }
    return false;
}

/** Writes into `region` where the walker, whom no night they defend
 *  holds, may stand: keeping to every arena that holds them. Its edges
 *  are the limits of those they stand within the hold's reach of, and
 *  its floor is sampled `strangerReach` past each on its kept side.
 *  A landing still obeys every arena, even those far from the walker. */
function readStrangerRegion() {
    clearRegion();
    for (let index = 0; index < arenas.length; index++) {
        const arena = arenas[index];
        const away = measureLength(walker.x - arena.x, walker.z - arena.z);
        const held = readHold(index, away, undefined);
        if (!held) continue;
        const { x, z } = arena;
        const { limit, isInside } = held;
        region.allOf.push(takeLimit(x, z, limit, isInside));
        //  An arena far past its hold's reach adds no floor near them.
        if (away > arena.wall + arenaHoldReach) continue;
        region.edges.push(takeLimit(x, z, limit));
        region.areas.push(
            isInside
                ? takeArea(x, z, Math.max(limit - strangerReach, 0), limit)
                : takeArea(x, z, limit, limit + strangerReach),
        );
    }
}

/** The shape the landing is tested with: a character's, lifted over a
 *  step's height, so a root or a pebble is no solid. */
const landingRadius = 0.35;
const landingShape = capsule({ radius: landingRadius, height: 1.4 });
const landingLift = 0.3;
//  Written in place for each test.
const landingAt = { x: 0, y: 0, z: 0 };

/** Whether a character may land at `x`, `z`: dry ground, and no solid
 *  where it would stand, the ground itself apart. */
export function isClearLanding(
    step: PredictedStep | AuthoritativeStep,
    character: Entity,
    x: number,
    z: number,
) {
    if (isUnderWaterAt(step.world, x, z)) return false;
    landingAt.x = x;
    landingAt.y = readGroundHeight(step.world, x, z) + landingLift + 0.7;
    landingAt.z = z;
    if (step.authoritative)
        settleQueuedCoverAt(step, {
            at: landingAt,
            character,
            minimumRadius: landingRadius,
        });
    for (const met of overlapShape(step, {
        shape: landingShape,
        position: landingAt,
        characters: QueryCharacters.Exclude,
        ignore: [character],
    }))
        if (!met.entity.has(GroundTrait)) return false;
    return true;
}

/** The arena of `siege`'s night this tick, its post and its wall, or
 *  undefined where none stands. */
export function findArena(
    step: PredictedStep | AuthoritativeStep,
    siege: Entity,
) {
    const tick = readTickIndex(step.tick);
    if (arenasWorld !== step.world || arenasTick !== tick) readArenas(step);
    return arenas.find((arena) => arena.siege === siege);
}

const landingPoints: LandingPoint[] = [];

/** Stands `character` on the first point of `region` this tick whose
 *  floor is clear, as `listLandings` orders them; none, and it stays. */
/** The holds of each world that could not stand a character as asked:
 *  `fallbacks`, a defender with no point legal in every night they defend,
 *  held in their home's night alone; `misses`, a character no clear point
 *  took, left where it stood for the tick. Each counts once a character a
 *  step, and a bench reads both. */
export interface LandingTally {
    fallbacks: number;
    misses: number;
}

//  An entity is a number, so the world is the weak key.
const landingTallies = new WeakMap<World, LandingTally>();

/** The landing tally of `world`'s holds since it was first counted. */
export function readLandingTally(world: World): Readonly<LandingTally> {
    return { ...readTally(world) };
}

function readTally(world: World) {
    let tally = landingTallies.get(world);
    if (!tally)
        landingTallies.set(world, (tally = { fallbacks: 0, misses: 0 }));
    return tally;
}

function land(step: PredictedStep, character: PredictedEntity, tick: number) {
    const point = pickLanding(
        region,
        walker.x,
        walker.z,
        tick,
        (x, z) => isClearLanding(step, character, x, z),
        landingPoints,
    );
    if (!point) {
        readTally(step.world).misses++;
        return;
    }
    teleport(step, character, {
        position: {
            x: point.x,
            y: readGroundHeight(step.world, point.x, point.z),
            z: point.z,
        },
    });
}

/** Stands each defender who stands outside every night they defend, or on
 *  a rising line of one, at a point legal in all of them, and each other
 *  player back clear of every arena that holds them, on clear dry floor.
 *  It tries the nearest points on the lines that bound them, then the
 *  floor near those, then a slice of the whole legal area that turns with
 *  the tick, `listLandings` in `landing.ts`. Where none clears the
 *  character stays put, and the next tick tries the next slice, so no one
 *  is ever placed in water or a solid. */
export function holdArena(step: PredictedStep) {
    const tick = readTickIndex(step.tick);
    if (arenasWorld !== step.world || arenasTick !== tick) readArenas(step);
    if (arenas.length === 0) return;
    step.readEachPredicted(walkers, ([{ position }], character) => {
        if (character.has(DownedTrait)) return;
        const player = findCharacterPlayer(step.world, character);
        walker.account = player ? readPlayerId(player) : "";
        if (!walker.account) return;
        walker.x = position.x;
        walker.z = position.z;
        readDefends(walker.account);
        const home = findHomeArena(position.x, position.z);
        if (home) {
            if (isDefenderPositionLegal()) return;
            readDefenderRegion(home);
            if (
                listLandings(region, walker.x, walker.z, tick, landingPoints)
                    .length === 0
            ) {
                readTally(step.world).fallbacks++;
                readHomeRegion(home);
            }
        } else {
            if (!isStrangerPositionHeld()) return;
            readStrangerRegion();
        }
        land(step, character, tick);
    });
}
