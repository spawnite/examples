import {
    addTrait,
    buttonInput,
    createQuery,
    definePlugin,
    defineSystem,
    defineTrait,
    DownedTrait,
    Faction,
    GamepadButton,
    measureLength,
    Phase,
    playClip,
    readEach,
    TargetableTrait,
    TransformTrait,
    turnTo,
    type PredictedStep,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    cooldowns,
    defineCooldown,
    startCooldown,
} from "@spawnite/engine/cooldowns";
import {
    fireProjectile,
    projectileKinds,
    ProjectileName,
    projectiles,
} from "./projectiles";
import { readSkillPress, SkillName } from "./skillHits";
import {
    handSwordToSkill,
    HurtTrait,
    isHurtOrDown,
    swordplay,
    SwordTrait,
    swordTuning,
} from "./swordplay";
import { findGroundY } from "./worldDamage";

//  Diablo's Falling Sword and Lost Ark's called strikes mark the ground
//  with a shadow a beat before the blow lands (from memory), so the
//  player reads where it falls. Skyfall picks the nearest monster ahead,
//  so a press in a fight lands on someone without a cursor.

/** Skyfall's numbers, in metres, radians and seconds, which the devtools'
 *  skill row tunes live. */
export const skyfallTuning = {
    /** Seconds the shadow shows before the blade lands. */
    tellSeconds: 0.3,
    /** Metres out, and the cone round the aim, it looks for a monster.
     *  The camera's 32° pitch halves depth on screen, so 120° on the
     *  ground is about 85° on screen side on: the quarter the 4-way
     *  sprite faces. */
    reach: 6,
    coneRadians: (2 * Math.PI) / 3,
    /** Metres along the aim it lands with no monster in the cone. */
    missRange: 4.5,
    /** Metres round where it lands that it strikes. */
    radius: projectileKinds[ProjectileName.Skyfall].burstRadius,
    /** Health each body in its circle loses, before the combo's bonus. */
    damage: projectileKinds[ProjectileName.Skyfall].damage,
    /** Seconds the call holds the body. */
    endSeconds: 0.3,
    /** Seconds before the next, from the press. */
    cooldownSeconds: 3,
};

/** Skyfall's row: the sword raised overhead through the tell, brought
 *  down as the blade lands, then the ease into the idle, which plays on
 *  past the call until the character moves. */
export const skyfallClip = "skyfall";

/** The row's frame the blade lands on: it shows from before the tell ends
 *  to past the tick that lands it.
 *  ponytail: the row is drawn to `skyfallTuning`'s times; a devtools tune
 *  of them lands off its frames until the row is played at a speed. */
export const skyfallContact = 3;

/** What Skyfall is doing. */
export enum SkyfallAct {
    Idle = "idle",
    /** The sword raised to call the blade down. */
    Call = "call",
}

/** The cooldown Skyfall starts at its press. */
export const skyfallCooldown = defineCooldown("skyfall");

const skyfallDefaults = {
    act: SkyfallAct.Idle as SkyfallAct,
    seconds: 0,
    /** Where the blade lands. */
    targetX: 0,
    targetZ: 0,
    /** Calls started, so a view plays each once. */
    count: 0,
    isKept: false,
    keptSeconds: 0,
    keptAimX: 0,
    keptAimZ: -1,
};

/** A character's Skyfall: its act, where it lands and its kept press. */
export const SkyfallTrait = defineTrait("skyfall", skyfallDefaults, {
    predicted: true,
});

const callers = createQuery(SkyfallTrait, SwordTrait, HurtTrait);
const targets = createQuery(TargetableTrait, TransformTrait);
const facingPoint = { x: 0, y: 0, z: 0 };
const found = { x: 0, y: 0, z: 0, distance: Infinity };

/** The nearest standing monster within the reach and cone round the aim
 *  from (x, z), into `found`; `found.distance` stays Infinity with none. */
function findTarget(
    step: PredictedStep,
    from: { x: number; z: number },
    aim: { x: number; z: number },
) {
    found.distance = Infinity;
    const minimumAlong = Math.cos(skyfallTuning.coneRadians / 2);
    readEach(step.world, targets, ([target, transform], entity) => {
        if (target.faction !== Faction.Hostile || entity.has(DownedTrait))
            return;
        const offsetX = transform.position.x - from.x;
        const offsetZ = transform.position.z - from.z;
        const distance = measureLength(offsetX, offsetZ);
        if (distance > skyfallTuning.reach || distance >= found.distance)
            return;
        const along = offsetX * aim.x + offsetZ * aim.z;
        if (along < distance * minimumAlong - 1e-6) return;
        found.x = transform.position.x;
        found.y = transform.position.y;
        found.z = transform.position.z;
        found.distance = distance;
    });
}

const aimed = { x: 0, z: 0 };
const launchFrom = { x: 0, y: 0, z: 0 };

/** Steps each character's Skyfall on the player's press. */
function stepSkyfalls(step: PredictedStep) {
    step.updateEachPredicted(callers, ([call, sword, hurt], character) => {
        const isHurt = isHurtOrDown(character, hurt);
        if (call.act === SkyfallAct.Idle) {
            const isPressed = readSkillPress(step, character, {
                skill: SkillName.Skyfall,
                kept: call,
                input: skyfall.inputs.fall,
                cooldown: skyfallCooldown,
                sword,
                isHurt,
            });
            const at = character.get(TransformTrait)?.position;
            if (!isPressed || !at) return;
            aimed.x = call.keptAimX;
            aimed.z = call.keptAimZ;
            findTarget(step, at, aimed);
            const range =
                found.distance === Infinity
                    ? skyfallTuning.missRange
                    : found.distance;
            //  A monster underfoot still gets the whole tell.
            const landing = Math.max(range, 0.01);
            if (found.distance !== Infinity && found.distance > 0) {
                aimed.x = (found.x - at.x) / found.distance;
                aimed.z = (found.z - at.z) / found.distance;
            }
            Object.assign(call, {
                act: SkyfallAct.Call,
                seconds: 0,
                targetX: at.x + aimed.x * range,
                targetZ: at.z + aimed.z * range,
                count: call.count + 1,
                isKept: false,
            });
            handSwordToSkill(sword);
            facingPoint.x = at.x + aimed.x;
            facingPoint.y = at.y;
            facingPoint.z = at.z + aimed.z;
            turnTo(step, character, facingPoint, { seconds: 0 });
            playClip(step, character, skyfallClip, {
                lockMovement: true,
                end: skyfallTuning.endSeconds,
                speed: swordTuning.tempo,
            });
            //  The blade flies overhead from the body to the point, so it
            //  lands there as the tell ends, however far it is, on the
            //  ground the point stands on: the monster's, or the map's.
            launchFrom.x = at.x;
            launchFrom.z = at.z;
            launchFrom.y =
                found.distance === Infinity
                    ? (findGroundY(step.world, call.targetX, call.targetZ) ??
                      at.y)
                    : found.y;
            fireProjectile(step, character, {
                kind: projectileKinds[ProjectileName.Skyfall],
                from: launchFrom,
                aimX: aimed.x,
                aimZ: aimed.z,
                range: landing,
                speed:
                    (landing * swordTuning.tempo) / skyfallTuning.tellSeconds,
                damage: skyfallTuning.damage,
                burstRadius: skyfallTuning.radius,
            });
            startCooldown(step, character, {
                key: skyfallCooldown,
                seconds: skyfallTuning.cooldownSeconds,
            });
            return;
        }
        //  The row's own clock, as the sword's moves keep it.
        call.seconds += step.deltaSeconds * swordTuning.tempo;
        //  A blow taken ends the call; the blade already called still falls.
        if (isHurt || call.seconds >= skyfallTuning.endSeconds - 1e-6) {
            call.act = SkyfallAct.Idle;
            sword.isLocked = false;
            //  Control comes back with the call, so the ease plays the rest
            //  of the row free, cut by a move, a swing or another skill.
            if (!isHurt)
                playClip(step, character, skyfallClip, {
                    start: skyfallTuning.endSeconds,
                    speed: swordTuning.tempo,
                    stopOnMove: true,
                });
        }
    });
}

/** Skyfall: C, a gamepad's left trigger or the bar's button calls a
 *  blade down on the nearest monster ahead. */
export const skyfall = definePlugin(() => ({
    name: "skyfall",
    requires: [characters, swordplay, cooldowns, projectiles],
    inputs: {
        //  No touch control of its own: the skill bar's button presses it.
        fall: buttonInput({
            edge: true,
            keys: ["KeyC"],
            gamepad: [GamepadButton.LeftTrigger],
        }),
    },
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, SkyfallTrait);
    },
    systems: [
        defineSystem({
            name: "fall",
            phase: Phase.Input,
            predicted: true,
            after: [swordplay.systems.swing],
            before: [projectiles.systems.fly],
            run: stepSkyfalls,
        }),
    ],
}));
