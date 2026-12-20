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
import { markSkill, readSkillPress, SkillName, strikeArea } from "./skillHits";
import {
    handSwordToSkill,
    HurtTrait,
    isHurtOrDown,
    SwingName,
    SwingShape,
    SwordTrait,
    swings,
    swingTargetRadius,
    swordplay,
    swordTuning,
    type Swing,
    type SwordState,
} from "./swordplay";

//  Multi slash: five fast cuts on one press, each its own hit and number,
//  as MapleStory's warrior multi-hits stack their numbers in one column
//  and Hades' rapid specials stutter several light hits into one button
//  (from memory). Each cut is one of the combo's own moves, played faster
//  than the one before, and the fifth a heavy one with a longer coil.
//  The skill keeps the id `triple-slash`, which saves hold.

/** The multi slash's numbers, in metres and seconds at the drawn pace,
 *  which the devtools' skill row tunes live. */
export const tripleTuning = {
    /** Metres each cut reaches from the body, and the arc it covers. */
    reach: 1.9,
    arcRadians: 2.4,
    /** The first four cuts' damage, and the fifth's. */
    damage: 1,
    finalDamage: 1,
    /** Metres each knocks a body along the aim, and the fifth's. */
    knock: 0.12,
    finalKnock: 0.6,
    /** Seconds each holds a struck body still, and the fifth's. */
    pauseSeconds: 1 / 60,
    finalPauseSeconds: 4 / 60,
    /** Seconds before the next, from the press. */
    cooldownSeconds: 2,
};

/** One cut: the combo move whose row and slash it plays, and the share
 *  of that move's pace it plays at. */
export interface TripleCut {
    swing: SwingName;
    speed: number;
}

/** The five cuts in order: each a stroke the one before did not make,
 *  faster each time, then the cross cut at the combo's own pace. */
export const tripleCuts: readonly TripleCut[] = [
    { swing: SwingName.Diagonal, speed: 0.8 },
    { swing: SwingName.Sweep, speed: 1.3 },
    { swing: SwingName.Chop, speed: 2.6 },
    { swing: SwingName.Diagonal, speed: 1.9 },
    { swing: SwingName.CrossCut, speed: 0.9 },
];

/** What the multi slash is doing. */
export enum SlashAct {
    Idle = "idle",
    /** The cuts run, the body committed. */
    Slash = "slash",
}

/** The cooldown the multi slash starts at its press. */
export const tripleCooldown = defineCooldown("tripleSlash");

const slashDefaults = {
    act: SlashAct.Idle as SlashAct,
    seconds: 0,
    /** Cuts whose row has started of this press, and cuts landed. */
    cuts: 0,
    hits: 0,
    aimX: 0,
    aimZ: -1,
    /** Presses started, so a view plays each once. */
    count: 0,
    isKept: false,
    keptSeconds: 0,
    keptAimX: 0,
    keptAimZ: -1,
};

/** The multi slash's record, as its trait holds it. */
export type SlashState = typeof slashDefaults;

/** The states a slash step writes. */
interface SlashSwordStates {
    slash: SlashState;
    sword: SwordState;
}

/** A character's multi slash: its act, its aim and its kept press. */
export const TripleSlashTrait = defineTrait("tripleSlash", slashDefaults, {
    predicted: true,
});

//  Each cut's place in `swings`, checked once as the module loads, since
//  no type ties a cut's name to the table's rows.
const cutPlaces = tripleCuts.map(({ swing }) => {
    const place = swings.findIndex(({ name }) => name === swing);
    if (place < 0)
        throw new Error(
            `The multi slash cuts with the combo move "${swing}", which swordplay.ts's swings does not hold: add the move there or change tripleCuts.`,
        );
    return place;
});
const findMove = (index: number): Swing => swings[cutPlaces[index]];

/** Seconds from the press, at the drawn pace, each cut's row starts and
 *  lands, and the whole skill ends: each row starts as the cut before
 *  has passed, and the fifth plays out its follow-through. */
export interface CutSeconds {
    starts: number[];
    contacts: number[];
    endSeconds: number;
}

const cutSeconds: CutSeconds = {
    starts: tripleCuts.map(() => 0),
    contacts: tripleCuts.map(() => 0),
    endSeconds: 0,
};

/** The cuts' seconds, written into one record kept for every call. */
export function measureCuts(): CutSeconds {
    let at = 0;
    for (let index = 0; index < tripleCuts.length; index += 1) {
        const { speed } = tripleCuts[index];
        const move = findMove(index);
        cutSeconds.starts[index] = at;
        cutSeconds.contacts[index] = at + move.windupSeconds / speed;
        at = cutSeconds.contacts[index] + move.activeSeconds / speed;
        cutSeconds.endSeconds = at + move.recoverySeconds / speed;
    }
    return cutSeconds;
}

/** What the sword's view reads of a move to draw its slash. */
export type ShownCut = Pick<
    SwordState,
    "count" | "swing" | "isStruck" | "aimX" | "aimZ"
>;

const shownCut: ShownCut = {
    count: 0,
    swing: 0,
    isStruck: false,
    aimX: 0,
    aimZ: -1,
};

/** The move the sword's view draws: while the multi slash runs, its last
 *  landed cut as the combo move it plays, counted below 0 so it never
 *  matches a swing's count; otherwise the sword's own swing. */
export function readShownCut(
    slash: SlashState | undefined,
    sword: SwordState,
): ShownCut {
    if (!slash || slash.act !== SlashAct.Slash || slash.hits === 0)
        return sword;
    shownCut.count = -(slash.count * tripleCuts.length + slash.hits);
    shownCut.swing = cutPlaces[slash.hits - 1] + 1;
    shownCut.isStruck = true;
    shownCut.aimX = slash.aimX;
    shownCut.aimZ = slash.aimZ;
    return shownCut;
}

const slashers = createQuery(
    TripleSlashTrait,
    SwordTrait,
    HurtTrait,
    TransformTrait,
);
const aimed = { x: 0, z: 0 };
const facingPoint = { x: 0, y: 0, z: 0 };
const slashArc = {
    shape: SwingShape.Arc,
    reach: tripleTuning.reach,
    width: 0,
    arcRadians: tripleTuning.arcRadians,
};

/** Plays cut `cut`'s row, from where the skill's clock stands in it. */
function playCut(step: PredictedStep, character: Entity, slash: SlashState) {
    const { speed } = tripleCuts[slash.cuts];
    const move = findMove(slash.cuts);
    playClip(step, character, move.clip, {
        lockMovement: true,
        start: (slash.seconds - cutSeconds.starts[slash.cuts]) * speed,
        end: move.windupSeconds + move.activeSeconds + move.recoverySeconds,
        speed: swordTuning.tempo * speed,
    });
}

/** Lands cut `hit` along the aim, on the spot: its strike and its
 *  mark. */
function landSlash(
    step: PredictedStep,
    character: Entity,
    states: SlashSwordStates,
    hit: number,
) {
    const { slash, sword } = states;
    const isFinal = hit === tripleCuts.length - 1;
    aimed.x = slash.aimX;
    aimed.z = slash.aimZ;
    slashArc.reach = tripleTuning.reach;
    slashArc.arcRadians = tripleTuning.arcRadians;
    strikeArea(step, character, {
        skill: SkillName.TripleSlash,
        area: slashArc,
        aim: aimed,
        damage: isFinal ? tripleTuning.finalDamage : tripleTuning.damage,
        knock: isFinal ? tripleTuning.finalKnock : tripleTuning.knock,
        pauseSeconds: isFinal
            ? tripleTuning.finalPauseSeconds
            : tripleTuning.pauseSeconds,
        hit,
        sword,
    });
    markSkill(step, character, {
        skill: SkillName.TripleSlash,
        area: slashArc,
        aim: aimed,
        hit,
    });
}

/** Steps each character's multi slash on the player's press. */
function stepSlashes(step: PredictedStep) {
    step.updateEachPredicted(slashers, ([slash, sword, hurt], character) => {
        const isHurt = isHurtOrDown(character, hurt);
        measureCuts();
        if (slash.act === SlashAct.Idle) {
            const isPressed = readSkillPress(step, character, {
                skill: SkillName.TripleSlash,
                kept: slash,
                input: tripleSlash.inputs.slash,
                cooldown: tripleCooldown,
                sword,
                isHurt,
                reach: tripleTuning.reach + swingTargetRadius,
            });
            if (!isPressed) return;
            const at = character.get(TransformTrait)?.position;
            if (!at) return;
            Object.assign(slash, {
                act: SlashAct.Slash,
                seconds: 0,
                cuts: 0,
                hits: 0,
                aimX: slash.keptAimX,
                aimZ: slash.keptAimZ,
                count: slash.count + 1,
                isKept: false,
            });
            handSwordToSkill(sword);
            facingPoint.x = at.x + slash.aimX;
            facingPoint.y = at.y;
            facingPoint.z = at.z + slash.aimZ;
            turnTo(step, character, facingPoint, { seconds: 0 });
            playCut(step, character, slash);
            slash.cuts = 1;
            startCooldown(step, character, {
                key: tripleCooldown,
                seconds: tripleTuning.cooldownSeconds,
            });
            return;
        }
        //  A blow taken or a fall ends it before its next cut lands: the
        //  body reels as from any swing.
        if (isHurt) {
            slash.act = SlashAct.Idle;
            sword.isLocked = false;
            return;
        }
        //  The rows' own clock, as the sword's moves keep it.
        slash.seconds += step.deltaSeconds * swordTuning.tempo;
        while (
            slash.hits < tripleCuts.length &&
            slash.seconds >= cutSeconds.contacts[slash.hits] - 1e-6
        ) {
            landSlash(step, character, { slash, sword }, slash.hits);
            slash.hits += 1;
        }
        if (slash.seconds >= cutSeconds.endSeconds - 1e-6) {
            slash.act = SlashAct.Idle;
            sword.isLocked = false;
            return;
        }
        while (
            slash.cuts < tripleCuts.length &&
            slash.seconds >= cutSeconds.starts[slash.cuts] - 1e-6
        ) {
            playCut(step, character, slash);
            slash.cuts += 1;
        }
    });
}

/** The multi slash: E, a gamepad's right shoulder or the bar's button
 *  cuts five times along the held move. */
export const tripleSlash = definePlugin(() => ({
    name: "triple-slash",
    requires: [characters, swordplay, cooldowns],
    inputs: {
        //  No touch control of its own: the skill bar's button presses it.
        slash: buttonInput({
            edge: true,
            keys: ["KeyE"],
            gamepad: [GamepadButton.RightShoulder],
        }),
    },
    onCharacterSpawn: ({ writer, character }) => {
        addTrait(writer, character, TripleSlashTrait);
    },
    systems: [
        defineSystem({
            name: "slash",
            phase: Phase.Input,
            predicted: true,
            after: [swordplay.systems.swing],
            run: stepSlashes,
        }),
    ],
}));
