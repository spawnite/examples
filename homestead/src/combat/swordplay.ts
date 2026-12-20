import {
    addTrait,
    arcCosine,
    cosine,
    measureLength,
    sine,
    buttonInput,
    CharacterTrait,
    createQuery,
    defineEvent,
    definePlugin,
    defineSpeedModifier,
    addSpeedModifier,
    GamepadButton,
    endPush,
    isMovementLocked,
    MovementTrait,
    defineSystem,
    defineTrait,
    DownedTrait,
    drawHitArea,
    HitAreaShape,
    emitEvent,
    Faction,
    grantPredicted,
    HealthTrait,
    Phase,
    playClip,
    pushCharacter,
    readEach,
    readEvents,
    readInput,
    readInputChanges,
    OneShotClipTrait,
    readTrait,
    removeTrait,
    setTrait,
    stopClip,
    TargetableTrait,
    TransformTrait,
    turnTo,
    vector2Input,
    type ArcHitArea,
    type AuthoritativeStep,
    type Entity,
    WhenAbsent,
    type PredictedEntity,
    type PredictedStep,
    type StripHitArea,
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
import type { SkillName } from "./skillHits";
import { aimSwordAtGuide } from "./mouseGuide";
import { countDown, hitEffects, hitFeel, readHitPause } from "./hitFeel";
import { guardBlow } from "./guards";
import {
    drawClip,
    isWeaponHeld,
    restTuning,
    sheatheClip,
    stepRest,
    WeaponName,
    WeaponTrait,
} from "./weapons";
import {
    ComboRequestTrait,
    ComboTrait,
    comboTuning,
    capStacks,
    measureHitDamage,
    readComboLevel,
    stepCombo,
} from "./combo";

//  Hades' Stygian Blade (from its weapon data, read 2026-12-04): a wide
//  sweep, an overhead chop and a heavy third strike on three presses, each
//  aimed as it starts. Hades ends on a lunging thrust; here the finisher is
//  a big diagonal slash with a step into it, which reads from every side
//  at the diorama's camera where a thrust toward or away from it does not.
//  The engine's melee ability strikes one target it has locked, after a
//  global cooldown of at least 1 s, so a free-aimed three-hit chain at a
//  fifth of a second a hit is this game's own rule.
//  ponytail: a game-side combo over the engine's single-target melee
//  ability; an aimed sweep with an area and a chain, in the abilities
//  plugin, would lift it for every action game.

/** How a swing's damaging area is shaped, seen from above. */
export enum SwingShape {
    /** A slice of a circle round the swinger, `arcRadians` across. */
    Arc = "arc",
    /** A strip ahead of the swinger, `width` across. */
    Line = "line",
}

/** Each move of the sword, by name. */
export enum SwingName {
    Sweep = "sweep",
    Chop = "chop",
    Diagonal = "diagonal",
    Plunge = "plunge",
    Spin = "spin",
    RunningCut = "running-cut",
    Thrust = "thrust",
    RisingDiagonal = "rising-diagonal",
    CrossCut = "cross-cut",
    RisingCut = "rising-cut",
    HeavyCut = "heavy-cut",
}

/** One attack, a sword move's or a Gate Root's: its three phases, its
 *  area, its weight and its clip. */
export interface Attack {
    /** From the press to contact: the coil. */
    windupSeconds: number;
    /** Contact: the blade's pass, when the area strikes. */
    activeSeconds: number;
    /** The follow-through, until the next swing may start. */
    recoverySeconds: number;
    shape: SwingShape;
    /** Metres from the swinger's middle to the far edge of the area. */
    reach: number;
    /** The arc's full width, for `SwingShape.Arc`. */
    arcRadians: number;
    /** The strip's full width, for `SwingShape.Line`. */
    width: number;
    /** Metres the swinger steps along the aim during contact, while a move
     *  input is held. */
    lunge: number;
    /** The combo's finisher: the heavy hit's pause, knockback and shake,
     *  and the move the combo's stacks empower. */
    isHeavy?: boolean;
    /** Health a blow takes before the combo's stacks add theirs. */
    damage: number;
    /** The sheet's clip the body plays, the way it faces. */
    clip: string;
}

/** One move of the sword, its attack under its name; `comboRows` says
 *  what starts it. */
export interface Swing extends Attack {
    name: SwingName;
    /** Seconds a press is held before the release starts the move. */
    chargeSeconds?: number;
    /** The share of the walk's speed left while the press is held. */
    heldSpeedShare?: number;
    /** The share of the full run a press needs to start the move. */
    runShare?: number;
    /** The share of the entry speed the move carries along its aim
     *  through its wind-up and contact, before it stops. */
    carryShare?: number;
}

const degrees = Math.PI / 180;

//  Read off the grip table the sword layer is drawn from,
//  packages/assets/scripts/weapon-layers/adventurer.json, on each side
//  row's frame where the tip reaches farthest: the tip 1.08 to 1.36 m
//  ahead of the feet, the guard 0.5 to 0.76 m, the middle of each here.
/** Metres from the body to the sword's guard and to its tip at a swing's
 *  widest. Every slash draws between those points so the arc stays close
 *  to the blade and matches its reach. */
export const swordBlade = { guardMetres: 0.6, tipMetres: 1.16 };

//  Section 7 of the research: 67/45/100 ms, a 140 degree sweep, and
//  150/45/100 ms, a narrower chop. The diagonal opens the chain, so it
//  strikes as soon as the sweep did and keeps its 0.45 m step; its arc is
//  as wide as its slash draws. Each swing steps a little along its aim while
//  a move input is held, as Hades' strikes carry the body into them, and
//  swings in place from a stand. Feel values for the maintainer's play
//  check.
const sweep: Swing = {
    windupSeconds: 0.067,
    activeSeconds: 0.045,
    recoverySeconds: 0.1,
    shape: SwingShape.Arc,
    reach: 1.7,
    arcRadians: 140 * degrees,
    width: 0,
    lunge: 0.15,
    clip: "sweep",
    name: SwingName.Sweep,
    damage: 3,
};
const diagonal: Swing = {
    ...sweep,
    //  Just inside four steps, so the hit lands on the tick its contact
    //  frame shows and the step into it rides its contact frames alone.
    windupSeconds: 0.066,
    activeSeconds: 0.05,
    reach: 2.1,
    arcRadians: 160 * degrees,
    lunge: 0.45,
    clip: "diagonal",
    name: SwingName.Diagonal,
};
/** The sword's moves: the sweep, chop and diagonal, then the plunge, the
 *  spin and the running cut, the left chain's thrust, rising diagonal and
 *  cross cut, and the right button's rising and heavy cuts. */
export const swings: readonly Swing[] = [
    sweep,
    {
        windupSeconds: 0.15,
        activeSeconds: 0.045,
        recoverySeconds: 0.1,
        shape: SwingShape.Arc,
        reach: 1.5,
        arcRadians: 70 * degrees,
        width: 0,
        lunge: 0.2,
        clip: "overhead",
        name: SwingName.Chop,
        damage: 3,
    },
    diagonal,
    //  Zelda II's down-thrust and Hollow Knight's down-slash fall under
    //  gravity with the blade down; here the blade comes over the head
    //  and lands level, never into the ground, and the landing strikes a
    //  circle a metre round, as Diablo's Leap and Hades' slams strike
    //  round the body. Its wind-up is two frames, the raise and the
    //  fall, and the fall's frame holds until the feet land.
    {
        windupSeconds: 0.134,
        activeSeconds: 0.067,
        recoverySeconds: 0.2,
        shape: SwingShape.Arc,
        reach: 1,
        arcRadians: 2 * Math.PI,
        width: 0,
        lunge: 0,
        isHeavy: true,
        clip: "plunge",
        name: SwingName.Plunge,
        damage: 5,
    },
    //  A Link to the Past's spin attack: hold, a tell once it is ready, a
    //  slow walk while held, one turn on the release. Its 0.65 s is under
    //  ALttP's charge of about a second, for a faster fight.
    {
        windupSeconds: 0.05,
        activeSeconds: 0.15,
        recoverySeconds: 0.2,
        shape: SwingShape.Arc,
        reach: 1.9,
        arcRadians: 2 * Math.PI,
        width: 0,
        lunge: 0,
        isHeavy: true,
        clip: "spin",
        name: SwingName.Spin,
        damage: 5,
        chargeSeconds: 0.65,
        heldSpeedShare: 0.4,
    },
    //  Hades' dash-strike and Minish Cap's running slash: a cut out of a
    //  full run that keeps some of the run, then goes on to the chop.
    {
        windupSeconds: 0.067,
        activeSeconds: 0.067,
        recoverySeconds: 0.15,
        shape: SwingShape.Arc,
        reach: 1.6,
        arcRadians: 100 * degrees,
        width: 0,
        lunge: 0,
        clip: "running-cut",
        name: SwingName.RunningCut,
        damage: 3,
        runShare: 0.9,
        carryShare: 0.65,
    },
    //  The left chain's fourth move, between the sweep and the chop, as
    //  Hades' and Hyper Light Drifter's chains change the stroke on every
    //  hit.
    {
        windupSeconds: 0.08,
        activeSeconds: 0.05,
        recoverySeconds: 0.1,
        shape: SwingShape.Arc,
        reach: 2.6,
        arcRadians: 30 * degrees,
        width: 0,
        lunge: 0.3,
        clip: "thrust",
        name: SwingName.Thrust,
        damage: 3,
    },
    //  4, not 5: no two cuts in a row are both 4, so each farm enemy falls
    //  to its count wherever in the chain the first cut lands.
    {
        ...diagonal,
        isHeavy: true,
        damage: 4,
        clip: "rising-diagonal",
        name: SwingName.RisingDiagonal,
    },
    {
        ...diagonal,
        isHeavy: true,
        damage: 4,
        clip: "cross-cut",
        name: SwingName.CrossCut,
    },
    //  Section 2 of the skills research: a 0.14 s wind-up and 1.5 m reach,
    //  pushing back as a heavy blow. Its lift is left out: a body thrown
    //  up needs a vertical push the knockback does not have.
    //  ponytail: plays the overhead's row until its own is drawn.
    {
        windupSeconds: 0.14,
        activeSeconds: 0.067,
        recoverySeconds: 0.25,
        shape: SwingShape.Arc,
        reach: 1.5,
        arcRadians: 90 * degrees,
        width: 0,
        lunge: 0.2,
        isHeavy: true,
        clip: "overhead",
        name: SwingName.RisingCut,
        damage: 5,
    },
    //  Death's Door's uncharged heavy: slower and wider than any light
    //  swing, and a prop's worth of blows in one.
    //  ponytail: plays Rootcleaver's row until its own is drawn.
    {
        windupSeconds: 0.3,
        activeSeconds: 0.1,
        recoverySeconds: 0.35,
        shape: SwingShape.Arc,
        reach: 2,
        arcRadians: 180 * degrees,
        width: 0,
        lunge: 0.3,
        isHeavy: true,
        clip: "cleave",
        name: SwingName.HeavyCut,
        damage: 7,
    },
];

/** The move named `name`. */
export const findSwing = (name: SwingName | undefined) =>
    swings.find((swing) => swing.name === name);

/** `name`'s place in `swings`, 1 up, as `SwordTrait.swing` holds it. */
const numberOf = (name: SwingName) =>
    swings.findIndex((swing) => swing.name === name) + 1;

/** The finisher's own area at `level`, longer and wider, into `out`. */
export function empowerSwing(swing: Swing, level: number, out: Swing) {
    Object.assign(out, swing);
    out.reach = swing.reach + level * comboTuning.reachPerLevel;
    out.arcRadians = swing.arcRadians + level * comboTuning.arcRadiansPerLevel;
    return out;
}

/** The wave the finisher sends forward at `level`: a strip along the aim
 *  from the swinger, into `out`. */
export function readWave(swing: Swing, level: number, out: Swing) {
    Object.assign(out, swing);
    out.shape = SwingShape.Line;
    out.reach =
        comboTuning.waveReach +
        Math.max(0, level - 1) * comboTuning.waveReachPerLevel;
    out.width = comboTuning.waveWidth;
    return out;
}

/** The sword's pace, which the devtools' Sword tempo row tunes live. */
export const swordTuning = {
    /** The share of its rows' drawn pace every sword move and sword skill
     *  plays at, its hits and its lock with it; 1 is the drawn pace. Each
     *  move's seconds are at the drawn pace. Slower than drawn, so the
     *  build-up and the follow-through read. */
    tempo: 0.8,
};

/** Seconds a swing lasts, from the press to the end of its recovery. */
export const measureSwing = (swing: Attack) =>
    swing.windupSeconds + swing.activeSeconds + swing.recoverySeconds;

/** The combo's timing, beside each swing's own. */
export const comboTiming = {
    //  A press this long before the recovery starts is kept and swung next.
    bufferSeconds: 0.1,
    //  A press this long after a swing's contact goes on to the next swing;
    //  a later one starts over at the sweep.
    windowSeconds: 0.35,
};

//  ponytail: the farm's hook in the combat code, kept to this switch
//  and its one read in `chooseLightMove`: the farm's `comboChain` switch
//  sets it. Drop it once no map needs the chain off.
/** Whether a left press inside a move's window walks the combo's table;
 *  off, every press opens it again. */
export const comboChain = { isOn: true };

//  ponytail: the farm's hook in the combat code, kept to this switch and
//  its read in `giveSword`: the farm's `comboCount` switch sets it. Drop
//  it once no map needs the stacks off.
/** Whether a sword handed over carries the combo's stacks, which escalate
 *  and tint its blows. */
export const comboStacks = { isOn: true };

//  ponytail: the farm's hook in the combat code, kept to this switch,
//  its read in `readSkillPress` in skillHits.ts, the spin's, the dash
//  cut's strike and the skill bar: the farm's `skills` list sets it map by
//  map, and the hidden Gatewick map turns every skill on while it stands.
//  Drop it once every map teaches the skills.
/** What `skillsSwitch` holds: whether `skill`'s press starts it on
 *  `world`. */
interface SkillsSwitch {
    //  The enum's values, as weapons.ts takes them: skillHits.ts imports
    //  this file, so this one reads the enum's type alone.
    isOn: (world: World, skill: `${SkillName}`) => boolean;
}

/** Whether a skill's press starts it; off, its press is refused. */
export const skillsSwitch: SkillsSwitch = { isOn: () => true };

//  ponytail: the farm's hook in the combat code, kept to this switch and
//  its reads in `readSkillPress` and the skill bar: the farm's dash is a
//  dodge, on the farm. Drop it with `skillsSwitch`.
/** What `dashSwitch` holds: whether the dash's press starts it on `world`
 *  while `skillsSwitch` holds the dash cut off, as a dodge that cuts
 *  nothing. */
interface DashSwitch {
    isOn: (world: World) => boolean;
}

/** The dash's own switch, read while `skillsSwitch` holds the dash cut
 *  off. */
export const dashSwitch: DashSwitch = { isOn: () => true };

/** A press as the combo's table reads it. */
export enum ComboInput {
    /** The left button. */
    Light = "light",
    /** The left button in a jump, with no move playing. */
    LightInAir = "light-in-air",
    /** The left button at the running cut's share of the full run, with no
     *  move playing. */
    LightAtRun = "light-at-run",
    /** The right button pressed inside a move's window. */
    Heavy = "heavy",
    /** The right button pressed with no move's window open. */
    HeavyTap = "heavy-tap",
    /** R, the spin skill, let go after its charge. */
    SpinCharged = "spin-charged",
}

/** The combo's state with no move playing and no window open. */
export const IdleState = "idle";

/** Where the combo stands: the last move played, or idle. */
export type ComboState = SwingName | typeof IdleState;

/** One row of the combo's table: `input` from `from`, within
 *  `windowSeconds` of its contact, starts `to`. */
export interface ComboRow {
    from: ComboState;
    input: ComboInput;
    windowSeconds: number;
    to: SwingName;
}

//  Dynasty Warriors' strings, Hades' and Diablo's: mashing one button
//  walks fixed routes, never a roll, and the second button ends a string
//  early on a finisher that depends on how far it got, as Dynasty
//  Warriors' charge attacks do. Left after a right-button move rejoins the
//  route at its second swing, as Hades' dash-strike does.
const fromMove = (
    from: SwingName,
    light: SwingName,
    heavy?: SwingName,
): ComboRow[] => [
    {
        from,
        input: ComboInput.Light,
        windowSeconds: comboTiming.windowSeconds,
        to: light,
    },
    ...(heavy
        ? [
              {
                  from,
                  input: ComboInput.Heavy,
                  windowSeconds: comboTiming.windowSeconds,
                  to: heavy,
              },
          ]
        : []),
];
const fromIdle = (input: ComboInput, to: SwingName): ComboRow => ({
    from: IdleState,
    input,
    windowSeconds: Infinity,
    to,
});

/** The combo's table, each row a press that starts a move. A press no row
 *  takes reads from idle, so the chain starts over. */
export const comboRows: readonly ComboRow[] = [
    fromIdle(ComboInput.Light, SwingName.Diagonal),
    fromIdle(ComboInput.LightInAir, SwingName.Plunge),
    fromIdle(ComboInput.LightAtRun, SwingName.RunningCut),
    fromIdle(ComboInput.HeavyTap, SwingName.HeavyCut),
    fromIdle(ComboInput.SpinCharged, SwingName.Spin),
    ...fromMove(
        SwingName.Diagonal,
        SwingName.RisingDiagonal,
        SwingName.RisingCut,
    ),
    ...fromMove(SwingName.RisingDiagonal, SwingName.Sweep, SwingName.Spin),
    ...fromMove(SwingName.Sweep, SwingName.Thrust, SwingName.HeavyCut),
    ...fromMove(SwingName.Thrust, SwingName.Chop, SwingName.RisingCut),
    ...fromMove(SwingName.Chop, SwingName.CrossCut, SwingName.Spin),
    ...fromMove(SwingName.CrossCut, SwingName.Diagonal, SwingName.HeavyCut),
    ...fromMove(SwingName.RunningCut, SwingName.Chop, SwingName.RisingCut),
    ...fromMove(SwingName.RisingCut, SwingName.Chop),
    ...fromMove(SwingName.Spin, SwingName.Chop),
    ...fromMove(SwingName.HeavyCut, SwingName.Chop),
];

/** Whether the left button starts `name` on foot: a move of the light
 *  chain or the running cut, never a finisher or the plunge. */
export const isLightMove = (name: SwingName) =>
    comboRows.some(
        (row) =>
            row.to === name &&
            (row.input === ComboInput.Light ||
                row.input === ComboInput.LightAtRun),
    );

/** The move `input` from `from` starts, `sinceContactSeconds` after its
 *  contact, or undefined where no row takes it. */
const findComboMove = (
    from: ComboState,
    input: ComboInput,
    sinceContactSeconds: number,
) =>
    comboRows.find(
        (row) =>
            row.from === from &&
            row.input === input &&
            sinceContactSeconds <= row.windowSeconds,
    )?.to;

/** The move a right press from `from` starts: its finisher by the
 *  chain's place, or the heavy cut where no row takes it. */
const findHeavyMove = (from: ComboState, sinceContactSeconds: number) =>
    findComboMove(from, ComboInput.Heavy, sinceContactSeconds) ??
    findComboMove(IdleState, ComboInput.HeavyTap, 0);

//  A Link to the Past's recoil (zelda3's player.c, read 2026-12-04): a
//  short push away from the blow that takes control, and a longer blink
//  while nothing hurts.
/** The hurt's timing and push: the push carries the body through the
 *  drawn hop's frame, its feet off the ground, and it lands for the rest
 *  of the lock. */
export const hurtTiming = {
    lockSeconds: 0.18,
    hopSeconds: 0.12,
    protectSeconds: 0.65,
    pushDistance: 0.25,
};

/** The sheet's clip a hurt plays, the way the body faces. */
export const hurtClip = "hurt";

const swordDefaults = {
    swing: 0,
    seconds: 0,
    aimX: 0,
    aimZ: -1,
    isStruck: false,
    isBuffered: false,
    bufferAimX: 0,
    bufferAimZ: -1,
    lastSwing: 0,
    sinceContactSeconds: 99,
    //  Swings started, so a view starts its slash once for each.
    count: 0,
    //  Swings that struck at least one target, which the combo counts.
    landed: 0,
    //  The ground under the feet at the last step it stood, so a hit test
    //  reads how high a jump carries it.
    groundY: 0,
    //  Seconds the swing stands still after it lands: its hit pause.
    pauseSeconds: 0,
    //  Whether the diagonal's step waits for its hit pause to end.
    isLungeOwed: false,
    //  Whether a skill holds the sword: no swing starts, and a press is
    //  lost.
    isLocked: false,
    //  Whether a kept press was the right button's.
    isBufferHeavy: false,
    //  Whether each button was down at the last step.
    isHeld: false,
    isHeavyHeld: false,
    //  Whether R, the spin skill, was down at the last step.
    isSpinHeld: false,
    //  Whether R charges toward the spin, and for how long.
    isCharging: false,
    heldSeconds: 0,
    //  Whether the charge has readied the spin: its tell shows.
    isSpinReady: false,
};

/** The fields of `SwordTrait` a step writes. */
export type SwordState = typeof swordDefaults;

/** Gives the sword to a skill that plays its own clip: any swing, buffered
 *  press or charge ends, and the sword stays locked until the skill frees
 *  it. */
export function handSwordToSkill(sword: SwordState) {
    Object.assign(sword, {
        swing: 0,
        isBuffered: false,
        lastSwing: 0,
        sinceContactSeconds: 99,
        isCharging: false,
        isSpinReady: false,
        isLocked: true,
    });
}

/** The swinger's combo: the swing it plays, 1 to 3 or 0 between swings,
 *  the seconds since it started, its kept aim, and a kept press. */
export const SwordTrait = defineTrait("sword", swordDefaults, {
    predicted: true,
});

/** A character's hurt: the hit pause it stands still in, the control it
 *  has lost and the protection it has left, in seconds, how many blows it
 *  took, and how far and which way the blow pushes it on the ground, in
 *  metres. */
const hurtDefaults = {
    pauseSeconds: 0,
    lockSeconds: 0,
    protectSeconds: 0,
    //  Seconds a dodge, such as the dash cut, lets no blow land, with no
    //  blink: a skill sets it.
    dodgeSeconds: 0,
    count: 0,
    pushX: 0,
    pushZ: 0,
};

/** The fields of `HurtTrait` a step writes. */
export type HurtState = typeof hurtDefaults;

export const HurtTrait = defineTrait("hurt", hurtDefaults, {
    predicted: true,
});

/** Whether a blow holds `character`, or it lies fallen: either way each
 *  move and skill ends what it was doing and takes no press. */
export const isHurtOrDown = (
    character: Entity,
    hurt: Pick<HurtState, "pauseSeconds" | "lockSeconds">,
) =>
    hurt.pauseSeconds > 0 || hurt.lockSeconds > 0 || character.has(DownedTrait);

/** A blow a rule asks a character to take from the point `fromX`, `fromZ`,
 *  such as a devtools action's. The next authoritative step hurts it. */
export const HurtRequestTrait = defineTrait("hurtRequest", {
    fromX: 0,
    fromZ: 0,
});

/** A training post that counts the blows it takes and shakes from each. */
export const TrainingPostTrait = defineTrait("trainingPost", {
    hits: 0,
    shakeSeconds: 0,
});

/** One landed hit: the move, 1 up in `swings`, struck `entity`, the
 *  target, from the swinger's aim, for `damage`, at the target's feet
 *  `x`, `y`, `z`, as the combo's finisher at `level`, 0 where it was
 *  not empowered, whether the blow kills it, and the swinger `by`. A
 *  hit's damage number and the combo read it, and the swinger's own
 *  sword view draws its cut. */
export const SwordStruckEvent = defineEvent(
    "swordStruck",
    () => ({
        swing: 0,
        aimX: 0,
        aimZ: 0,
        isKill: false,
        damage: 0,
        level: 0,
        x: 0,
        y: 0,
        z: 0,
        by: null as Entity | null,
    }),
    { entities: { by: WhenAbsent.Null } },
);

/** A swing's blade passed: its contact, struck or not, along the
 *  swinger's aim, as the combo's finisher at `level` where it was
 *  empowered, which the world's marks read. */
export const SwordSwungEvent = defineEvent("swordSwung", {
    swing: 0,
    aimX: 0,
    aimZ: 0,
    level: 0,
});

/** Whether a blow of `damage` kills `target`: no more health left. */
export const isKillingBlow = (target: Entity, damage: number) => {
    const health = readTrait(target, HealthTrait);
    return !!health && health.current <= damage;
};

/** Flat ground offsets and directions, in world x and z. */
export interface GroundPoint {
    x: number;
    z: number;
}

/** 1 where a swing travels from the swinger's left to their right, and -1
 *  where it faces left on the screen, whose row draws the right row
 *  mirrored, so its slash and its cut travel from their right to their
 *  left. The camera looks along -z with no turn, and the sprite picks its
 *  left row as this does. */
export function readSwingTravel(aimX: number, aimZ: number) {
    return aimX < 0 && -aimX >= Math.abs(aimZ) ? -1 : 1;
}

/** Whether a slash aimed along (`aimX`, `aimZ`) passes beyond the body,
 *  up the screen, so the body draws over it. */
export function isSlashBehindBody(aimX: number, aimZ: number) {
    return aimZ < 0 && -aimZ > Math.abs(aimX);
}

/** How much of a slash shows `shownSeconds` after its active window
 *  opens: `share` grows from its tail to its leading edge with the blade
 *  over the window, and `opacity` holds full until the whole arc shows,
 *  then fades over `fadeSeconds`. */
export function readSlashReveal(
    shownSeconds: number,
    activeSeconds: number,
    fadeSeconds: number,
) {
    const share =
        activeSeconds > 0 ? Math.min(1, shownSeconds / activeSeconds) : 1;
    const opacity = Math.min(
        1,
        Math.max(0, 1 - (shownSeconds - activeSeconds) / fadeSeconds),
    );
    return { share, opacity };
}

//  ponytail: one radius for every target; a monster's own body, read from
//  its capsule, once monsters differ in size.
export const swingTargetRadius = 0.35;

/** Whether a target `radius` round, at `offset` from the swinger's middle,
 *  stands in `swing`'s area along the unit `aim`. */
export function isInSwingArea(
    swing: Pick<Attack, "shape" | "reach" | "arcRadians" | "width">,
    aim: GroundPoint,
    offset: GroundPoint,
    radius = swingTargetRadius,
): boolean {
    const along = offset.x * aim.x + offset.z * aim.z;
    const across = offset.x * aim.z - offset.z * aim.x;
    if (swing.shape === SwingShape.Line)
        return (
            along > -radius &&
            along < swing.reach + radius &&
            Math.abs(across) < swing.width / 2 + radius
        );
    const distance = measureLength(along, across);
    if (distance > swing.reach + radius) return false;
    if (distance <= radius) return true;
    //  A body whose edge reaches into the arc counts, as the engine's
    //  melee arc counts any part of a capsule: its edge stands asin(r/d)
    //  off its middle.
    const slack = Math.PI / 2 - arcCosine(radius / distance);
    return arcCosine(along / distance) <= swing.arcRadians / 2 + slack;
}

/** Metres `character`'s feet stand above the ground it last stood on: a
 *  jump's height, which a low sweep's hit test reads. */
export function readLiftHeight(character: Entity): number {
    const y = character.get(TransformTrait)?.position.y;
    const sword = readTrait(character, SwordTrait);
    return y === undefined || !sword ? 0 : Math.max(0, y - sword.groundY);
}

const swordsmen = createQuery(SwordTrait, HurtTrait, TransformTrait);
const targets = createQuery(TargetableTrait, TransformTrait);
const requests = createQuery(HurtRequestTrait, TransformTrait);
const posts = createQuery(TrainingPostTrait);
const forward = new Vector3();
const lunge = new Vector3();
const aimed = { x: 0, z: 0 };
const offset = { x: 0, z: 0 };
const facingPoint = { x: 0, y: 0, z: 0 };

/** Writes the unit way on the ground a held move walks `character` into
 *  `out`, and answers whether a move is held. */
export function readMoveWay(character: Entity, out: GroundPoint) {
    const move = readInput(character, characters.inputs.move);
    if (move.x === 0 && move.y === 0) return false;
    //  The step's turn of (x, 0, -y) about y by the camera's heading.
    const heading = readInput(character, characters.inputs.heading);
    const cos = cosine(heading);
    const sin = sine(heading);
    const length = measureLength(move.x, move.y);
    out.x = (move.x * cos - move.y * sin) / length;
    out.z = (-move.x * sin - move.y * cos) / length;
    return true;
}

/** The way the player aims a press, into `out`: the pointer's aim, else the
 *  stick's, read in the camera's heading, else the way the body faces. */
export function readPressAim(character: Entity, out: GroundPoint) {
    const aim = readInput(character, swordplay.inputs.aim);
    if (aim.x !== 0 || aim.y !== 0) {
        const length = measureLength(aim.x, aim.y);
        out.x = aim.x / length;
        out.z = -aim.y / length;
        return out;
    }
    if (readMoveWay(character, out)) return out;
    const rotation = character.get(TransformTrait)?.rotation;
    forward.set(0, 0, -1);
    if (rotation) forward.applyQuaternion(rotation);
    const length = measureLength(forward.x, forward.z) || 1;
    out.x = forward.x / length;
    out.z = forward.z / length;
    return out;
}

/** The way a sword's press goes, into `out`: toward the cursor, or a
 *  monster near its line, while the mouse guides; else `readPressAim`. */
export function readSwordAim(
    step: PredictedStep,
    character: Entity,
    out: GroundPoint,
) {
    if (!aimSwordAtGuide(step, character, out)) readPressAim(character, out);
    return out;
}

//  Hades and Death's Door turn a pad's or a touch attack to the enemy
//  nearest the way the player leans (from memory). Here a touch press
//  turns to the nearest enemy in reach, since a finger has no pointer to
//  aim with and the fight's rhythm is to step out and strike back.
/** The touch screen's aim at the nearest enemy, which `nearestAim` turns
 *  on. */
export const nearestAimTuning = {
    /** Metres an enemy straight along the stick's way, or the facing,
     *  gains on its distance, and one straight behind loses: a near tie
     *  goes the player's way, and the pick does not flip between presses,
     *  while one more than twice this nearer still wins. */
    tieMetres: 0.1,
    /** Radians either side of a string's last cut within which its enemy
     *  stays the string's own while it stands in reach. */
    keepRadians: 30 * degrees,
};

/** The body a touch press last turned to, which every later touch press,
 *  a swing's or a skill's, keeps while it stands in that attack's reach,
 *  and the seconds it has stood past `keepDistance`. Not saved: a reload
 *  forgets it. */
export const AimTargetTrait = defineTrait(
    "aimTarget",
    { entity: null as Entity | null, outSeconds: 0 },
    { predicted: true, entities: ["entity"] },
);

/** When the remembered body is forgotten. */
export const aimTargetTuning = {
    /** Metres from the character within which it stays remembered: the
     *  skyfall's reach, the farthest a sword attack aims. */
    keepDistance: 6,
    /** Seconds past `keepDistance` before it is forgotten, so a body
     *  knocked back or a short chase keeps it. */
    forgetSeconds: 1,
};

/** What `aimAtTarget` reads: the point an attack's reach is measured
 *  from, its reach to a body's middle, the way a near tie leans, and
 *  whether a body within `keepRadians` of `lean` stays a string's own. */
export interface AimTargetOptions {
    from: GroundPoint;
    reach: number;
    lean: GroundPoint;
    isString: boolean;
}

//  The record a pick remembers its body by, written in place.
const remembered = { entity: null as Entity | null, outSeconds: 0 };

//  The pick under way, read by `scoreTarget`, so a pick makes no closure.
const picking = {
    at: { x: 0, z: 0 },
    pick: null as AimTargetOptions | null,
    keep: 0,
    best: Infinity,
    found: null as Entity | null,
};

/** Whether `entity`, standing at `position`, is a body `pick` reaches:
 *  hostile, not downed, off the character's own feet. */
function isInPickReach(
    entity: Entity,
    faction: Faction,
    position: GroundPoint,
    pick: AimTargetOptions,
) {
    if (faction !== Faction.Hostile || entity.has(DownedTrait)) return false;
    if (
        measureLength(position.x - picking.at.x, position.z - picking.at.z) <
        1e-3
    )
        return false;
    return (
        measureLength(position.x - pick.from.x, position.z - pick.from.z) <=
        pick.reach
    );
}

function scoreTarget(
    [target, transform]: readonly [
        Readonly<{ faction: Faction }>,
        Readonly<{ position: GroundPoint }>,
    ],
    entity: Entity,
) {
    const pick = picking.pick;
    if (
        !pick ||
        !isInPickReach(entity, target.faction, transform.position, pick)
    )
        return;
    const x = transform.position.x - picking.at.x;
    const z = transform.position.z - picking.at.z;
    const distance = measureLength(x, z);
    const alignment = (x * pick.lean.x + z * pick.lean.z) / distance;
    const score =
        (pick.isString && alignment >= picking.keep
            ? -pick.reach * 2
            : distance) -
        nearestAimTuning.tieMetres * alignment;
    if (score >= picking.best) return;
    picking.best = score;
    picking.found = entity;
}

//  ponytail: the engine's step-side picker, `findTargetsInFront`, skips a
//  body with no health, such as the training post, measures from the
//  character rather than where a cut lands, and builds arrays in the step.
//  One picker here until the engine's grows those, then this moves to it.
/** Writes the way from `character` to the body a touch press turns to
 *  into `out`: the one it last turned to while it stands in `pick`'s
 *  reach, else a string's own, else the nearest, a near tie to the one
 *  along `pick.lean`. Remembers the body. Answers false, writing nothing,
 *  off touch or with no body in reach. */
export function aimAtTarget(
    step: PredictedStep,
    character: PredictedEntity,
    pick: AimTargetOptions,
    out: GroundPoint,
) {
    if (!readInput(character, swordplay.inputs.nearestAim)) return false;
    const at = character.get(TransformTrait)?.position;
    if (!at) return false;
    picking.at.x = at.x;
    picking.at.z = at.z;
    const kept = readTrait(character, AimTargetTrait)?.entity;
    const keptAt = kept?.isAlive()
        ? kept.get(TransformTrait)?.position
        : undefined;
    const keptFaction = kept?.get(TargetableTrait)?.faction;
    let found: Entity | null;
    if (
        kept &&
        keptAt &&
        keptFaction !== undefined &&
        isInPickReach(kept, keptFaction, keptAt, pick)
    )
        found = kept;
    else {
        picking.pick = pick;
        picking.keep = cosine(nearestAimTuning.keepRadians);
        picking.best = Infinity;
        picking.found = null;
        readEach(step.world, targets, scoreTarget);
        found = picking.found;
        picking.pick = null;
        picking.found = null;
    }
    const there = found?.get(TransformTrait)?.position;
    if (!found || !there) return false;
    const distance = measureLength(there.x - at.x, there.z - at.z);
    out.x = (there.x - at.x) / distance;
    out.z = (there.z - at.z) / distance;
    if (found !== kept && character.has(AimTargetTrait)) {
        remembered.entity = found;
        setTrait(step, character, AimTargetTrait, remembered);
        remembered.entity = null;
    }
    return true;
}

const aimHolders = createQuery(AimTargetTrait, TransformTrait);

/** Forgets each remembered body once it is downed or gone, or has stood
 *  past `keepDistance` for `forgetSeconds`, as after a road to another
 *  map. */
function stepAimTargets(step: PredictedStep) {
    step.updateEachPredicted(aimHolders, ([target, transform]) => {
        const entity = target.entity;
        if (!entity) return;
        const there = entity.isAlive()
            ? entity.get(TransformTrait)?.position
            : undefined;
        if (!there || entity.has(DownedTrait)) {
            target.entity = null;
            target.outSeconds = 0;
            return;
        }
        const distance = measureLength(
            there.x - transform.position.x,
            there.z - transform.position.z,
        );
        if (distance <= aimTargetTuning.keepDistance) {
            target.outSeconds = 0;
            return;
        }
        target.outSeconds += step.deltaSeconds;
        if (target.outSeconds > aimTargetTuning.forgetSeconds + 1e-6) {
            target.entity = null;
            target.outSeconds = 0;
        }
    });
}

const leanWay = { x: 0, z: 0 };
const carryWay = { x: 0, z: 0 };
const swingFrom = { x: 0, z: 0 };
const swingPick: AimTargetOptions = {
    from: swingFrom,
    reach: 0,
    lean: leanWay,
    isString: false,
};

type SwingReach = Pick<Swing, "reach" | "carryShare" | "windupSeconds">;

/** Writes the way to the body a press of `swing` turns to on a touch
 *  screen into `out`, as `aimAtTarget` picks it within the swing's reach
 *  from where the cut lands. Answers false, writing nothing, off touch or
 *  with no body the swing's reach can touch. */
function aimSwingAtTarget(
    step: PredictedStep,
    character: PredictedEntity,
    sword: SwordState,
    swing: SwingReach,
    out: GroundPoint,
) {
    if (!readInput(character, swordplay.inputs.nearestAim)) return false;
    const at = character.get(TransformTrait)?.position;
    if (!at) return false;
    //  From where the cut lands: a running cut's carry follows the stick
    //  through the wind-up, and can take a body behind out of reach. It
    //  moves on this step and each step up to contact.
    swingFrom.x = at.x;
    swingFrom.z = at.z;
    if (swing.carryShare && readMoveWay(character, carryWay)) {
        const moveSeconds = step.deltaSeconds * swordTuning.tempo;
        const steps = Math.ceil(swing.windupSeconds / moveSeconds - 1e-6) + 1;
        const carry =
            swing.carryShare *
            (character.get(CharacterTrait)?.groundSpeed ?? 0) *
            steps *
            moveSeconds;
        swingFrom.x += carryWay.x * carry;
        swingFrom.z += carryWay.z * carry;
    }
    swingPick.isString =
        sword.swing > 0 ||
        (sword.lastSwing > 0 &&
            sword.sinceContactSeconds <= comboTiming.windowSeconds);
    if (swingPick.isString) {
        leanWay.x = sword.aimX;
        leanWay.z = sword.aimZ;
    } else readPressAim(character, leanWay);
    //  The strike's own targets and radius, so a press never turns to a
    //  body the cut cannot touch.
    swingPick.reach = swing.reach + swingTargetRadius;
    return aimAtTarget(step, character, swingPick, out);
}

/** Writes the way a swing's step and carry go into `out`: on a touch
 *  screen, along the stick while it is held, so a turn to an enemy changes
 *  the cut's way alone and the walk keeps its own; else `aim`. */
function readStepWay(character: Entity, aim: GroundPoint, out: GroundPoint) {
    if (
        readInput(character, swordplay.inputs.nearestAim) &&
        readMoveWay(character, out)
    )
        return out;
    out.x = aim.x;
    out.z = aim.z;
    return out;
}

const stepWay = { x: 0, z: 0 };

/** The way a press of `swing` goes, into `out`: the mouse's guide, else
 *  the nearest enemy on a touch screen, else `readPressAim`. */
function readMoveAim(
    step: PredictedStep,
    character: PredictedEntity,
    sword: SwordState,
    swing: SwingReach,
    out: GroundPoint,
) {
    if (
        !aimSwordAtGuide(step, character, out) &&
        !aimSwingAtTarget(step, character, sword, swing, out)
    )
        readPressAim(character, out);
    return out;
}

/** Starts swing `index`, 1 to 3, along `aim`: the body turns to it, plays
 *  the swing's clip and stands while it does. */
function startSwing(
    step: PredictedStep,
    character: Entity,
    sword: SwordState,
    index: number,
    aim: GroundPoint,
) {
    const swing = swings[index - 1];
    sword.swing = index;
    sword.seconds = 0;
    sword.aimX = aim.x;
    sword.aimZ = aim.z;
    sword.isStruck = false;
    sword.isBuffered = false;
    sword.count += 1;
    const at = character.get(TransformTrait)?.position;
    if (at) {
        facingPoint.x = at.x + aim.x;
        facingPoint.y = at.y;
        facingPoint.z = at.z + aim.z;
        turnTo(step, character, facingPoint, { seconds: 0 });
    }
    //  From the scabbard, the draw row fills the wind-up, as Monster
    //  Hunter's draw attack and Twilight Princess's first swing pull the
    //  blade into the cut (from memory); the cut plays on from contact.
    if (readTrait(character, WeaponTrait)?.isDrawn === false)
        playClip(step, character, drawClip, {
            lockMovement: true,
            speed:
                (restTuning.drawSeconds * swordTuning.tempo) /
                swing.windupSeconds,
            end: restTuning.drawSeconds,
        });
    else
        playClip(step, character, swing.clip, {
            lockMovement: true,
            end: measureSwing(swing),
            speed: swordTuning.tempo,
        });
    if (swing.carryShare) {
        const speed = character.get(CharacterTrait)?.groundSpeed ?? 0;
        readStepWay(character, aim, stepWay);
        //  As far as at the drawn pace, over the slower wind-up and contact.
        lunge
            .set(stepWay.x, 0, stepWay.z)
            .multiplyScalar(swing.carryShare * speed * swordTuning.tempo);
        pushCharacter(step, character, {
            velocity: lunge,
            seconds:
                (swing.windupSeconds + swing.activeSeconds) / swordTuning.tempo,
            endSpeed: 0,
        });
    }
    //  The plunge comes straight down: no steer and no drift in the air.
    if (swing.name === SwingName.Plunge)
        pushCharacter(step, character, {
            velocity: lunge.set(0, 0, 0),
            seconds: longestFallSeconds,
            endSpeed: 0,
        });
}

//  Longer than any fall from the jump, which lands in about 0.55 s.
const longestFallSeconds = 1;
//  Half a step short of the wind-up's end, inside its last frame.
const fallFrameMargin = 1 / 120;

/** The move a left press starts from `from`: the plunge in a jump, else
 *  its row inside the window, else idle's row at a full run or on foot. */
function chooseLightMove(
    character: Entity,
    from: ComboState,
    sinceContactSeconds: number,
) {
    const motion = character.get(CharacterTrait);
    //  A jump's, not a step off a kerb's: a short drop swings as on foot.
    const isInAir =
        !!motion && !motion.isGrounded && motion.jumpsSinceGrounded > 0;
    const chained =
        comboChain.isOn &&
        !isInAir &&
        from !== IdleState &&
        findComboMove(from, ComboInput.Light, sinceContactSeconds);
    if (chained) return chained;
    const cut = findSwing(SwingName.RunningCut);
    const fullRun = character.get(MovementTrait)?.speed ?? 0;
    const input = isInAir
        ? ComboInput.LightInAir
        : (motion?.groundSpeed ?? 0) >= (cut?.runShare ?? 1) * fullRun
          ? ComboInput.LightAtRun
          : ComboInput.Light;
    return findComboMove(IdleState, input, 0) ?? SwingName.Sweep;
}

/** The combo's state after `swing`, a move's number, 0 for none. */
export const readComboState = (swing: number): ComboState =>
    swings[swing - 1]?.name ?? IdleState;

const chargeSlow = defineSpeedModifier("swordCharge");

/** The cooldown the spin skill starts as it spins. */
export const spinCooldown = defineCooldown("spin");

const spinSwing =
    swings[numberOf(SwingName.Spin) - 1] ?? swings[swings.length - 1];

//  Between the multi slash's 2 s and Skyfall's 6 s: the charge already
//  spends time, and the spin hits all round for more than either.
/** The spin skill's numbers, which the devtools' skill row tunes live: its
 *  damage is the spin's own. */
export const spinTuning = {
    cooldownSeconds: 2.5,
    get damage() {
        return spinSwing.damage;
    },
    set damage(damage: number) {
        spinSwing.damage = damage;
    },
};

/** Strikes every hostile target in the swing's area, emitting each blow
 *  on the step that decides outcomes, and answers the hit pause the swing
 *  takes: one however many it struck, the longest any blow asks. */
function strike(
    step: PredictedStep,
    character: Entity,
    sword: SwordState,
): number {
    const plain = swings[sword.swing - 1];
    const from = character.get(TransformTrait)?.position;
    if (!from) return 0;
    const stacks = readTrait(character, ComboTrait)?.stacks ?? 0;
    const level = plain.isHeavy ? readComboLevel(stacks) : 0;
    //  The empowered finisher strikes its own wider arc and the wave it
    //  sends down the aim.
    const swing = level > 0 ? empowerSwing(plain, level, empowered) : plain;
    if (level > 0) readWave(plain, level, wave);
    const damage = measureHitDamage(plain, stacks, level);
    aimed.x = sword.aimX;
    aimed.z = sword.aimZ;
    drawSwingArea(step, swing, from, sword);
    if (level > 0) drawSwingArea(step, wave, from, sword);
    if (step.authoritative)
        emitEvent(
            step,
            SwordSwungEvent,
            { swing: sword.swing, aimX: sword.aimX, aimZ: sword.aimZ, level },
            { entity: character },
        );
    let pause = 0;
    let isLanded = false;
    readEach(step.world, targets, ([target, transform], entity) => {
        if (target.faction !== Faction.Hostile) return;
        if (entity.has(DownedTrait)) return;
        offset.x = transform.position.x - from.x;
        offset.z = transform.position.z - from.z;
        if (
            !isInSwingArea(swing, aimed, offset) &&
            !(level > 0 && isInSwingArea(wave, aimed, offset))
        )
            return;
        towardSwinger.x = -offset.x;
        towardSwinger.z = -offset.z;
        if (guardBlow(step, entity, towardSwinger)) return;
        isLanded = true;
        const isKill = isKillingBlow(entity, damage);
        pause = Math.max(pause, readHitPause(!!swing.isHeavy, isKill));
        if (!step.authoritative) return;
        emitEvent(
            step,
            SwordStruckEvent,
            {
                swing: sword.swing,
                aimX: sword.aimX,
                aimZ: sword.aimZ,
                isKill,
                damage,
                level,
                x: transform.position.x,
                y: transform.position.y,
                z: transform.position.z,
                by: character,
            },
            { entity },
        );
    });
    if (isLanded) sword.landed += 1;
    return pause;
}

//  The way from a struck body back to the swinger, which its guard reads.
const towardSwinger = { x: 0, z: 0 };
//  Written in place by each empowered strike.
const empowered = { ...swings[0] };
//  The drawn areas' scratch, so a strike builds no object.
const areaCenter = { x: 0, y: 0, z: 0 };
const areaAim = { x: 0, y: 0, z: 0 };
//  Held past the strike's one tick, so a clip shows it.
const strikeAreaTiming = { durationSeconds: 0.3 };
const arcArea: ArcHitArea = {
    shape: HitAreaShape.Arc,
    center: areaCenter,
    aim: areaAim,
    reach: 0,
    arcRadians: 0,
};
const stripArea: StripHitArea = {
    shape: HitAreaShape.Strip,
    center: areaCenter,
    aim: areaAim,
    reach: 0,
    width: 0,
};

/** Draws `swing`'s area as the strike tests it, on the ground under the
 *  swinger, while `spawnite play hit-areas on` shows hit areas. */
function drawSwingArea(
    step: PredictedStep,
    swing: Pick<Attack, "shape" | "reach" | "arcRadians" | "width">,
    from: GroundPoint,
    sword: SwordState,
) {
    areaCenter.x = from.x;
    areaCenter.y = sword.groundY + 0.03;
    areaCenter.z = from.z;
    areaAim.x = sword.aimX;
    areaAim.z = sword.aimZ;
    if (swing.shape === SwingShape.Line) {
        stripArea.reach = swing.reach;
        stripArea.width = swing.width;
        drawHitArea(step, stripArea, strikeAreaTiming);
        return;
    }
    arcArea.reach = swing.reach;
    arcArea.arcRadians = swing.arcRadians;
    drawHitArea(step, arcArea, strikeAreaTiming);
}
const wave = { ...swings[0] };

//  Speed a held pose plays at: slow enough that its frame stands still.
const holdSpeed = 0.01;

/** Holds `character` in the frame `seconds` into `clip` for `holdSeconds`,
 *  locked: a hit pause's frozen pose. */
//  ponytail: a game-side hit pause, the clip played again at a crawl,
//  since the engine has no time scale a game can call. A hold on
//  the step, or a time scale on one entity, lifts it.
export function holdPose(
    step: PredictedStep | AuthoritativeStep,
    character: Entity,
    pose: { clip: string; seconds: number; holdSeconds: number },
) {
    playClip(step, character, pose.clip, {
        start: pose.seconds,
        end: pose.seconds + pose.holdSeconds * holdSpeed,
        speed: holdSpeed,
        lockMovement: true,
    });
}

/** Whether the player holds any move input: a sword attack steps along
 *  its aim only then, whichever way the input points. */
export function isMoveHeld(character: Entity) {
    const move = readInput(character, characters.inputs.move);
    return move.x !== 0 || move.y !== 0;
}

/** Starts the swing's step along its aim, where a move input is held as
 *  it starts; a standing swing stays in place. */
function startLunge(step: PredictedStep, character: Entity, sword: SwordState) {
    if (!isMoveHeld(character)) return;
    const swing = swings[sword.swing - 1];
    const seconds = swing.activeSeconds / swordTuning.tempo;
    aimed.x = sword.aimX;
    aimed.z = sword.aimZ;
    readStepWay(character, aimed, stepWay);
    lunge.set(stepWay.x, 0, stepWay.z).multiplyScalar(swing.lunge / seconds);
    pushCharacter(step, character, {
        velocity: lunge,
        seconds,
        endSpeed: 0,
    });
}

/** Starts the recoil a blow owes once its hit pause ends: the push away and
 *  the hurt's clip, locked. */
function startRecoil(
    step: PredictedStep | AuthoritativeStep,
    character: Entity,
    hurt: { pushX: number; pushZ: number },
) {
    lunge.set(hurt.pushX, 0, hurt.pushZ).divideScalar(hurtTiming.hopSeconds);
    pushCharacter(step, character, {
        velocity: lunge,
        seconds: hurtTiming.hopSeconds,
        endSpeed: 0,
        priority: 1,
    });
    playClip(step, character, hurtClip, {
        lockMovement: true,
        end: hurtTiming.lockSeconds,
    });
}

/** Keeps a press as the next swing, with its button and aim. */
function bufferPress(
    step: PredictedStep,
    character: Entity,
    sword: SwordState,
    isHeavy: boolean,
) {
    readSwordAim(step, character, aimed);
    sword.isBuffered = true;
    sword.isBufferHeavy = isHeavy;
    sword.bufferAimX = aimed.x;
    sword.bufferAimZ = aimed.z;
}

/** Ends the chain: no move, no kept press and no charge. */
function dropChain(sword: SwordState) {
    sword.swing = 0;
    sword.pauseSeconds = 0;
    sword.isBuffered = false;
    sword.isCharging = false;
    sword.isSpinReady = false;
}

/** Starts `name` along the press's aim. */
function startMove(
    step: PredictedStep,
    character: PredictedEntity,
    sword: SwordState,
    name: SwingName,
) {
    startSwing(
        step,
        character,
        sword,
        numberOf(name),
        readMoveAim(step, character, sword, swings[numberOf(name) - 1], aimed),
    );
}

/** Whether the page let go of R this tick without the player, as a lost
 *  focus does. */
function isSpinCanceled(step: PredictedStep, character: Entity) {
    for (const change of readInputChanges(
        step,
        character,
        swordplay.inputs.spin,
    ))
        if (!change.isDown && change.isCanceled) return true;
    return false;
}

/** Whether R was let go this tick, though it may be down again. */
function isSpinLetGo(step: PredictedStep, character: Entity) {
    for (const change of readInputChanges(
        step,
        character,
        swordplay.inputs.spin,
    ))
        if (!change.isDown) return true;
    return false;
}

/** Whether the attack went down this tick: from the tick's changes first,
 *  since a click pressed and let go between two ticks reads up and one let
 *  go and pressed again reads held, then from up on the last tick. */
export function isAttackPressed(
    step: PredictedStep,
    character: Entity,
    wasHeld: boolean,
) {
    for (const change of readInputChanges(
        step,
        character,
        swordplay.inputs.attack,
    ))
        if (change.isDown) return true;
    return readInput(character, swordplay.inputs.attack) && !wasHeld;
}

/** Steps each character's combo and hurt on the player's presses. */
function stepSwords(step: PredictedStep) {
    step.updateEachPredicted(
        swordsmen,
        ([sword, hurt, transform], character) => {
            const isLightDown = readInput(character, swordplay.inputs.attack);
            const isHeavyDown = readInput(character, swordplay.inputs.heavy);
            const isLightPressed = isAttackPressed(
                step,
                character,
                sword.isHeld,
            );
            const isHeavyPressed = isHeavyDown && !sword.isHeavyHeld;
            const isSpinDown =
                skillsSwitch.isOn(step.world, "spin") &&
                readInput(character, swordplay.inputs.spin);
            //  A release ends the hold even where R is down again by the
            //  tick's end: the release spins or drops the charge, and the
            //  press after it starts a new one. A release the page made
            //  drops it.
            const isSpinCanceledNow = isSpinCanceled(step, character);
            const isSpinReleased =
                sword.isSpinHeld &&
                (!isSpinDown || isSpinLetGo(step, character));
            //  A press while the spin cools down charges nothing.
            const isSpinPressed =
                isSpinDown &&
                (!sword.isSpinHeld || isSpinReleased) &&
                !isCoolingDown(character, spinCooldown);
            //  A charge falls when R is let go while a move, its hit pause or
            //  a plunge's fall holds the sword, and when the page let go of R
            //  for the player, so only the player's own release spins.
            if ((isSpinReleased && sword.swing > 0) || isSpinCanceledNow) {
                sword.isCharging = false;
                sword.isSpinReady = false;
            }
            const dt = step.deltaSeconds;
            sword.isHeld = isLightDown;
            sword.isHeavyHeld = isHeavyDown;
            sword.isSpinHeld = isSpinDown;
            //  A fallen body holds no sword: its move, chain and charge
            //  drop, and a press made while it lies down is lost.
            if (character.has(DownedTrait)) {
                dropChain(sword);
                sword.lastSwing = 0;
                //  The blow that felled it ends with the life, so the
                //  return stands free, with no recoil left to play.
                hurt.pauseSeconds = 0;
                hurt.lockSeconds = 0;
                hurt.protectSeconds = 0;
                hurt.dodgeSeconds = 0;
                return;
            }
            const spin = spinSwing;
            //  A hold let go this tick ends at the time it had: a press after
            //  it in the same tick gives the old hold none of its own.
            const isCharging =
                sword.isCharging &&
                isSpinDown &&
                !isSpinReleased &&
                sword.swing === 0;
            if (isCharging) sword.heldSeconds += dt;
            sword.isSpinReady =
                isCharging &&
                sword.heldSeconds >= (spin.chargeSeconds ?? Infinity);
            //  A charge walks slow, as Link walks with his blade out.
            if (isCharging)
                addSpeedModifier(step, character, {
                    key: chargeSlow,
                    more: (spin.heldSpeedShare ?? 1) - 1,
                    seconds: 2 * dt,
                });
            if (character.get(CharacterTrait)?.isGrounded)
                sword.groundY = transform.position.y;
            hurt.protectSeconds = Math.max(0, hurt.protectSeconds - dt);
            hurt.dodgeSeconds = Math.max(0, hurt.dodgeSeconds - dt);
            if (hurt.pauseSeconds > 0) {
                //  The blow's hit pause: the body stands, then reels.
                hurt.pauseSeconds = countDown(hurt.pauseSeconds, dt);
                if (hurt.pauseSeconds === 0) startRecoil(step, character, hurt);
                dropChain(sword);
                sword.lastSwing = 0;
                return;
            }
            if (hurt.lockSeconds > 0) {
                hurt.lockSeconds = Math.max(0, hurt.lockSeconds - dt);
                //  A blow ends the swing and the chain, and a press while
                //  the body reels is lost.
                dropChain(sword);
                sword.lastSwing = 0;
                return;
            }
            if (sword.isLocked || !isWeaponHeld(character, WeaponName.Sword)) {
                dropChain(sword);
                return;
            }
            const isPressed = isLightPressed || isHeavyPressed;
            if (sword.swing > 0 && sword.pauseSeconds > 0) {
                //  The hit pause: the swing stands, and a press is kept.
                sword.pauseSeconds = countDown(sword.pauseSeconds, dt);
                if (isPressed && !sword.isBuffered)
                    bufferPress(step, character, sword, isHeavyPressed);
                if (isSpinPressed) {
                    sword.isCharging = true;
                    sword.heldSeconds = 0;
                }
                if (sword.pauseSeconds > 0) return;
                const swing = swings[sword.swing - 1];
                playClip(step, character, swing.clip, {
                    start: sword.seconds,
                    end: measureSwing(swing),
                    speed: swordTuning.tempo,
                    lockMovement: true,
                });
                if (sword.isLungeOwed) startLunge(step, character, sword);
                sword.isLungeOwed = false;
                return;
            }
            if (sword.swing === 0) {
                sword.sinceContactSeconds += dt;
                const from = readComboState(sword.lastSwing);
                if (isSpinReleased && sword.isCharging) {
                    //  Let go before the ready mark, the charge falls and
                    //  spends nothing.
                    const isReady =
                        sword.heldSeconds >= (spin.chargeSeconds ?? Infinity);
                    dropChain(sword);
                    const move =
                        isReady &&
                        findComboMove(IdleState, ComboInput.SpinCharged, 0);
                    if (move) {
                        startMove(step, character, sword, move);
                        startCooldown(step, character, {
                            key: spinCooldown,
                            seconds: spinTuning.cooldownSeconds,
                        });
                        return;
                    }
                    sword.isCharging = false;
                }
                if (isSpinPressed) {
                    sword.isCharging = true;
                    sword.heldSeconds = 0;
                    return;
                }
                //  A charge holds the sword: a button's press is lost.
                if (sword.isCharging) return;
                if (isHeavyPressed) {
                    const move = findHeavyMove(from, sword.sinceContactSeconds);
                    if (move) startMove(step, character, sword, move);
                    return;
                }
                if (isLightPressed)
                    startMove(
                        step,
                        character,
                        sword,
                        chooseLightMove(
                            character,
                            from,
                            sword.sinceContactSeconds,
                        ),
                    );
                return;
            }
            const swing = swings[sword.swing - 1];
            //  The move's own clock, at the drawn pace.
            const moveSeconds = dt * swordTuning.tempo;
            sword.seconds += moveSeconds;
            if (
                swing.name === SwingName.Plunge &&
                !sword.isStruck &&
                sword.seconds >= swing.windupSeconds
            ) {
                //  The plunge holds its blade down until the feet land.
                sword.seconds = swing.windupSeconds;
                if (!character.get(CharacterTrait)?.isGrounded) {
                    holdPose(step, character, {
                        clip: swing.clip,
                        //  Inside the wind-up's last frame, the fall.
                        seconds: swing.windupSeconds - fallFrameMargin,
                        holdSeconds: 2 * dt,
                    });
                    return;
                }
                endPush(step, character);
            }
            //  On the move's clock while it plays, so the window left once it
            //  ends is the drawn pace's at any tempo.
            if (sword.isStruck) sword.sinceContactSeconds += moveSeconds;
            const recoveryAt = swing.windupSeconds + swing.activeSeconds;
            if (
                isPressed &&
                !sword.isBuffered &&
                sword.seconds >= recoveryAt - comboTiming.bufferSeconds
            )
                bufferPress(step, character, sword, isHeavyPressed);
            //  R pressed in a move charges once the move ends, if it is
            //  still held; one let go in the move is lost.
            if (isSpinPressed) {
                sword.isCharging = true;
                sword.heldSeconds = 0;
            }
            if (!sword.isStruck && sword.seconds >= swing.windupSeconds) {
                sword.isStruck = true;
                sword.sinceContactSeconds = sword.seconds - swing.windupSeconds;
                sword.pauseSeconds = strike(step, character, sword);
                if (sword.pauseSeconds > 0)
                    holdPose(step, character, {
                        clip: swing.clip,
                        seconds: sword.seconds,
                        holdSeconds: sword.pauseSeconds,
                    });
                if (swing.lunge > 0) {
                    if (sword.pauseSeconds > 0) sword.isLungeOwed = true;
                    else startLunge(step, character, sword);
                }
                if (sword.pauseSeconds > 0) return;
                //  The plunge's held pose or the draw took the clip: play
                //  on from the contact.
                if (
                    swing.name === SwingName.Plunge ||
                    readTrait(character, OneShotClipTrait)?.name === drawClip
                )
                    playClip(step, character, swing.clip, {
                        start: sword.seconds,
                        end: measureSwing(swing),
                        speed: swordTuning.tempo,
                        lockMovement: true,
                    });
            }
            if (sword.seconds < measureSwing(swing)) return;
            sword.lastSwing = sword.swing;
            sword.swing = 0;
            if (!sword.isBuffered) return;
            sword.isBuffered = false;
            //  A kept press reads inside the window: the move just ended.
            const next = sword.isBufferHeavy
                ? findHeavyMove(swing.name, 0)
                : chooseLightMove(character, swing.name, 0);
            if (!next) return;
            sword.isCharging = false;
            //  A touch press picks its enemy as the swing starts, so a body
            //  the last cut downed or pushed off gives way to the next.
            const nextSwing = swings[numberOf(next) - 1];
            if (!aimSwingAtTarget(step, character, sword, nextSwing, aimed)) {
                aimed.x = sword.bufferAimX;
                aimed.z = sword.bufferAimZ;
            }
            startSwing(step, character, sword, numberOf(next), aimed);
        },
    );
}

/** How a blow `hurtCharacter` deals pushes. */
export interface HurtOptions {
    /** Metres from the blow's point the push stops at, if it would carry
     *  the body farther: a rooted attacker's reach, so the push never
     *  carries a body that stands still out of it. */
    pushWithin?: number;
}

/** Hurts `character` from the point `from`, on the step that decides
 *  outcomes: a hit pause, then a short push away and a loss of control,
 *  then a blink while nothing hurts it. Answers false while it is still
 *  protected. */
export function hurtCharacter(
    step: AuthoritativeStep,
    character: Entity,
    from: GroundPoint,
    { pushWithin = Infinity }: HurtOptions = {},
): boolean {
    const hurt = readTrait(character, HurtTrait);
    const at = character.get(TransformTrait)?.position;
    if (!hurt || !at || hurt.protectSeconds > 0 || hurt.dodgeSeconds > 0)
        return false;
    lunge.set(at.x - from.x, 0, at.z - from.z);
    const distance = lunge.length();
    if (distance === 0) lunge.set(0, 0, 1);
    //  The full push, or less where it would end past `pushWithin`, and
    //  none for a body already there.
    lunge
        .normalize()
        .multiplyScalar(
            Math.min(
                hurtTiming.pushDistance,
                Math.max(0, pushWithin - distance),
            ),
        );
    const pauseSeconds = hitEffects.pause ? hitFeel.hurtPauseSeconds : 0;
    const blow = { pushX: lunge.x, pushZ: lunge.z };
    grantPredicted(step, character, HurtTrait, (held) => ({
        ...blow,
        pauseSeconds,
        lockSeconds: hurtTiming.lockSeconds,
        protectSeconds: hurtTiming.protectSeconds + pauseSeconds,
        count: held.count + 1,
    }));
    if (pauseSeconds > 0)
        holdPose(step, character, {
            clip: hurtClip,
            seconds: 0,
            holdSeconds: pauseSeconds,
        });
    else startRecoil(step, character, blow);
    return true;
}

/** Hurts each character a rule asked a blow of, once. */
function answerHurtRequests(step: AuthoritativeStep) {
    readEach(step.world, requests, ([request], character) => {
        offset.x = request.fromX;
        offset.z = request.fromZ;
        hurtCharacter(step, character, offset);
        removeTrait(step, character, HurtRequestTrait);
    });
}

const comboHolders = createQuery(ComboTrait, SwordTrait, HurtTrait);
const comboRequests = createQuery(ComboRequestTrait, ComboTrait);

/** Steps each character's combo: a stack a landed swing, all lost to a
 *  blow taken, else the moment running down. */
function stepCombos(step: PredictedStep) {
    step.updateEachPredicted(comboHolders, ([combo, sword, hurt]) => {
        stepCombo(combo, {
            landed: sword.landed,
            hurts: hurt.count,
            deltaSeconds: step.deltaSeconds,
        });
    });
}

const restHolders = createQuery(WeaponTrait, SwordTrait);

/** Steps each character's draw, and plays the sheathe row as the
 *  put-away starts: a swing, its charge or a skill holding
 *  the hands draws the weapon, which every weapon's attack does too, as
 *  the staff's cast locks the sword. After the attacks of the step. */
function stepRests(step: PredictedStep) {
    step.updateEachPredicted(restHolders, ([weapon, sword], character) => {
        const wasPuttingAway = weapon.isPuttingAway;
        stepRest(
            weapon,
            sword.swing > 0 || sword.isLocked || sword.isCharging,
            step.deltaSeconds,
        );
        //  Whatever drew the sword again, such as a charge or the combo
        //  burst's orbit, ends the put-away's row with it.
        if (
            weapon.isDrawn &&
            !weapon.isPuttingAway &&
            readTrait(character, OneShotClipTrait)?.name === sheatheClip
        )
            stopClip(step, character);
        //  A body standing still puts the sword back by hand; a step
        //  stops the row, and the sword still goes in at the beat's end.
        if (
            !weapon.isPuttingAway ||
            wasPuttingAway ||
            weapon.held !== WeaponName.Sword ||
            !(character.get(CharacterTrait)?.isGrounded ?? true) ||
            isMovementLocked(step, character)
        )
            return;
        playClip(step, character, sheatheClip, { stopOnMove: true });
    });
}

/** Sets each combo a rule asked for, with the whole moment, once. */
function answerComboRequests(step: AuthoritativeStep) {
    readEach(step.world, comboRequests, ([request], character) => {
        grantPredicted(step, character, ComboTrait, (held) => ({
            ...held,
            stacks: capStacks(request.stacks),
            secondsLeft: request.stacks > 0 ? comboTuning.stackSeconds : 0,
        }));
        removeTrait(step, character, ComboRequestTrait);
    });
}

/** Counts each blow a training post takes, and shakes it. */
function countPostHits(step: AuthoritativeStep) {
    for (const struck of readEvents(step, SwordStruckEvent)) {
        const post = struck.entity?.get(TrainingPostTrait);
        if (!post || !struck.entity) continue;
        setTrait(step, struck.entity, TrainingPostTrait, {
            hits: post.hits + 1,
            shakeSeconds: 0.25,
        });
    }
    readEach(step.world, posts, ([post], entity) => {
        if (post.shakeSeconds <= 0) return;
        setTrait(step, entity, TrainingPostTrait, {
            hits: post.hits,
            shakeSeconds: Math.max(0, post.shakeSeconds - step.deltaSeconds),
        });
    });
}

/** The adventurer's sword: aimed moves on the left and right buttons and
 *  their touch buttons, walked by `comboRows`, and the hurt a blow brings. */
export const swordplay = definePlugin(() => ({
    name: "swordplay",
    requires: [characters, cooldowns],
    inputs: {
        //  Held, not an edge, as is the right button: the step reads each
        //  press on its rising edge itself. The left button holds it
        //  through the skill wheel, which shares that button.
        attack: buttonInput({
            keys: [],
            gamepad: [GamepadButton.West],
            touch: { label: "Attack", icon: "swords" },
        }),
        //  Binding the right button keeps the page's menu off the canvas,
        //  as the engine's keys say. On a pad, Hades' attack and special
        //  sit on West and North (from memory), and so do these two.
        heavy: buttonInput({
            keys: ["MouseRight"],
            gamepad: [GamepadButton.North],
            touch: { label: "Heavy", icon: "swords" },
        }),
        //  The spin skill: held to charge, let go to spin. No touch
        //  control of its own: the skill bar's button holds it.
        spin: buttonInput({
            keys: ["KeyR"],
            gamepad: [GamepadButton.RightTrigger],
        }),
        //  Where the pointer aims, in world axes, as the engine's aim: x
        //  is world +x and y is world -z. A view fills it each frame.
        aim: vector2Input(),
        //  Held while a finger is the input in use, so a press turns to
        //  the nearest enemy in reach. A view holds it; no key, pad
        //  button or touch control of its own.
        nearestAim: buttonInput(),
    },
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, SwordTrait);
        addTrait(writer, character, HurtTrait);
        addTrait(writer, character, ComboTrait);
        addTrait(writer, character, AimTargetTrait);
    },
    systems: [
        defineSystem({
            name: "aimTarget",
            phase: Phase.Input,
            predicted: true,
            run: stepAimTargets,
        }),
        defineSystem({
            name: "swing",
            phase: Phase.Input,
            predicted: true,
            run: stepSwords,
        }),
        defineSystem({
            name: "combo",
            phase: Phase.Input,
            predicted: true,
            run: stepCombos,
        }),
        defineSystem({
            name: "rest",
            phase: Phase.Rules,
            predicted: true,
            run: stepRests,
        }),
        defineSystem({
            name: "comboRequests",
            phase: Phase.Rules,
            run: answerComboRequests,
        }),
        defineSystem({
            name: "hurt",
            phase: Phase.Rules,
            run: answerHurtRequests,
        }),
        defineSystem({
            name: "posts",
            phase: Phase.Rules,
            run: countPostHits,
        }),
    ],
}));
