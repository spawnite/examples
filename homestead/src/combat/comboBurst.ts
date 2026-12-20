import {
    addTrait,
    buttonInput,
    createQuery,
    definePlugin,
    defineSystem,
    defineTrait,
    GamepadButton,
    measureLength,
    Phase,
    playClip,
    TransformTrait,
    type Entity,
    type PredictedStep,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    cooldowns,
    defineCooldown,
    startCooldown,
} from "@spawnite/engine/cooldowns";
import { ComboTrait, readComboLevel } from "./combo";
import {
    readSkillPress,
    SkillName,
    strikeArea,
    type StrikeAreaOptions,
} from "./skillHits";
import {
    findSwing,
    handSwordToSkill,
    holdPose,
    HurtTrait,
    isHurtOrDown,
    SwingName,
    SwingShape,
    swordplay,
    SwordTrait,
} from "./swordplay";
import { stepRest, WeaponTrait } from "./weapons";

//  MapleStory's Hero banks Combo Orbs from hits and spends them all on one
//  skill, and Devil May Cry's style rank spends a meter on a change of
//  state rather than a bigger hit (from memory). So the burst spends every
//  stack, and the level they reach picks a different kind of effect: a
//  shockwave that buys space, blades that fight beside the player, and a
//  storm that pays out.

/** The burst's numbers, in metres and seconds, which the devtools' skill
 *  row tunes live. */
export const burstTuning = {
    /** Level 1: the ring's reach, damage, throw and hit pause. The
     *  monster's own recoil after the throw is the stagger, which ends a
     *  tell. */
    shockRadius: 3,
    shockKnock: 2.2,
    shockPauseSeconds: 0.067,
    /** Seconds the shockwave's slam holds the body. */
    shockSeconds: 0.3,
    /** Level 2: the blades' circle, its width, how long they turn, the
     *  seconds between cuts on one monster, and each cut's damage. */
    orbitRadius: 1.6,
    orbitWidth: 1,
    orbitSeconds: 4,
    orbitCutSeconds: 0.35,
    /** Level 3: the storm's reach, its length, its strikes and each one's
     *  damage. */
    stormRadius: 7,
    stormSeconds: 0.8,
    stormStrikes: 5,
    /** Seconds the storm holds the spin's wind-up before it turns: its
     *  build-up, as the spin's own wind-up is too quick to read. */
    stormCoilSeconds: 0.1,
    stormDamage: 2,
    /** The shockwave's and each blade's cut's damage. */
    damage: 1,
    /** Seconds before the next, from the press. */
    cooldownSeconds: 1,
};

/** What the burst is doing. */
export enum BurstAct {
    Idle = "idle",
    /** The shockwave's slam. */
    Shock = "shock",
    /** The blades circle while the player fights. */
    Orbit = "orbit",
    /** The storm strikes, the body committed. */
    Storm = "storm",
}

/** The cooldown the burst starts at its press. */
export const burstCooldown = defineCooldown("comboBurst");

const burstDefaults = {
    act: BurstAct.Idle as BurstAct,
    /** The level spent, 1 to 3, which picks the effect and its colour. */
    level: 0,
    seconds: 0,
    /** Strikes dealt of this burst. */
    strikes: 0,
    /** Bursts started, so a view plays each once. */
    count: 0,
    isKept: false,
    keptSeconds: 0,
    keptAimX: 0,
    keptAimZ: -1,
};

/** A character's combo burst: its act, its level and its kept press. */
export const ComboBurstTrait = defineTrait("comboBurst", burstDefaults, {
    predicted: true,
});

const bursters = createQuery(
    ComboBurstTrait,
    ComboTrait,
    SwordTrait,
    HurtTrait,
    TransformTrait,
    WeaponTrait,
);
const outward = { x: 0, z: -1 };
const ring = {
    shape: SwingShape.Arc,
    reach: 0,
    width: 0,
    arcRadians: 2 * Math.PI,
};
const middle = { x: 0, z: 0 };
const innerRadius = { value: 0 };

/** Whether `entity` stands inside the blades' circle, which they pass
 *  round rather than through. */
function isInsideOrbit(entity: Entity) {
    const at = entity.get(TransformTrait)?.position;
    if (!at) return true;
    return measureLength(at.x - middle.x, at.z - middle.z) < innerRadius.value;
}

/** Seconds from the press to `level`'s first strike, so each shows its
 *  build-up before its hit. The slam lands at
 *  the plunge clip's contact, the blades cut as they first come round,
 *  and the storm strikes once the spin clip has wound up. */
export function readBurstContactSeconds(level: number) {
    if (level === 2) return burstTuning.orbitCutSeconds;
    if (level === 1) return findSwing(SwingName.Plunge)?.windupSeconds ?? 0;
    return (
        burstTuning.stormCoilSeconds +
        (findSwing(SwingName.Spin)?.windupSeconds ?? 0)
    );
}

/** The act each level plays. */
const levelActs = [
    BurstAct.Idle,
    BurstAct.Shock,
    BurstAct.Orbit,
    BurstAct.Storm,
];

/** A ring's strike: its reach and the skill's numbers. */
type RingStrike = Pick<typeof ring, "reach"> &
    Pick<
        StrikeAreaOptions,
        "damage" | "knock" | "pauseSeconds" | "level" | "isSkipped"
    >;

/** Strikes everything within `reach` of `character`, thrown outward. */
function strikeRing(
    step: PredictedStep,
    character: Entity,
    options: RingStrike,
) {
    ring.reach = options.reach;
    return strikeArea(step, character, {
        skill: SkillName.ComboBurst,
        area: ring,
        aim: outward,
        damage: options.damage,
        knock: options.knock,
        pauseSeconds: options.pauseSeconds,
        level: options.level,
        isSkipped: options.isSkipped,
    });
}

/** Steps each character's combo burst on the player's press. */
function stepBursts(step: PredictedStep) {
    step.updateEachPredicted(
        bursters,
        ([burst, combo, sword, hurt, transform, weapon], character) => {
            const isHurt = isHurtOrDown(character, hurt);
            if (burst.act === BurstAct.Idle) {
                const isPressed = readSkillPress(step, character, {
                    skill: SkillName.ComboBurst,
                    kept: burst,
                    input: comboBurst.inputs.burst,
                    cooldown: burstCooldown,
                    sword,
                    isHurt,
                });
                const level = readComboLevel(combo.stacks);
                if (!isPressed || level === 0) return;
                Object.assign(burst, {
                    act: levelActs[level],
                    level,
                    seconds: 0,
                    strikes: 0,
                    count: burst.count + 1,
                    isKept: false,
                });
                //  Every stack is spent, whatever the level.
                combo.stacks = 0;
                combo.secondsLeft = 0;
                combo.spends += 1;
                //  The press draws the sword, as a swing does. The slam and
                //  the storm hold it to their end, the blades leave it free.
                stepRest(weapon, true, 0);
                startCooldown(step, character, {
                    key: burstCooldown,
                    seconds: burstTuning.cooldownSeconds,
                });
                if (level === 1) {
                    handSwordToSkill(sword);
                    playClip(step, character, "plunge", {
                        lockMovement: true,
                        end: burstTuning.shockSeconds,
                    });
                }
                if (level === 3) {
                    handSwordToSkill(sword);
                    holdPose(step, character, {
                        clip: "spin",
                        seconds: 0,
                        holdSeconds: burstTuning.stormCoilSeconds,
                    });
                }
                return;
            }
            burst.seconds += step.deltaSeconds;
            const contact = readBurstContactSeconds(burst.level) - 1e-6;
            //  A blow before the slam or the storm lands ends it, as a blow
            //  ends a swing's wind-up.
            if (isHurt && burst.act !== BurstAct.Orbit) {
                if (burst.act === BurstAct.Storm || burst.strikes === 0) {
                    burst.act = BurstAct.Idle;
                    sword.isLocked = false;
                    return;
                }
            }
            if (burst.act === BurstAct.Shock) {
                if (burst.strikes === 0 && burst.seconds >= contact) {
                    strikeRing(step, character, {
                        reach: burstTuning.shockRadius,
                        damage: burstTuning.damage,
                        knock: burstTuning.shockKnock,
                        pauseSeconds: burstTuning.shockPauseSeconds,
                        level: burst.level,
                    });
                    burst.strikes = 1;
                }
                if (burst.seconds >= burstTuning.shockSeconds - 1e-6) {
                    burst.act = BurstAct.Idle;
                    sword.isLocked = false;
                }
                return;
            }
            if (burst.act === BurstAct.Orbit) {
                //  A cut each time the blades come round.
                const due = Math.floor(
                    (burst.seconds + 1e-6) / burstTuning.orbitCutSeconds,
                );
                if (burst.strikes < due) {
                    burst.strikes = due;
                    middle.x = transform.position.x;
                    middle.z = transform.position.z;
                    innerRadius.value =
                        burstTuning.orbitRadius - burstTuning.orbitWidth / 2;
                    strikeRing(step, character, {
                        reach:
                            burstTuning.orbitRadius +
                            burstTuning.orbitWidth / 2,
                        damage: burstTuning.damage,
                        knock: 0.1,
                        pauseSeconds: 0.017,
                        level: burst.level,
                        isSkipped: isInsideOrbit,
                    });
                }
                if (burst.seconds >= burstTuning.orbitSeconds - 1e-6)
                    burst.act = BurstAct.Idle;
                return;
            }
            //  The storm's coil held, it turns.
            const coil = burstTuning.stormCoilSeconds;
            if (
                burst.act === BurstAct.Storm &&
                burst.seconds >= coil - 1e-6 &&
                burst.seconds - step.deltaSeconds < coil - 1e-6
            )
                playClip(step, character, "spin", {
                    lockMovement: true,
                    end: burstTuning.stormSeconds - coil,
                });
            //  The storm: its strikes spread evenly through its length.
            const gap = burstTuning.stormSeconds / burstTuning.stormStrikes;
            while (
                burst.strikes < burstTuning.stormStrikes &&
                burst.seconds >= contact + burst.strikes * gap
            ) {
                strikeRing(step, character, {
                    reach: burstTuning.stormRadius,
                    damage: burstTuning.stormDamage,
                    knock: 0.05,
                    pauseSeconds: 0.033,
                    level: burst.level,
                });
                burst.strikes += 1;
            }
            if (burst.seconds >= burstTuning.stormSeconds - 1e-6) {
                burst.act = BurstAct.Idle;
                sword.isLocked = false;
            }
        },
    );
}

/** The combo burst: F, a gamepad's left shoulder or the bar's button
 *  spends every combo stack on its level's effect. */
export const comboBurst = definePlugin(() => ({
    name: "combo-burst",
    requires: [characters, swordplay, cooldowns],
    inputs: {
        //  No touch control of its own: the skill bar's button presses it.
        burst: buttonInput({
            edge: true,
            keys: ["KeyF"],
            gamepad: [GamepadButton.LeftShoulder],
        }),
    },
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, ComboBurstTrait);
    },
    systems: [
        defineSystem({
            name: "burst",
            phase: Phase.Input,
            predicted: true,
            after: [swordplay.systems.swing],
            run: stepBursts,
        }),
    ],
}));
