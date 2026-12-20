import {
    addSpeedModifier,
    addTrait,
    buttonInput,
    createQuery,
    definePlugin,
    defineSpeedModifier,
    defineSystem,
    defineTrait,
    Phase,
    playClip,
    readInput,
    TransformTrait,
    turnTo,
    type PredictedEntity,
    type PredictedStep,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    cooldowns,
    defineCooldown,
    startCooldown,
} from "@spawnite/engine/cooldowns";
import { markSkill, readSkillPress, SkillName, strikeArea } from "./skillHits";
import { readStaffAim, StaffClip } from "./staff";
import { findPickedMonster } from "./mouseGuide";
import {
    handSwordToSkill,
    HurtTrait,
    isHurtOrDown,
    SwingShape,
    swordplay,
    type SwordState,
    SwordTrait,
} from "./swordplay";
import { WeaponName, WeaponTrait, weapons } from "./weapons";

//  The staff's channel on R, the orb's rune mark held on the ground, as
//  Diablo IV's Blizzard and Incinerate, Path of Exile's Righteous Fire
//  and Hades II's Omega casts hold a spell while a key is down (from
//  memory). It draws itself first, its build-up, then pulses on what
//  stands in it until the key is let go or its cap runs out, and bursts.
//  The caster walks slow, as Hades II's staff slows rather than roots.

/** The rune circle's numbers, in metres and seconds, which the devtools'
 *  skill row tunes live. */
export const runeCircleTuning = {
    /** Metres to the nearest monster it draws itself under. */
    range: 7,
    /** Metres ahead along the aim it draws with no monster in range. */
    aheadDistance: 3,
    /** Metres round its middle its pulses strike. */
    radius: 1.8,
    /** Seconds it draws itself, striking nothing: its build-up. A press
     *  let go sooner still draws it whole, then bursts. */
    drawSeconds: 0.4,
    /** Seconds between its pulses, the first as the draw ends. */
    pulseSeconds: 0.45,
    /** Health each pulse takes before the combo's stacks add theirs. */
    damage: 1,
    /** Seconds each pulse holds a struck body still. */
    pulsePauseSeconds: 1 / 60,
    /** Seconds it pulses at most once drawn, then bursts on its own. */
    channelSeconds: 3,
    /** Metres round its middle the burst strikes, its damage, how far it
     *  knocks a body out and how long it holds it still. */
    burstRadius: 2.2,
    burstDamage: 3,
    burstKnock: 0.6,
    burstPauseSeconds: 4 / 60,
    /** The share of the walk's speed left while it channels. */
    speedShare: 0.35,
    /** Seconds before the next, from the press. */
    cooldownSeconds: 4.5,
};

/** What the rune circle is doing. */
export enum RuneAct {
    Idle = "idle",
    /** It draws itself on the ground. */
    Draw = "draw",
    /** It pulses while the key is held. */
    Channel = "channel",
}

//  ponytail: the charged orb's cast, held on its release frame, the staff
//  thrown toward the circle; a channel row of its own would plant the
//  staff's butt and hold the gem high with a loop of light.
/** The row the body holds while it channels, the second it holds, and
 *  the second its recoil plays to at the burst. */
export const runeCircleClip = StaffClip.ChargedOrb;
const holdAt = 0.2;
const recoilTo = 0.42;

/** The cooldown the rune circle starts at its press. */
export const runeCircleCooldown = defineCooldown("runeCircle");

const runeCircleDefaults = {
    act: RuneAct.Idle as RuneAct,
    /** Seconds since the press. */
    seconds: 0,
    /** Its middle on the ground. */
    x: 0,
    y: 0,
    z: 0,
    /** Whether the key was let go, which ends it once it is drawn. */
    isLetGo: false,
    /** Circles drawn, pulses made, bursts and circles a blow ended, so a
     *  view plays each beat once. */
    count: 0,
    pulses: 0,
    bursts: 0,
    breaks: 0,
    isKept: false,
    keptSeconds: 0,
    keptAimX: 0,
    keptAimZ: -1,
};

type RuneCircleState = typeof runeCircleDefaults;

/** A character's rune circle: where it lies, how far it has run, and its
 *  kept press. */
export const RuneCircleTrait = defineTrait("runeCircle", runeCircleDefaults, {
    predicted: true,
});

const casters = createQuery(
    RuneCircleTrait,
    SwordTrait,
    HurtTrait,
    WeaponTrait,
    TransformTrait,
);
const channelSlow = defineSpeedModifier("runeCircle");
const aimed = { x: 0, z: 0 };
const middle = { x: 0, y: 0, z: 0 };
const facingPoint = { x: 0, y: 0, z: 0 };
const ring = {
    shape: SwingShape.Arc,
    reach: 0,
    width: 0,
    arcRadians: 2 * Math.PI,
};

/** Lays the circle under the nearest monster in range, or ahead along
 *  the staff's aim with none or with a hand aiming, and turns the body to
 *  it in its cast pose. */
function startCircle(
    step: PredictedStep,
    character: PredictedEntity,
    states: { circle: RuneCircleState; sword: SwordState },
) {
    const { circle, sword } = states;
    const at = character.get(TransformTrait)?.position;
    if (!at) return;
    const { range, aheadDistance } = runeCircleTuning;
    const isAuto = readStaffAim(step, character, aimed, range);
    const monster = isAuto
        ? findPickedMonster(step.world, character, { range })
        : undefined;
    const under = monster?.get(TransformTrait)?.position;
    Object.assign(circle, {
        act: RuneAct.Draw,
        seconds: 0,
        x: under?.x ?? at.x + aimed.x * aheadDistance,
        y: at.y,
        z: under?.z ?? at.z + aimed.z * aheadDistance,
        isLetGo: false,
        count: circle.count + 1,
        isKept: false,
    });
    handSwordToSkill(sword);
    facingPoint.x = circle.x;
    facingPoint.y = at.y;
    facingPoint.z = circle.z;
    turnTo(step, character, facingPoint, { seconds: 0 });
    playClip(step, character, runeCircleClip, {
        stopOnMove: true,
        hold: true,
        end: holdAt,
    });
    startCooldown(step, character, {
        key: runeCircleCooldown,
        seconds: runeCircleTuning.cooldownSeconds,
    });
}

/** Strikes every body in the circle: a pulse, or the burst. */
function strikeCircle(
    step: PredictedStep,
    character: PredictedEntity,
    states: { circle: RuneCircleState; sword: SwordState },
    isBurst: boolean,
) {
    const { circle, sword } = states;
    const tuning = runeCircleTuning;
    middle.x = circle.x;
    middle.y = circle.y;
    middle.z = circle.z;
    aimed.x = 0;
    aimed.z = -1;
    ring.reach = isBurst ? tuning.burstRadius : tuning.radius;
    strikeArea(step, character, {
        skill: SkillName.RuneCircle,
        area: ring,
        aim: aimed,
        from: middle,
        damage: isBurst ? tuning.burstDamage : tuning.damage,
        knock: isBurst ? tuning.burstKnock : 0,
        pauseSeconds: isBurst
            ? tuning.burstPauseSeconds
            : tuning.pulsePauseSeconds,
        hit: isBurst ? 1 : 0,
        sword,
    });
    if (isBurst)
        markSkill(step, character, {
            skill: SkillName.RuneCircle,
            area: ring,
            aim: aimed,
            from: middle,
            hit: 1,
        });
}

/** Ends the circle: bursting, or broken by a blow or a swap. */
function endCircle(
    step: PredictedStep,
    character: PredictedEntity,
    states: { circle: RuneCircleState; sword: SwordState },
    isBurst: boolean,
) {
    const { circle, sword } = states;
    circle.act = RuneAct.Idle;
    sword.isLocked = false;
    if (!isBurst) {
        circle.breaks += 1;
        return;
    }
    strikeCircle(step, character, states, true);
    circle.bursts += 1;
    playClip(step, character, runeCircleClip, {
        stopOnMove: true,
        start: holdAt,
        end: recoilTo,
    });
}

/** Steps each character's rune circle on the player's held key. */
function stepCircles(step: PredictedStep) {
    step.updateEachPredicted(
        casters,
        ([circle, sword, hurt, weapon], character) => {
            const isHurt = isHurtOrDown(character, hurt);
            if (circle.act === RuneAct.Idle) {
                const isPressed = readSkillPress(step, character, {
                    skill: SkillName.RuneCircle,
                    kept: circle,
                    input: swordplay.inputs.spin,
                    namedInput: runeCircle.inputs.channel,
                    cooldown: runeCircleCooldown,
                    sword,
                    isHurt,
                });
                if (isPressed) startCircle(step, character, { circle, sword });
                return;
            }
            if (isHurt || weapon.held !== WeaponName.Staff) {
                endCircle(step, character, { circle, sword }, false);
                return;
            }
            const tuning = runeCircleTuning;
            circle.seconds += step.deltaSeconds;
            if (!readInput(character, swordplay.inputs.spin))
                circle.isLetGo = true;
            addSpeedModifier(step, character, {
                key: channelSlow,
                more: tuning.speedShare - 1,
                seconds: 2 * step.deltaSeconds,
            });
            if (circle.seconds < tuning.drawSeconds - 1e-6) return;
            if (circle.act === RuneAct.Draw) {
                circle.act = RuneAct.Channel;
                circle.pulses = 0;
                if (circle.isLetGo) {
                    endCircle(step, character, { circle, sword }, true);
                    return;
                }
            }
            const channelled = circle.seconds - tuning.drawSeconds;
            if (circle.isLetGo || channelled >= tuning.channelSeconds - 1e-6) {
                endCircle(step, character, { circle, sword }, true);
                return;
            }
            while (channelled >= circle.pulses * tuning.pulseSeconds - 1e-6) {
                strikeCircle(step, character, { circle, sword }, false);
                circle.pulses += 1;
            }
        },
    );
}

/** The staff's rune circle: R, a gamepad's right trigger or the bar's
 *  button, held, while the staff is in hand. */
export const runeCircle = definePlugin(() => ({
    name: "rune-circle",
    requires: [characters, swordplay, weapons, cooldowns],
    inputs: {
        //  R and the right trigger are the spin's input, which one key may
        //  fill: the circle reads it while the staff is in hand, as the fire
        //  bolt reads Q. This one, with no key, is for the bar and the
        //  wheel, so their press draws the circle and nothing else.
        channel: buttonInput({ edge: true }),
    },
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, RuneCircleTrait);
    },
    systems: [
        defineSystem({
            name: "channel",
            phase: Phase.Input,
            predicted: true,
            after: [swordplay.systems.swing],
            run: stepCircles,
        }),
    ],
}));
