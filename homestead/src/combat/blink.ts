import {
    addTrait,
    buttonInput,
    createQuery,
    definePlugin,
    defineSystem,
    defineTrait,
    Phase,
    playClip,
    pushCharacter,
    TransformTrait,
    turnTo,
    type Entity,
    type PredictedStep,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    cooldowns,
    defineCooldown,
    startCooldown,
} from "@spawnite/engine/cooldowns";
import { Vector3 } from "three";
import { dashCut } from "./dashCut";
import { measureLane } from "./rootcleaver";
import { markSkill, readSkillPress, SkillName, strikeArea } from "./skillHits";
import { StaffClip } from "./staff";
import {
    type GroundPoint,
    handSwordToSkill,
    HurtTrait,
    isHurtOrDown,
    SwingShape,
    swordplay,
    type SwordState,
    SwordTrait,
} from "./swordplay";
import { weapons } from "./weapons";

//  The staff's blink on Shift, its answer to the sword's dash cut, as
//  Diablo IV's Teleport, Path of Exile's Flame Dash and Hades II's
//  Witch's Staff sprint move a caster where a fighter darts (from memory).
//  The body goes at the press, so it dodges as the dash does; its hit is
//  the rune it leaves where it stood, which draws itself, then bursts.

/** The blink's numbers, in metres and seconds, which the devtools' skill
 *  row tunes live. */
export const blinkTuning = {
    /** Metres it moves, short of a wall or a drop. */
    length: 3.6,
    /** Seconds the body is gone while it crosses the length. */
    vanishSeconds: 0.1,
    /** Seconds the body stands after it reappears before control comes
     *  back. */
    recoverySeconds: 0.12,
    /** Seconds after it reappears no blow lands either. */
    dodgeGraceSeconds: 0.05,
    /** Seconds from the press until the rune left behind bursts: its
     *  build-up, as it draws itself on the ground. */
    runeSeconds: 0.32,
    /** Metres round the rune its burst strikes. */
    radius: 1.5,
    /** Health the burst takes before the combo's stacks add theirs. */
    damage: 2,
    /** Metres it knocks a body out from the rune. */
    knock: 0.5,
    /** Seconds it holds a struck body still. */
    pauseSeconds: 3 / 60,
    /** Seconds before the next, from the press. */
    cooldownSeconds: 1,
};

/** What the blink is doing. */
export enum BlinkAct {
    Idle = "idle",
    /** The body is gone, crossing the length. */
    Vanish = "vanish",
    /** The body is back and stands until control comes back. */
    Recover = "recover",
}

//  ponytail: the orb's cast from its release, so the staff is thrown out
//  as the body lands; a blink row of its own would crouch into the staff
//  and come apart in motes, then rise from a kneel where it lands.
/** The row the body plays as it reappears, and the second it plays from. */
export const blinkClip = StaffClip.Orb;
const blinkClipFrom = 0.12;
const blinkClipTo = 0.42;

/** The cooldown the blink starts at its press. */
export const blinkCooldown = defineCooldown("blink");

const blinkDefaults = {
    act: BlinkAct.Idle as BlinkAct,
    seconds: 0,
    /** Seconds this blink is gone: its length at its speed. */
    runSeconds: 0,
    aimX: 0,
    aimZ: -1,
    /** Where it left, where the rune lies. */
    fromX: 0,
    fromY: 0,
    fromZ: 0,
    /** Metres this blink moves, short of a wall or a drop. */
    length: 0,
    /** Whether its rune is drawing itself, and the seconds since. */
    isRuneLive: false,
    runeSeconds: 0,
    /** Blinks made and runes burst, so a view plays each beat once. */
    count: 0,
    bursts: 0,
    isKept: false,
    keptSeconds: 0,
    keptAimX: 0,
    keptAimZ: -1,
};

type BlinkState = typeof blinkDefaults;

/** A character's blink: its act, its line, its rune and its kept press. */
export const BlinkTrait = defineTrait("blink", blinkDefaults, {
    predicted: true,
});

const blinkers = createQuery(BlinkTrait, SwordTrait, HurtTrait, TransformTrait);
const facingPoint = { x: 0, y: 0, z: 0 };
const velocity = new Vector3();
const aimed = { x: 0, z: 0 };
const runeAt = { x: 0, y: 0, z: 0 };
const runeRing = {
    shape: SwingShape.Arc,
    reach: 0,
    width: 0,
    arcRadians: 2 * Math.PI,
};

/** Starts the blink along `aim`: the length measured, the rune laid where
 *  the body stands, the sword's chain ended and held, and the body pushed
 *  across while it is gone. */
function startBlink(
    step: PredictedStep,
    character: Entity,
    states: { blink: BlinkState; sword: SwordState },
    aim: GroundPoint,
) {
    const { blink, sword } = states;
    const at = character.get(TransformTrait)?.position;
    if (!at) return;
    const length = measureLane(
        step.world,
        character,
        at,
        aim,
        blinkTuning.length,
    );
    const speed = blinkTuning.length / blinkTuning.vanishSeconds;
    Object.assign(blink, {
        act: BlinkAct.Vanish,
        seconds: 0,
        runSeconds: length / speed,
        aimX: aim.x,
        aimZ: aim.z,
        fromX: at.x,
        fromY: at.y,
        fromZ: at.z,
        length,
        isRuneLive: true,
        runeSeconds: 0,
        count: blink.count + 1,
        isKept: false,
    });
    handSwordToSkill(sword);
    facingPoint.x = at.x + aim.x;
    facingPoint.y = at.y;
    facingPoint.z = at.z + aim.z;
    turnTo(step, character, facingPoint, { seconds: 0 });
    const shownSeconds = blink.runSeconds + blinkTuning.recoverySeconds;
    playClip(step, character, blinkClip, {
        lockMovement: true,
        start: blinkClipFrom,
        end: blinkClipTo,
        speed: (blinkClipTo - blinkClipFrom) / Math.max(shownSeconds, 0.05),
    });
    if (blink.runSeconds > 0)
        pushCharacter(step, character, {
            velocity: velocity.set(aim.x, 0, aim.z).multiplyScalar(speed),
            seconds: blink.runSeconds,
            endSpeed: 0,
        });
}

/** Bursts the rune `blink` left, striking every body round it. */
function burstRune(
    step: PredictedStep,
    character: Entity,
    states: { blink: BlinkState; sword: SwordState },
) {
    const { blink, sword } = states;
    blink.isRuneLive = false;
    blink.bursts += 1;
    aimed.x = blink.aimX;
    aimed.z = blink.aimZ;
    runeAt.x = blink.fromX;
    runeAt.y = blink.fromY;
    runeAt.z = blink.fromZ;
    runeRing.reach = blinkTuning.radius;
    strikeArea(step, character, {
        skill: SkillName.Blink,
        area: runeRing,
        aim: aimed,
        from: runeAt,
        damage: blinkTuning.damage,
        knock: blinkTuning.knock,
        pauseSeconds: blinkTuning.pauseSeconds,
        sword,
    });
    markSkill(step, character, {
        skill: SkillName.Blink,
        area: runeRing,
        aim: aimed,
        from: runeAt,
    });
}

/** Steps each character's blink on the player's press, and its rune. */
function stepBlinks(step: PredictedStep) {
    step.updateEachPredicted(blinkers, ([state, sword, hurt], character) => {
        const dt = step.deltaSeconds;
        if (state.isRuneLive) {
            state.runeSeconds += dt;
            if (state.runeSeconds >= blinkTuning.runeSeconds - 1e-6)
                burstRune(step, character, { blink: state, sword });
        }
        if (state.act === BlinkAct.Idle) {
            const isHurt = isHurtOrDown(character, hurt);
            const isPressed = readSkillPress(step, character, {
                skill: SkillName.Blink,
                kept: state,
                input: dashCut.inputs.dash,
                namedInput: blink.inputs.blink,
                cooldown: blinkCooldown,
                sword,
                isHurt,
            });
            if (!isPressed) return;
            aimed.x = state.keptAimX;
            aimed.z = state.keptAimZ;
            startBlink(step, character, { blink: state, sword }, aimed);
            hurt.dodgeSeconds =
                state.runSeconds + blinkTuning.dodgeGraceSeconds;
            startCooldown(step, character, {
                key: blinkCooldown,
                seconds: blinkTuning.cooldownSeconds,
            });
            return;
        }
        state.seconds += dt;
        if (
            state.act === BlinkAct.Vanish &&
            state.seconds >= state.runSeconds - 1e-6
        ) {
            state.act = BlinkAct.Recover;
            state.seconds = 0;
        }
        if (
            state.act === BlinkAct.Recover &&
            state.seconds >= blinkTuning.recoverySeconds - 1e-6
        ) {
            state.act = BlinkAct.Idle;
            sword.isLocked = false;
        }
    });
}

/** The staff's blink: Shift, a gamepad's East or the bar's button moves
 *  the adventurer along the held move while the staff is in hand, the
 *  input the sword's dash cut reads with the sword. */
export const blink = definePlugin(() => ({
    name: "blink",
    requires: [characters, swordplay, weapons, dashCut, cooldowns],
    inputs: {
        //  Shift and the pad's East are the dash cut's input, which one key
        //  may fill: the blink reads it while the staff is in hand, as the
        //  fire bolt reads Q. This one, with no key, is for the bar, so its
        //  button blinks and nothing else.
        blink: buttonInput({ edge: true }),
    },
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, BlinkTrait);
    },
    systems: [
        defineSystem({
            name: "blink",
            phase: Phase.Input,
            predicted: true,
            after: [swordplay.systems.swing],
            run: stepBlinks,
        }),
    ],
}));
