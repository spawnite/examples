import {
    addTrait,
    buttonInput,
    CharacterControllerTrait,
    CharacterTrait,
    createQuery,
    definePlugin,
    defineSystem,
    defineTrait,
    endPush,
    GamepadButton,
    Phase,
    pushCharacter,
    readSceneGravity,
    readTrait,
    TransformTrait,
    turnTo,
    type Entity,
    type PredictedEntity,
    type PredictedStep,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    cooldowns,
    defineCooldown,
    startCooldown,
} from "@spawnite/engine/cooldowns";
import { Vector3 } from "three";
import { adventurerJump } from "./adventurer";
import { ComboTrait, comboTuning, readComboLevel } from "./combo";
import { markSkill, readSkillPress, SkillName, strikeArea } from "./skillHits";
import {
    handSwordToSkill,
    holdPose,
    HurtTrait,
    isHurtOrDown,
    SwingShape,
    swordplay,
    type SwordState,
    SwordTrait,
    swordTuning,
} from "./swordplay";

//  Devil May Cry's Helm Breaker (from memory), started from a small hop
//  in place so it chains out of the sword's string, as the light and
//  heavy cuts of an action game's string end in a jumping finisher: a
//  short coil, a hop, and the blade cut down through what stands in front.

/** The hop strike's numbers, in metres and seconds, which the devtools'
 *  skill row tunes live. */
export const hopStrikeTuning = {
    /** Seconds the knees bend before the hop: the build-up. */
    coilSeconds: 0.08,
    /** Metres the hop rises over the ground it leaves. */
    hopHeight: 0.4,
    /** Seconds before the top of the hop the sword stands over the head. */
    topSeconds: 0.08,
    /** Seconds past the top the body turns into the cut. */
    turnSeconds: 0.11,
    /** Metres in front the strike reaches and its arc. Each combo level
     *  adds to the reach, as the heavy moves' reach grows. */
    reach: 1.9,
    arcRadians: (140 * Math.PI) / 180,
    /** Health the strike takes before the combo's bonus, the metres it
     *  knocks a body, and the seconds it holds one still. */
    damage: 8,
    knock: 0.6,
    pauseSeconds: 5 / 60,
    /** Seconds before the next, from the press. */
    cooldownSeconds: 3.5,
};

/** What the hop strike is doing. */
export enum HopStrikeAct {
    Idle = "idle",
    /** The knees bent before the hop. */
    Coil = "coil",
    /** The hop, up to the top. */
    Rise = "rise",
    /** Past the top, the blade coming over, until the feet land. */
    Fall = "fall",
    /** The strike, the landing and the hold. */
    Land = "land",
}

/** The sheet's row: each frame's start in seconds at the drawn pace, the
 *  row's end, and the frame the blade passes through the target on. The
 *  frames are the coil, the take-off, the top, the turn into the cut, the
 *  cut, the strike, the landing and the hold. */
export const hopStrikeRow = {
    clip: "hop-strike",
    frameSeconds: [0, 0.064, 0.152, 0.216, 0.304, 0.368, 0.432, 0.496],
    endSeconds: 0.732,
    strikeFrame: 5,
};

/** Seconds from the press to the strike on open ground under `gravity`:
 *  the coil, then the hop up and down, its build-up. Left out, the
 *  shortest here: the adventurer's pull, heavier than the farm's. */
//  ponytail: the scene's pull taken as 9.81; a scene that sets its own
//  changes the hop's air time, and would pass its pull here.
export function readHopStrikeBuildUpSeconds(
    gravity = 9.81 * adventurerJump.gravityScale,
) {
    const { coilSeconds, hopHeight } = hopStrikeTuning;
    return coilSeconds + 2 * Math.sqrt((2 * hopHeight) / gravity);
}

/** The row's frame that shows `seconds` into it, at the drawn pace. */
export function readHopStrikeFrame(seconds: number) {
    const starts = hopStrikeRow.frameSeconds;
    let frame = 0;
    while (frame + 1 < starts.length && starts[frame + 1] <= seconds + 1e-6)
        frame += 1;
    return frame;
}

/** The cooldown the hop strike starts at its press. */
export const hopStrikeCooldown = defineCooldown("hopStrike");

const hopDefaults = {
    act: HopStrikeAct.Idle as HopStrikeAct,
    /** Seconds into the act: on the world's clock until the landing, then
     *  on the row's, from the strike's frame. */
    seconds: 0,
    aimX: 0,
    aimZ: -1,
    /** Presses, hops and strikes, so a view plays each beat once. */
    count: 0,
    hops: 0,
    strikes: 0,
    isKept: false,
    keptSeconds: 0,
    keptAimX: 0,
    keptAimZ: -1,
};

/** What a character's hop strike holds. */
export type HopState = typeof hopDefaults;

/** A character's hop strike: its act, its aim and its kept press. */
export const HopStrikeTrait = defineTrait("hopStrike", hopDefaults, {
    predicted: true,
});

const strikers = createQuery(
    HopStrikeTrait,
    SwordTrait,
    HurtTrait,
    TransformTrait,
);
const aimed = { x: 0, z: 0 };
const facingPoint = { x: 0, y: 0, z: 0 };
const velocity = new Vector3();
const strikeArc = {
    shape: SwingShape.Arc,
    reach: 0,
    width: 0,
    arcRadians: 0,
};
//  Longer than any hop, which a landing ends first.
const longestAirSeconds = 2;

/** `character`'s own fall, metres a second squared: the scene's pull
 *  times its controller's scale, the engine's default where it lists none. */
const readGravity = (step: PredictedStep, character: Entity) =>
    -readSceneGravity(step.world).y *
    (character.get(CharacterControllerTrait)?.gravityScale ??
        CharacterControllerTrait.schema.gravityScale);

/** Holds the row's `frame` for the step. */
function holdFrame(step: PredictedStep, character: Entity, frame: number) {
    holdPose(step, character, {
        clip: hopStrikeRow.clip,
        seconds: hopStrikeRow.frameSeconds[frame],
        holdSeconds: 2 * step.deltaSeconds,
    });
}

/** Starts the hop strike on a press: turned along the aim, the knees
 *  bending. */
function startHop(
    step: PredictedStep,
    character: PredictedEntity,
    states: { hop: HopState; sword: SwordState },
) {
    const { hop, sword } = states;
    const at = character.get(TransformTrait)?.position;
    if (!at) return;
    Object.assign(hop, {
        act: HopStrikeAct.Coil,
        seconds: 0,
        aimX: hop.keptAimX,
        aimZ: hop.keptAimZ,
        count: hop.count + 1,
        isKept: false,
    });
    handSwordToSkill(sword);
    facingPoint.x = at.x + hop.aimX;
    facingPoint.y = at.y;
    facingPoint.z = at.z + hop.aimZ;
    turnTo(step, character, facingPoint, { seconds: 0 });
    holdFrame(step, character, 0);
    startCooldown(step, character, {
        key: hopStrikeCooldown,
        seconds: hopStrikeTuning.cooldownSeconds,
    });
}

/** Hops straight up at the speed that tops out at the hop's height; the
 *  push holds the feet in place until the landing ends it. */
//  ponytail: the fall is gravity's alone, since `pushCharacter` launches
//  upward but takes no downward speed; a downward push in the engine
//  would let the strike fall faster than the hop rose.
function hopUp(step: PredictedStep, character: Entity, hop: HopState) {
    const gravity = readGravity(step, character);
    velocity.set(0, Math.sqrt(2 * gravity * hopStrikeTuning.hopHeight), 0);
    pushCharacter(step, character, {
        velocity,
        seconds: longestAirSeconds,
        endSpeed: 0,
    });
    hop.hops += 1;
}

/** Strikes in front where the feet landed: an arc the combo's level
 *  widens, its mark, and the push ended. */
function strike(
    step: PredictedStep,
    character: Entity,
    states: { hop: HopState; sword: SwordState },
) {
    const { hop, sword } = states;
    endPush(step, character);
    const stacks = readTrait(character, ComboTrait)?.stacks ?? 0;
    const level = readComboLevel(stacks);
    aimed.x = hop.aimX;
    aimed.z = hop.aimZ;
    strikeArc.reach = hopStrikeTuning.reach + level * comboTuning.reachPerLevel;
    strikeArc.arcRadians = hopStrikeTuning.arcRadians;
    strikeArea(step, character, {
        skill: SkillName.HopStrike,
        area: strikeArc,
        aim: aimed,
        damage:
            hopStrikeTuning.damage *
            (1 + level * comboTuning.finisherDamagePerLevel),
        knock:
            hopStrikeTuning.knock * (1 + level * comboTuning.knockbackPerLevel),
        pauseSeconds: hopStrikeTuning.pauseSeconds,
        hit: 1,
        level,
        sword,
    });
    markSkill(step, character, {
        skill: SkillName.HopStrike,
        area: strikeArc,
        aim: aimed,
        hit: 1,
    });
    hop.strikes += 1;
}

/** Ends the hop strike, the sword free again. */
function endHop(hop: HopState, sword: SwordState) {
    hop.act = HopStrikeAct.Idle;
    sword.isLocked = false;
}

/** Steps each character's hop strike on the player's press. */
function stepHops(step: PredictedStep) {
    step.updateEachPredicted(strikers, ([hop, sword, hurt], character) => {
        const dt = step.deltaSeconds;
        const isHurt = isHurtOrDown(character, hurt);
        if (hop.act === HopStrikeAct.Idle) {
            const isPressed = readSkillPress(step, character, {
                skill: SkillName.HopStrike,
                kept: hop,
                input: hopStrike.inputs.strike,
                cooldown: hopStrikeCooldown,
                sword,
                isHurt,
            });
            if (isPressed) startHop(step, character, { hop, sword });
            return;
        }
        //  A blow taken ends it: the body reels, and gravity takes a hop.
        if (isHurt) {
            endHop(hop, sword);
            return;
        }
        const tuning = hopStrikeTuning;
        if (hop.act === HopStrikeAct.Coil) {
            hop.seconds += dt;
            if (hop.seconds < tuning.coilSeconds - 1e-6) {
                holdFrame(step, character, 0);
                return;
            }
            hop.act = HopStrikeAct.Rise;
            hop.seconds = 0;
            hopUp(step, character, hop);
            holdFrame(step, character, 1);
            return;
        }
        if (hop.act === HopStrikeAct.Rise) {
            hop.seconds += dt;
            const upSpeed = character.get(CharacterTrait)?.verticalSpeed ?? 0;
            if (upSpeed > 0 && hop.seconds < longestAirSeconds) {
                const isTop =
                    upSpeed < readGravity(step, character) * tuning.topSeconds;
                holdFrame(step, character, isTop ? 2 : 1);
                return;
            }
            hop.act = HopStrikeAct.Fall;
            hop.seconds = 0;
        }
        if (hop.act === HopStrikeAct.Fall) {
            const isGrounded = !!character.get(CharacterTrait)?.isGrounded;
            if (!isGrounded && hop.seconds < longestAirSeconds) {
                holdFrame(
                    step,
                    character,
                    hop.seconds < tuning.turnSeconds ? 3 : 4,
                );
                hop.seconds += dt;
                return;
            }
            strike(step, character, { hop, sword });
            hop.act = HopStrikeAct.Land;
            hop.seconds = 0;
        }
        //  The strike's frame, the landing, then the longer hold.
        const row = hopStrikeRow;
        const seconds = row.frameSeconds[row.strikeFrame] + hop.seconds;
        if (seconds >= row.endSeconds - 1e-6) {
            endHop(hop, sword);
            return;
        }
        holdFrame(step, character, readHopStrikeFrame(seconds));
        hop.seconds += dt * swordTuning.tempo;
    });
}

/** The hop strike: V, a gamepad's D-pad down or the bar's button hops
 *  in place and cuts the blade down through what stands in front. */
export const hopStrike = definePlugin(() => ({
    name: "hop-strike",
    requires: [characters, swordplay, cooldowns],
    inputs: {
        //  No touch control of its own: the skill bar's button presses it.
        strike: buttonInput({
            edge: true,
            keys: ["KeyV"],
            gamepad: [GamepadButton.DpadDown],
        }),
    },
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, HopStrikeTrait);
    },
    systems: [
        defineSystem({
            name: "strike",
            phase: Phase.Input,
            predicted: true,
            after: [swordplay.systems.swing],
            run: stepHops,
        }),
    ],
}));
