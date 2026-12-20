import {
    addTrait,
    buttonInput,
    createQuery,
    definePlugin,
    defineSystem,
    defineTrait,
    GamepadButton,
    Phase,
    playClip,
    pushCharacter,
    TargetableTrait,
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
import adventurerSheet from "@spawnite/assets/sprites/characters/character-adventurer.json";
import { findLaneWall, measureLane } from "./rootcleaver";
import { markSkill, readSkillPress, SkillName, strikeArea } from "./skillHits";
import {
    type GroundPoint,
    handSwordToSkill,
    HurtTrait,
    isHurtOrDown,
    isInSwingArea,
    SwingShape,
    swordplay,
    type SwordState,
    SwordTrait,
    skillsSwitch,
} from "./swordplay";

//  The dash cut, as Hades' dash-strike and Hyper Light Drifter's dash
//  (from memory): a dart along the held move that nothing can hit,
//  cutting what it crossed. Hades gives its dash no cooldown but a short
//  recovery; here a short cooldown keeps it from replacing the walk.

/** The dash cut's numbers, in metres and seconds, which the devtools'
 *  skill row tunes live. */
export const dashTuning = {
    /** Metres the dash runs, short of a wall or a drop. */
    length: 4,
    /** Seconds the whole length takes. */
    dashSeconds: 0.16,
    /** Seconds the body stands after the dash before control comes back. */
    recoverySeconds: 0.1,
    /** Seconds after the dash no blow lands either. */
    dodgeGraceSeconds: 0.05,
    /** Metres across the cut behind the dash. */
    width: 1.2,
    /** Damage to each body the dash crossed. */
    damage: 2,
    /** Metres the cut knocks a body along the dash. */
    knock: 0.3,
    /** Seconds the cut holds a struck body still. */
    pauseSeconds: 2 / 60,
    /** Seconds before the next, from the press. */
    cooldownSeconds: 1,
};

/** What the dash cut is doing. */
export enum DashAct {
    Idle = "idle",
    /** The body darts along the aim. */
    Dash = "dash",
    /** The dash has ended: the body stands until control comes back. */
    Recover = "recover",
}

/** The sheet's row the dash plays, `dash-<way>` once the adventurer's
 *  sheet holds it: the running cut stands in until then, so the drawing
 *  lands with no change here. */
export const dashClip = adventurerSheet.meta.frameTags.some((tag) =>
    tag.name.startsWith("dash-"),
)
    ? "dash"
    : "running-cut";

/** The cooldown the dash starts at its press. */
export const dashCooldown = defineCooldown("dashCut");

const dashDefaults = {
    act: DashAct.Idle as DashAct,
    seconds: 0,
    /** Seconds this dash runs: its length at the dash's speed. */
    runSeconds: 0,
    aimX: 0,
    aimZ: -1,
    fromX: 0,
    fromY: 0,
    fromZ: 0,
    /** Metres this dash runs, short of a wall or a drop. */
    length: 0,
    /** Dashes started and bodies cut, so a view plays each beat once. */
    count: 0,
    cuts: 0,
    isKept: false,
    keptSeconds: 0,
    keptAimX: 0,
    keptAimZ: -1,
};

type DashState = typeof dashDefaults;

/** The states a dash step writes. */
interface DashSwordStates {
    dash: DashState;
    sword: SwordState;
}

/** A character's dash cut: its act, its line and its kept press. */
export const DashTrait = defineTrait("dashCut", dashDefaults, {
    predicted: true,
});

const dashers = createQuery(DashTrait, SwordTrait, HurtTrait, TransformTrait);
const aimed = { x: 0, z: 0 };
const facingPoint = { x: 0, y: 0, z: 0 };
const velocity = new Vector3();
const lineFrom = { x: 0, y: 0, z: 0 };
/** Metres from the lane's end to the face of what stopped it: the radius of
 *  the sphere `measureLane` casts. */
const laneFront = 0.25;
/** The standing body whose stop ended this dash's lane, while its cut
 *  is struck; undefined otherwise. */
let cutBlocker: Entity | undefined;
const blockerOffset = { x: 0, z: 0 };
const blockerLine = {
    shape: SwingShape.Line,
    reach: 0,
    width: 0,
    arcRadians: 0,
};

/** Whether `entity` stands outside the dash's own strip, `cutLine`, and
 *  is not the body that stopped it: the cut's reach to that body's middle
 *  strikes that body alone. */
function isPastTheStrip(entity: Entity) {
    if (entity === cutBlocker) return false;
    const at = entity.get(TransformTrait)?.position;
    if (!at) return true;
    blockerOffset.x = at.x - lineFrom.x;
    blockerOffset.z = at.z - lineFrom.z;
    return !isInSwingArea(cutLine, aimed, blockerOffset);
}
const cutLine = {
    shape: SwingShape.Line,
    reach: 0,
    width: dashTuning.width,
    arcRadians: 0,
};

/** Starts the dash along `aim`: the line measured, the sword's chain
 *  ended and held, and the body pushed. */
function startDash(
    step: PredictedStep,
    character: Entity,
    states: Pick<DashSwordStates, "dash" | "sword">,
    aim: GroundPoint,
) {
    const { dash, sword } = states;
    const at = character.get(TransformTrait)?.position;
    if (!at) return;
    const length = measureLane(
        step.world,
        character,
        at,
        aim,
        dashTuning.length,
    );
    const speed = dashTuning.length / dashTuning.dashSeconds;
    Object.assign(dash, {
        act: DashAct.Dash,
        seconds: 0,
        runSeconds: length / speed,
        aimX: aim.x,
        aimZ: aim.z,
        fromX: at.x,
        fromY: at.y,
        fromZ: at.z,
        length,
        count: dash.count + 1,
        isKept: false,
    });
    handSwordToSkill(sword);
    facingPoint.x = at.x + aim.x;
    facingPoint.y = at.y;
    facingPoint.z = at.z + aim.z;
    turnTo(step, character, facingPoint, { seconds: 0 });
    playClip(step, character, dashClip, {
        lockMovement: true,
        end: dash.runSeconds + dashTuning.recoverySeconds,
    });
    if (dash.runSeconds > 0)
        pushCharacter(step, character, {
            velocity: velocity.set(aim.x, 0, aim.z).multiplyScalar(speed),
            seconds: dash.runSeconds,
            endSpeed: 0,
        });
}

/** Cuts every body on the line the dash crossed, and marks it. */
//  ponytail: the line is struck as the dash ends, nine frames after its
//  start, rather than as each body is passed; a cut per step's stretch
//  would land them in passing, if a playtest finds the late cut.
function cutLineCrossed(
    step: PredictedStep,
    character: Entity,
    states: Pick<DashSwordStates, "dash" | "sword">,
) {
    //  ponytail: the farm's hook in the combat code, kept to this line:
    //  with the dash cut switched off, the farm's dash is a dodge that
    //  strikes and marks nothing. Drop it with `skillsSwitch`.
    if (!skillsSwitch.isOn(step.world, SkillName.DashCut)) return;
    const { dash, sword } = states;
    aimed.x = dash.aimX;
    aimed.z = dash.aimZ;
    lineFrom.x = dash.fromX;
    lineFrom.y = dash.fromY;
    lineFrom.z = dash.fromZ;
    //  ponytail: a fix kept to this block,
    //  `laneFront`, `isPastTheStrip` and `findLaneWall`: the lane stops
    //  short of a fixed body and a strike counts a body by its middle, so a
    //  cut that ended at the lane's end missed a post or a standing monster
    //  wider than a target's round. The strip keeps the lane's limit, and
    //  the body that stopped it is struck at its middle, whatever its size.
    const isStopped = dash.length < dashTuning.length;
    cutLine.reach = isStopped ? dash.length + laneFront : dash.length;
    cutLine.width = dashTuning.width;
    //  Only a wall at the lane's end stopped it; one past a drop did not.
    const wall = isStopped
        ? findLaneWall(
              step.world,
              character,
              lineFrom,
              aimed,
              dash.length + 0.01,
          )
        : null;
    cutBlocker = wall?.entity.has(TargetableTrait) ? wall.entity : undefined;
    const blockerAt = cutBlocker?.get(TransformTrait)?.position;
    if (blockerAt) {
        const alongX = blockerAt.x - lineFrom.x;
        const alongZ = blockerAt.z - lineFrom.z;
        blockerLine.reach = Math.max(
            cutLine.reach,
            alongX * aimed.x + alongZ * aimed.z,
        );
        blockerLine.width = Math.max(
            cutLine.width,
            2 * Math.abs(alongX * aimed.z - alongZ * aimed.x),
        );
    }
    const struck = strikeArea(step, character, {
        skill: SkillName.DashCut,
        area: blockerAt ? blockerLine : cutLine,
        isSkipped: blockerAt ? isPastTheStrip : undefined,
        aim: aimed,
        from: lineFrom,
        damage: dashTuning.damage,
        knock: dashTuning.knock,
        pauseSeconds: dashTuning.pauseSeconds,
        sword,
    });
    cutBlocker = undefined;
    if (struck > 0) dash.cuts += 1;
    markSkill(step, character, {
        skill: SkillName.DashCut,
        area: cutLine,
        aim: aimed,
        from: lineFrom,
    });
}

/** Steps each character's dash cut on the player's press. */
function stepDashes(step: PredictedStep) {
    step.updateEachPredicted(dashers, ([dash, sword, hurt], character) => {
        const dt = step.deltaSeconds;
        const isHurt = isHurtOrDown(character, hurt);
        if (dash.act === DashAct.Idle) {
            const isPressed = readSkillPress(step, character, {
                skill: SkillName.DashCut,
                kept: dash,
                input: dashCut.inputs.dash,
                cooldown: dashCooldown,
                sword,
                isHurt,
            });
            if (!isPressed) return;
            aimed.x = dash.keptAimX;
            aimed.z = dash.keptAimZ;
            startDash(step, character, { dash, sword }, aimed);
            hurt.dodgeSeconds = dash.runSeconds + dashTuning.dodgeGraceSeconds;
            startCooldown(step, character, {
                key: dashCooldown,
                seconds: dashTuning.cooldownSeconds,
            });
            return;
        }
        //  A blow or a fall ends the dash where it stands, so its cut lands
        //  on no one.
        if (isHurt) {
            dash.act = DashAct.Idle;
            dash.seconds = 0;
            sword.isLocked = false;
            return;
        }
        dash.seconds += dt;
        if (dash.act === DashAct.Dash) {
            if (dash.seconds < dash.runSeconds - 1e-6) return;
            cutLineCrossed(step, character, { dash, sword });
            dash.act = DashAct.Recover;
            dash.seconds = 0;
        }
        if (
            dash.act === DashAct.Recover &&
            dash.seconds >= dashTuning.recoverySeconds - 1e-6
        ) {
            dash.act = DashAct.Idle;
            sword.isLocked = false;
        }
    });
}

/** The dash cut: Shift, a gamepad's East or the bar's button darts the
 *  adventurer along the held move, cutting what it crosses. */
export const dashCut = definePlugin(() => ({
    name: "dash-cut",
    requires: [characters, swordplay, cooldowns],
    inputs: {
        //  No touch control of its own: the skill bar's button presses it.
        dash: buttonInput({
            edge: true,
            keys: ["ShiftLeft", "ShiftRight"],
            gamepad: [GamepadButton.East],
        }),
    },
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, DashTrait);
    },
    systems: [
        defineSystem({
            name: "dash",
            phase: Phase.Input,
            predicted: true,
            after: [swordplay.systems.swing],
            run: stepDashes,
        }),
    ],
}));
