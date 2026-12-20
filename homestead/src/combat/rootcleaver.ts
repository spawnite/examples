import {
    addTrait,
    castRay,
    castShape,
    CharacterTrait,
    createQuery,
    defineEvent,
    definePlugin,
    defineSystem,
    defineTrait,
    DownedTrait,
    emitEvent,
    Faction,
    HealthTrait,
    Phase,
    playClip,
    readEach,
    readInput,
    readTrait,
    RigidBodyType,
    sphere,
    TargetableTrait,
    TransformTrait,
    turnTo,
    type Entity,
    type PredictedStep,
    type World,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    cooldowns,
    defineCooldown,
    isCoolingDown,
    startCooldown,
} from "@spawnite/engine/cooldowns";
import { Vector3 } from "three";
import { cleaveFeel, countDown, hitEffects } from "./hitFeel";
import { isWeaponHeld, WeaponName, weapons, WeaponTrait } from "./weapons";
import { ComboTrait, measureComboDamage } from "./combo";
import {
    type GroundPoint,
    handSwordToSkill,
    holdPose,
    HurtTrait,
    isHurtOrDown,
    readSwordAim,
    swordplay,
    type SwordState,
    SwordTrait,
    swordTuning,
} from "./swordplay";

//  Rootcleaver, the adventurer's one skill: a level strike and a fissure
//  run forward down a lane, as Lost Ark's first Strike Wave cleaved the
//  earth (Amazon Games' Warrior preview, 2021-07-07). The engine's area
//  ability strikes a radius at once, so a lane whose front travels is this
//  game's own system, with the engine's cooldown for its timing.
//  ponytail: a game-side travelling area; a line or a wave shape in the
//  abilities plugin, struck as its front passes, would lift it.

/** What Rootcleaver is doing. */
export enum CleaveAct {
    Idle = "idle",
    /** The blade lifts and gathers, the feet planted. */
    Windup = "windup",
    /** The blade struck: the fissure's front runs down the lane. */
    Front = "front",
    /** The front has ended: the body recovers until control comes back. */
    Recover = "recover",
}

/** The sheet's clip Rootcleaver plays, the way the body faces. */
export const cleaveClip = "cleave";

/** The cooldown Rootcleaver starts at its strike. */
export const cleaveCooldown = defineCooldown("rootcleaver");

const cleaveDefaults = {
    act: CleaveAct.Idle as CleaveAct,
    /** Seconds since the press, the strike's pause left out. */
    seconds: 0,
    /** Seconds the strike holds still. */
    pauseSeconds: 0,
    aimX: 0,
    aimZ: -1,
    /** Where the blade was planted: the lane's start, at the feet. */
    fromX: 0,
    fromY: 0,
    fromZ: 0,
    /** Metres the lane runs before a wall or a drop stops it. */
    laneLength: 0,
    /** Metres the fissure's front has run down the lane. */
    front: 0,
    /** Metres of the lane whose bodies have been struck. */
    checked: 0,
    /** Presses started and strikes landed, so a view starts each beat once. */
    count: 0,
    strikes: 0,
    /** A press kept while the body was busy, its age and its aim. */
    isKept: false,
    keptSeconds: 0,
    keptAimX: 0,
    keptAimZ: -1,
};

/** The fields of `CleaveTrait` a step writes. */
type CleaveState = typeof cleaveDefaults;

/** A character's Rootcleaver: its act, its lane and its front. */
export const CleaveTrait = defineTrait("cleave", cleaveDefaults, {
    predicted: true,
});

/** Rootcleaver's fissure crossed `entity`: the way the fissure ran, the
 *  side of the line the body stands on, the damage, the body's feet, and
 *  whether the blow kills it. */
export const CleaveStruckEvent = defineEvent("cleaveStruck", {
    aimX: 0,
    aimZ: -1,
    sideX: 1,
    sideZ: 0,
    isKill: false,
    damage: 0,
    x: 0,
    y: 0,
    z: 0,
});

/** The fissure's front ran from `startDistance` to `endDistance` down the
 *  lane that starts at (`fromX`, `fromZ`), which the world's marks read. */
export const CleaveAdvancedEvent = defineEvent("cleaveAdvanced", {
    fromX: 0,
    fromY: 0,
    fromZ: 0,
    aimX: 0,
    aimZ: -1,
    startDistance: 0,
    endDistance: 0,
    laneLength: 0,
});

/** A lane's metres along and across. */
export interface CleaveLane {
    length: number;
    width: number;
}

//  ponytail: one radius for every body, as the sword's; a monster's own,
//  read from its capsule, once monsters differ in size.
const bodyRadius = 0.45;

/** Whether a body `radius` round, at `offset` from the lane's start, stands
 *  in `lane` along the unit `aim`. */
export function isInCleaveLane(
    lane: CleaveLane,
    aim: GroundPoint,
    offset: GroundPoint,
    radius = 0.35,
): boolean {
    const along = offset.x * aim.x + offset.z * aim.z;
    const across = offset.x * aim.z - offset.z * aim.x;
    return (
        along > -radius &&
        along < lane.length + radius &&
        Math.abs(across) < lane.width / 2 + radius
    );
}

const laneShape = sphere({ radius: 0.25 });
const fixedBodies = [RigidBodyType.Fixed];
const castFrom = new Vector3();
const castWay = new Vector3();
const down = new Vector3(0, -1, 0);
/** Metres a drop must fall to stop the fissure. */
const dropHeight = 0.6;
/** Metres between the points a lane's ground is read at. */
const groundSpacing = 0.25;

/** The fixed body a lane from `from` along `aim` meets first at the knee,
 *  within `maxLength`, or null. Pooled, as a cast's hit is. */
export function findLaneWall(
    world: World,
    character: Entity,
    from: { x: number; y: number; z: number },
    aim: GroundPoint,
    maxLength = cleaveFeel.laneLength,
) {
    castFrom.set(from.x, from.y + 0.45, from.z);
    castWay.set(aim.x, 0, aim.z);
    return castShape(world, {
        shape: laneShape,
        from: castFrom,
        direction: castWay,
        maxDistance: maxLength,
        ignore: [character],
        bodyTypes: fixedBodies,
    });
}

/** Metres the lane from `from` along `aim` runs: its whole length,
 *  Rootcleaver's unless `maxLength` says, short of the first wall it meets
 *  at the knee or the first drop. */
export function measureLane(
    world: World,
    character: Entity,
    from: { x: number; y: number; z: number },
    aim: GroundPoint,
    maxLength = cleaveFeel.laneLength,
): number {
    const wall = findLaneWall(world, character, from, aim, maxLength);
    const length = wall ? wall.distance : maxLength;
    for (let distance = groundSpacing; distance <= length;) {
        castFrom.set(
            from.x + aim.x * distance,
            from.y + 0.9,
            from.z + aim.z * distance,
        );
        const ground = castRay(world, {
            from: castFrom,
            direction: down,
            maxDistance: 0.9 + dropHeight,
            ignore: [character],
            bodyTypes: fixedBodies,
        });
        if (!ground) return distance - groundSpacing;
        distance = Math.min(length, distance + groundSpacing);
        if (distance === length) break;
    }
    return length;
}

const cleavers = createQuery(
    CleaveTrait,
    SwordTrait,
    HurtTrait,
    TransformTrait,
);
const targets = createQuery(TargetableTrait, TransformTrait);
const aimed = { x: 0, z: 0 };
const facingPoint = { x: 0, y: 0, z: 0 };

/** Plants the feet and starts the gather along `aim`: the lane measured
 *  now, the combo started over, and the sword held. */
function startCleave(
    step: PredictedStep,
    character: Entity,
    cleave: CleaveState,
    sword: SwordState,
    aim: GroundPoint,
) {
    const at = character.get(TransformTrait)?.position;
    if (!at) return;
    Object.assign(cleave, {
        act: CleaveAct.Windup,
        seconds: 0,
        pauseSeconds: 0,
        aimX: aim.x,
        aimZ: aim.z,
        fromX: at.x,
        fromY: at.y,
        fromZ: at.z,
        laneLength: measureLane(step.world, character, at, aim),
        front: 0,
        checked: 0,
        count: cleave.count + 1,
        isKept: false,
    });
    handSwordToSkill(sword);
    facingPoint.x = at.x + aim.x;
    facingPoint.y = at.y;
    facingPoint.z = at.z + aim.z;
    turnTo(step, character, facingPoint, { seconds: 0 });
    playClip(step, character, cleaveClip, {
        lockMovement: true,
        end: cleaveFeel.controlSeconds,
        speed: swordTuning.tempo,
    });
}

/** Strikes each standing hostile body whose middle the front passed this
 *  step, once a cleave, on the step that decides outcomes. */
function strikeCrossed(
    step: PredictedStep,
    cleave: CleaveState,
    sword: SwordState,
    { upTo, damage }: { upTo: number; damage: number },
) {
    const from = cleave.checked;
    cleave.checked = upTo;
    if (!step.authoritative) return;
    readEach(step.world, targets, ([target, transform], entity) => {
        if (target.faction !== Faction.Hostile || entity.has(DownedTrait))
            return;
        const x = transform.position.x - cleave.fromX;
        const z = transform.position.z - cleave.fromZ;
        const along = x * cleave.aimX + z * cleave.aimZ;
        const across = x * cleave.aimZ - z * cleave.aimX;
        if (along <= from || along > upTo) return;
        if (Math.abs(across) > cleaveFeel.laneWidth / 2 + bodyRadius) return;
        //  Knocked to the side of the line it stands on: the left-hand
        //  normal where it stands left of the aim.
        const side = across >= 0 ? 1 : -1;
        const health = readTrait(entity, HealthTrait);
        const isKill = !!health && health.current <= damage;
        emitEvent(
            step,
            CleaveStruckEvent,
            {
                aimX: cleave.aimX,
                aimZ: cleave.aimZ,
                sideX: cleave.aimZ * side,
                sideZ: -cleave.aimX * side,
                isKill,
                damage,
                x: transform.position.x,
                y: transform.position.y,
                z: transform.position.z,
            },
            { entity },
        );
    });
}

/** Runs the front `deltaSeconds` on down the lane, striking what it
 *  crosses and telling the world's marks where it ran. */
function runFront(
    step: PredictedStep,
    character: Entity,
    cleave: CleaveState,
    sword: SwordState,
) {
    const speed = cleaveFeel.laneLength / cleaveFeel.frontSeconds;
    const start = cleave.front;
    cleave.front = Math.min(
        cleave.laneLength,
        (cleave.seconds - cleaveFeel.windupSeconds) * speed,
    );
    const isDone = cleave.front >= cleave.laneLength;
    //  The last step reaches a body's width past the end, so one standing
    //  astride it is crossed.
    strikeCrossed(step, cleave, sword, {
        upTo: isDone ? cleave.laneLength + bodyRadius : cleave.front,
        //  The combo's stacks add theirs to the fissure's blow too.
        damage: measureComboDamage(
            cleaveFeel.damage,
            readTrait(character, ComboTrait)?.stacks ?? 0,
        ),
    });
    if (step.authoritative && cleave.front > start)
        emitEvent(
            step,
            CleaveAdvancedEvent,
            {
                fromX: cleave.fromX,
                fromY: cleave.fromY,
                fromZ: cleave.fromZ,
                aimX: cleave.aimX,
                aimZ: cleave.aimZ,
                startDistance: start,
                endDistance: cleave.front,
                laneLength: cleave.laneLength,
            },
            { entity: character },
        );
    if (isDone) cleave.act = CleaveAct.Recover;
}

/** Steps each character's Rootcleaver on the player's press. */
function stepCleaves(step: PredictedStep) {
    step.updateEachPredicted(cleavers, ([cleave, sword, hurt], character) => {
        const dt = step.deltaSeconds;
        const isHurt = isHurtOrDown(character, hurt);
        //  A press made in a swing waits for it to end, as every skill's.
        const isInSwing = sword.swing > 0 && !sword.isLocked;
        if (cleave.isKept && !isInSwing) {
            cleave.keptSeconds += dt;
            if (cleave.keptSeconds > cleaveFeel.bufferSeconds + 1e-6)
                cleave.isKept = false;
        }
        if (isHurt) {
            //  A blow takes a kept press, and the gather; a fissure
            //  already struck runs on.
            cleave.isKept = false;
            if (cleave.act === CleaveAct.Windup) {
                cleave.act = CleaveAct.Idle;
                sword.isLocked = false;
            }
        }
        if (cleave.act === CleaveAct.Idle) {
            if (
                (readInput(character, weapons.inputs.skill) ||
                    readInput(character, weapons.inputs.cleave)) &&
                !isHurt &&
                isWeaponHeld(character, WeaponName.Sword) &&
                !isCoolingDown(character, cleaveCooldown)
            ) {
                readSwordAim(step, character, aimed);
                cleave.isKept = true;
                cleave.keptSeconds = 0;
                cleave.keptAimX = aimed.x;
                cleave.keptAimZ = aimed.z;
            }
            //  A swap, made or waiting, takes a kept press; a skill holding
            //  the sword lets it age out.
            const weapon = readTrait(character, WeaponTrait);
            if (
                !isWeaponHeld(character, WeaponName.Sword) ||
                (weapon?.isKept && weapon.kept !== WeaponName.Sword)
            )
                cleave.isKept = false;
            const isGrounded =
                character.get(CharacterTrait)?.isGrounded ?? true;
            if (
                !cleave.isKept ||
                !isGrounded ||
                sword.swing > 0 ||
                sword.isLocked
            )
                return;
            aimed.x = cleave.keptAimX;
            aimed.z = cleave.keptAimZ;
            startCleave(step, character, cleave, sword, aimed);
            return;
        }
        if (cleave.pauseSeconds > 0) {
            cleave.pauseSeconds = countDown(cleave.pauseSeconds, dt);
            if (cleave.pauseSeconds === 0 && !isHurt)
                playClip(step, character, cleaveClip, {
                    start: cleave.seconds,
                    end: cleaveFeel.controlSeconds,
                    speed: swordTuning.tempo,
                    lockMovement: true,
                });
            return;
        }
        //  The row's own clock, as the sword's moves keep it: the front
        //  runs on it too, so it leaves the blade as the row strikes.
        cleave.seconds += dt * swordTuning.tempo;
        if (
            cleave.act === CleaveAct.Windup &&
            cleave.seconds >= cleaveFeel.windupSeconds - 1e-6
        ) {
            cleave.act = CleaveAct.Front;
            cleave.seconds = cleaveFeel.windupSeconds;
            cleave.strikes += 1;
            //  A body at the feet is crossed on the front's first step.
            cleave.checked = -bodyRadius;
            startCooldown(step, character, {
                key: cleaveCooldown,
                seconds: cleaveFeel.cooldownSeconds,
            });
            if (hitEffects.pause) {
                cleave.pauseSeconds = cleaveFeel.pauseSeconds;
                holdPose(step, character, {
                    clip: cleaveClip,
                    seconds: cleave.seconds,
                    holdSeconds: cleave.pauseSeconds,
                });
            }
            return;
        }
        if (cleave.act === CleaveAct.Front)
            runFront(step, character, cleave, sword);
        if (
            cleave.act === CleaveAct.Recover &&
            cleave.seconds >= cleaveFeel.controlSeconds - 1e-6
        ) {
            cleave.act = CleaveAct.Idle;
            sword.isLocked = false;
        }
    });
}

/** Rootcleaver: Q, or the HUD's button, plants the sword and sends a
 *  fissure down a lane along the sword's aim, once every 4 s. */
export const rootcleaver = definePlugin(() => ({
    name: "rootcleaver",
    requires: [characters, swordplay, cooldowns, weapons],
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, CleaveTrait);
    },
    systems: [
        defineSystem({
            name: "cleave",
            phase: Phase.Input,
            predicted: true,
            after: [swordplay.systems.swing],
            run: stepCleaves,
        }),
    ],
}));
