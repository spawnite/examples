//  What the guide dog's drawn rows play as: its acts while it waits, its
//  turns, and how it gets from any frame to its feet and off.

import dogData from "@spawnite/assets/sprites/critters/critter-dog-guide.json";
import { DogMood } from "./dogMood";

/** A frame of the sheet by its name, and the milliseconds it is held. A
 *  side row is drawn facing left; a name that says `-right` is its mirror. */
export type Beat = readonly [frame: string, milliseconds: number];

/** The way it faces in the picture. */
export enum DogWay {
    Left = "left",
    Right = "right",
    Up = "up",
    Down = "down",
}

/** A way side on, the only ways its run, its jump and its mood walks are
 *  drawn. */
export type DogSide = DogWay.Left | DogWay.Right;

/** The way `x` east and `z` south reads: side on wherever it leans that
 *  way at all, where its run shows best. */
export const readDogWay = (x: number, z: number) =>
    Math.abs(x) > 0.3 * Math.hypot(x, z)
        ? x < 0
            ? DogWay.Left
            : DogWay.Right
        : z > 0
          ? DogWay.Down
          : DogWay.Up;

/** The side it faces, its own where it faces one, left otherwise. */
export const readSide = (way: DogWay): DogSide =>
    way === DogWay.Right ? DogWay.Right : DogWay.Left;

/** A row's frames in the order given, each held its own time. */
export const beats = (
    row: string,
    ...held: readonly (readonly [index: number, milliseconds: number])[]
): readonly Beat[] =>
    held.map(([index, milliseconds]) => [`${row}-${index}`, milliseconds]);

/** A row the sheet's own recipe makes, in the sheet's frame order, each
 *  frame held the sheet's duration, so a tuned recipe plays as tuned. */
function readSheetRow(tag: string): readonly Beat[] {
    const found = dogData.meta.frameTags.find(({ name }) => name === tag);
    if (!found) throw new Error(`The guide dog's sheet has no row ${tag}`);
    const names = Object.keys(
        dogData.frames,
    ) as (keyof typeof dogData.frames)[];
    return names
        .slice(found.from, found.to + 1)
        .map((name) => [name, dogData.frames[name].duration]);
}

/** Beats drawn facing left, facing `way`. */
export const facing = (held: readonly Beat[], way: DogWay): readonly Beat[] =>
    way === DogWay.Right
        ? held.map(([frame, milliseconds]) => [
              frame.replace("-left", "-right"),
              milliseconds,
          ])
        : held;

/** The sheet's own frame for a name, and whether it is drawn mirrored. The
 *  stroll's frames are the side's own walk, which the sheet names by the
 *  side alone. */
export const readDrawn = (frame: string) => ({
    name: frame.replace("-right", "-left").replace("stroll-", ""),
    isMirrored: frame.includes("-right"),
});

export const measureBeats = (held: readonly Beat[]) =>
    held.reduce((total, [, milliseconds]) => total + milliseconds, 0);

/** The frame `milliseconds` into the beats, the last one held. */
export const readBeat = (held: readonly Beat[], milliseconds: number) => {
    let left = milliseconds;
    for (const [frame, length] of held) {
        if (left < length) return frame;
        left -= length;
    }
    return held[held.length - 1][0];
};

//  Its turns to face the player, from each way it runs, and back.
const turnFromSide: readonly Beat[] = [
    ...beats("turn-left-down", [0, 90], [1, 90], [2, 90]),
    ["down-0", 80],
];
const turnToSide = beats("turn-left-down", [2, 70], [1, 65], [0, 60]);
const turnAwayFromSide = beats("turn-up-left", [2, 50], [1, 50], [0, 60]);
const turnTo = (way: DogWay) =>
    way === DogWay.Down
        ? []
        : way === DogWay.Up
          ? [...turnToSide, ...turnAwayFromSide]
          : facing(turnToSide, way);

const sitDown = beats(
    "sit-down",
    [0, 90],
    [1, 80],
    [2, 80],
    [3, 130],
    [4, 110],
    [5, 140],
);
const rise = beats("rise-down", [0, 90], [1, 60], [2, 60], [3, 70], [4, 70]);
const jump = beats(
    "jump-down",
    [0, 120],
    [1, 60],
    [2, 80],
    [3, 100],
    [4, 80],
    [5, 110],
    [6, 110],
);
const wag = beats(
    "wag-down",
    [0, 70],
    [1, 50],
    [2, 50],
    [3, 70],
    [4, 50],
    [5, 50],
);
const wagSeated = beats(
    "wag-seated-down",
    [0, 80],
    [1, 60],
    [2, 60],
    [3, 80],
    [4, 60],
    [5, 60],
);
const barkSeated = beats(
    "bark-seated-down",
    [0, 80],
    [1, 110],
    [2, 80],
    [3, 110],
    [4, 100],
);

/** From a run `way` into its seat, facing the player. */
export const readArrival = (way: DogWay): readonly Beat[] =>
    way === DogWay.Down
        ? sitDown
        : way === DogWay.Up
          ? [
                ...beats("turn-up-left", [0, 90], [1, 80], [2, 80]),
                ...turnFromSide,
                ...sitDown,
            ]
          : [...facing(turnFromSide, way), ...sitDown];

/** From its seat onto its feet, facing `way`. */
export const readRise = (way: DogWay): readonly Beat[] => [
    ...rise,
    ...turnTo(way),
];

/** Sitting and breathing, what it does between its acts. */
export const breathe = beats("seated-down", [0, 620], [1, 560]);

const scratching = beats("scratch-seated-down", [2, 70], [3, 70]);
const scratchingLower = beats("scratch-seated-down", [4, 70], [5, 70]);

/** What it does where it sits, each from and back to a breath. */
export const seatedActs = {
    ear: beats("seated-down", [2, 80], [3, 110], [2, 70], [3, 130]),
    tilt: beats("tilt-down", [0, 80], [1, 80], [2, 950], [1, 90], [0, 90]),
    wag: [...wagSeated, ...wagSeated, ...wagSeated],
    /** Over on one hip, a hind leg out, its tail going. */
    lounge: beats(
        "lounge-down",
        [0, 110],
        [1, 110],
        [2, 130],
        [3, 600],
        [4, 560],
        [3, 420],
        [5, 130],
        [3, 130],
        [5, 130],
        [3, 130],
        [5, 130],
        [3, 600],
        [4, 560],
        [2, 110],
        [1, 100],
        [0, 100],
    ),
    scratch: [
        ...beats("scratch-seated-down", [0, 110], [1, 110]),
        ...scratching,
        ...scratchingLower,
        ...scratching,
        ...scratchingLower,
        ...scratching,
        ...scratchingLower,
        ...beats("scratch-seated-down", [6, 130], [7, 260]),
    ],
    /** Flat on the ground, its chin down, and a doze. */
    lie: beats(
        "lie-down",
        [0, 110],
        [1, 110],
        [2, 110],
        [3, 700],
        [4, 900],
        [5, 1900],
        [4, 500],
        [3, 220],
        [2, 110],
        [1, 110],
        [0, 110],
    ),
    /** Up on its feet to shake its coat out, then down again. */
    shake: [
        ...rise,
        ...beats(
            "shake-down",
            [0, 110],
            [1, 60],
            [2, 60],
            [3, 60],
            [4, 60],
            [1, 60],
            [2, 60],
            [5, 70],
            [6, 240],
        ),
        ...sitDown,
    ],
    /** Up on its feet for two jumps, then down again. */
    call: [...rise, ...jump, ...jump, ...wag, ...sitDown],
} satisfies Record<string, readonly Beat[]>;

//  ---- Lying down ----

/** From standing side on down onto its chest, its head up, and back. */
const lieOnChest = beats(
    "lie-chest-left",
    [0, 110],
    [1, 110],
    [2, 120],
    [3, 130],
    [4, 160],
    [5, 400],
);
const getUpFromChest = beats(
    "lie-chest-left",
    [4, 90],
    [3, 90],
    [2, 90],
    [1, 90],
    [0, 110],
);
const chestBreath = beats(
    "rest-chest-left",
    [0, 600],
    [1, 500],
    [2, 600],
    [3, 500],
);
const flatBreath = beats(
    "sleep-flat-left",
    [0, 700],
    [1, 600],
    [2, 800],
    [3, 700],
);

/** A way it lies, reached from and left back to lying on its chest with
 *  its head up, and its small moves there, each from and back to the
 *  pose. A move named twice comes up twice as often. */
interface RestPose {
    into: readonly Beat[];
    out: readonly Beat[];
    moves: readonly (readonly Beat[])[];
}

const onChest: RestPose = {
    into: [],
    out: [],
    moves: [
        chestBreath,
        chestBreath,
        chestBreath,
        /** An ear flicked up. */
        beats("rest-chest-left", [0, 300], [4, 140], [5, 140], [0, 400]),
        /** A pant, then its tail thumped. */
        beats("rest-chest-left", [6, 900], [0, 200], [7, 120], [8, 160]),
        beats(
            "yawn-chest-left",
            [0, 140],
            [1, 140],
            [2, 500],
            [3, 200],
            [4, 140],
            [5, 140],
        ),
        /** A look at the player, then over its shoulder. */
        beats(
            "look-chest-left",
            [0, 160],
            [1, 140],
            [2, 700],
            [3, 140],
            [4, 140],
            [5, 700],
            [6, 160],
        ),
        /** Over onto its back, paws up, a wriggle, and back over. */
        beats(
            "roll-left",
            [0, 130],
            [1, 120],
            [2, 120],
            [3, 200],
            [4, 160],
            [5, 160],
            [6, 160],
            [3, 200],
            [7, 120],
            [8, 120],
            [9, 130],
        ),
    ],
};

/** Its chin down on its paws, its eyes shut. */
const dozing: RestPose = {
    into: beats("doze-chest-left", [0, 160], [1, 160], [2, 200]),
    out: beats("doze-chest-left", [2, 160], [1, 140], [0, 140]),
    moves: [
        beats("doze-chest-left", [3, 2400]),
        beats("doze-chest-left", [3, 2400]),
        /** Its head lifted a little, and down again. */
        beats("doze-chest-left", [2, 500], [3, 1600]),
    ],
};

/** Flopped flat on its side, asleep, its paws paddling as it dreams. */
const onSide: RestPose = {
    into: beats("flop-left", [0, 140], [1, 120], [2, 120], [3, 160], [4, 500]),
    out: beats("flop-left", [3, 120], [2, 110], [1, 110], [0, 140]),
    moves: [
        flatBreath,
        flatBreath,
        beats("sleep-flat-left", [4, 90], [5, 90], [6, 90], [7, 400]),
    ],
};

/** From its doze round into a ring, and back. */
const curlUp = beats("curl-in-left", [0, 260]);
const curlBreath = readSheetRow("curl-breath-left");

/** Curled in a ring, asleep, breathing, its paws twitching as it dreams. */
const curled: RestPose = {
    into: [...dozing.into, ...beats("doze-chest-left", [3, 600]), ...curlUp],
    out: [...beats("curl-in-left", [0, 200]), ...dozing.out],
    moves: [curlBreath, curlBreath, readSheetRow("curl-dream-left")],
};

/** The ways it lies awake, and those it sleeps in, after a long wait or
 *  at night. Lying on its chest comes first in the awake ones. */
export const restPoses = {
    awake: [onChest, dozing, onSide],
    sleepy: [dozing, onSide, curled],
} satisfies Record<string, readonly RestPose[]>;

/** Seconds it stays in a pose, and the share of rests it changes pose. */
export const restTuning = { least: 10, most: 25, changeShare: 0.5 };

/** What a rest is picked by. */
interface RestPick {
    /** Whether it has waited long enough, or it is night, to sleep. */
    isSleepy: boolean;
    /** Each call from 0 to 1, such as `Math.random`. */
    roll: () => number;
    /** Seconds a sleepy rest sleeps, such as through a whole wait by the
     *  goal, in place of a pick between `restTuning`'s. */
    sleepSeconds?: number;
}

/** A pose's way in, its moves for `seconds`, and its way out. */
function readStay(pose: RestPose, seconds: number, roll: () => number) {
    const stay: Beat[] = [...pose.into];
    const end = measureBeats(stay) + seconds * 1000;
    while (measureBeats(stay) < end)
        stay.push(...pose.moves[Math.floor(roll() * pose.moves.length)]);
    return [...stay, ...pose.out];
}

/** A rest on its side, facing left: down onto its chest, 10 to 25
 *  seconds in a pose, sometimes another pose after, and up again. A
 *  sleepy dog lies on its chest a moment, then sleeps. */
export function readRest({
    isSleepy,
    roll,
    sleepSeconds,
}: RestPick): readonly Beat[] {
    const seconds = () =>
        restTuning.least + roll() * (restTuning.most - restTuning.least);
    const pick = (poses: readonly RestPose[]) =>
        poses[Math.floor(roll() * poses.length)];
    const first = isSleepy ? onChest : pick(restPoses.awake);
    const stays = [readStay(first, isSleepy ? 3 : seconds(), roll)];
    if (isSleepy || roll() < restTuning.changeShare) {
        const next = pick(
            (isSleepy ? restPoses.sleepy : restPoses.awake).filter(
                (pose) => pose !== first,
            ),
        );
        stays.push(
            readStay(next, (isSleepy && sleepSeconds) || seconds(), roll),
        );
    }
    return [...lieOnChest, ...stays.flat(), ...getUpFromChest];
}

/** From its seat down to rest side on, facing `side`, and back into it. */
export const readRestAct = (rest: readonly Beat[], side: DogWay) => [
    ...rise,
    ...turnTo(side),
    ...facing(rest, side),
    ...facing(turnFromSide, side),
    ...sitDown,
];

/** Its tail thumped twice where it lies, for a player who comes near. */
const thump = beats(
    "rest-chest-left",
    [7, 120],
    [8, 120],
    [7, 120],
    [8, 120],
    [7, 120],
    [8, 300],
);

/** From `frame`, lying, its head up and its tail going for the player
 *  who comes near, then a short rest and back into its seat; null where
 *  it is not lying. */
export function readLyingGreeting(
    frame: string,
    roll: () => number,
): readonly Beat[] | null {
    const { name, isMirrored } = readDrawn(frame);
    const toChest = readToChest(name);
    if (!toChest) return null;
    const side = isMirrored ? DogWay.Right : DogWay.Left;
    return [
        ...facing(
            [
                ...toChest,
                ...thump,
                ...readStay(onChest, 6, roll),
                ...getUpFromChest,
            ],
            side,
        ),
        ...facing(turnFromSide, side),
        ...sitDown,
    ];
}

/** From `frame`, lying, straight up and into its seat, as a goal it
 *  slept by gives; null where it is not lying. */
export function readWake(frame: string): readonly Beat[] | null {
    const { name, isMirrored } = readDrawn(frame);
    const toChest = readToChest(name);
    if (!toChest) return null;
    const side = isMirrored ? DogWay.Right : DogWay.Left;
    return [
        ...facing([...toChest, ...getUpFromChest], side),
        ...facing(turnFromSide, side),
        ...sitDown,
    ];
}

/** What it gets up and walks about for, seen from the side. */
export const strollActs = {
    sniff: beats(
        "sniff-left",
        [0, 110],
        [1, 110],
        [2, 130],
        [3, 170],
        [4, 130],
        [5, 150],
        [2, 130],
        [3, 170],
        [4, 150],
        [6, 120],
        [7, 240],
    ),
    stretch: beats(
        "stretch-left",
        [0, 120],
        [1, 110],
        [2, 120],
        [3, 900],
        [4, 320],
        [5, 120],
        [6, 160],
    ),
    /** A play bow held, its tail going. */
    bow: beats(
        "bow-left",
        [0, 110],
        [1, 120],
        [2, 160],
        [3, 140],
        [4, 140],
        [5, 140],
        [6, 140],
        [3, 140],
        [4, 140],
        [5, 140],
        [6, 140],
        [7, 160],
    ),
    /** At a butterfly over its nose, which gets away. */
    snap: beats(
        "snap-left",
        [0, 420],
        [1, 160],
        [2, 160],
        [3, 80],
        [4, 110],
        [5, 110],
        [6, 260],
        [7, 700],
    ),
} satisfies Record<string, readonly Beat[]>;

/** Seconds into the snap its jaws shut. */
export const snapBiteSeconds = 0.82;

export type SeatedAct = keyof typeof seatedActs;
export type StrollAct = keyof typeof strollActs;
/** Down to rest side on, which `readRest` lays out. */
export const restAct = "rest";
export type DogAct = SeatedAct | StrollAct | typeof restAct;

export const isStrollAct = (act: DogAct): act is StrollAct =>
    act !== restAct && act in strollActs;

/** An act on its side, then back into its seat. */
export const readStrollAct = (act: StrollAct, way: DogWay) => [
    ...facing(strollActs[act], way),
    ...facing(turnFromSide, way),
    ...sitDown,
];

/** The small acts, which it plays from the moment it sits. */
const smallActs = ["ear", "tilt", "wag"] as const;
/** The ones for when the player keeps it waiting. */
export const longActs = [
    "lounge",
    "scratch",
    "lie",
    "shake",
    "sniff",
    "stretch",
    "snap",
    "bow",
] as const;
/** How many of the long acts' share a rest takes, so it lies most of the
 *  time it is kept waiting. */
const restShare = longActs.length + 3;

/** What the next act is picked by. */
interface ActPick {
    last: DogAct | null;
    /** Whether it has waited long enough for the long acts. */
    isSettled: boolean;
    /** Whether the player is too far off to see a small act. */
    isFar: boolean;
    /** Whether it sits by the goal, where lying blocks no way. */
    canRest: boolean;
    /** From 0 to 1. */
    roll: number;
}

/** The next act, never the last one again. */
export function pickAct({
    last,
    isSettled,
    isFar,
    canRest,
    roll,
}: ActPick): DogAct {
    const open: readonly DogAct[] = [
        ...smallActs,
        ...(isFar ? (["call"] as const) : []),
        ...(isSettled ? longActs : []),
        ...(isSettled && canRest ? Array<DogAct>(restShare).fill(restAct) : []),
    ];
    const others = open.filter((act) => act !== last);
    return others[Math.floor(roll * others.length)];
}

//  ---- At the dummy ----

/** In the dummy's reach it bows and springs up at it, again and again. */
export const dare = facing(
    beats("leap-left", [5, 200], [6, 150]),
    DogWay.Right,
);
/** As long as the showing's hop, whose flight the fourth to the sixth
 *  frames are: it rocks onto its haunches, pushes off, reaches back with
 *  its hind legs and settles into a bow. */
export const hopBack = facing(
    beats(
        "spring-back-left",
        [0, 90],
        [1, 60],
        [2, 60],
        [3, 80],
        [4, 85],
        [5, 75],
        [6, 80],
        [7, 80],
        [8, 90],
    ),
    DogWay.Right,
);
export const callIn = [...barkSeated, ...readRise(DogWay.Right)];
/** Its bow held through the lash, then back into its seat. */
export const watchLash = [
    ...facing(beats("spring-back-left", [8, 420], [7, 90]), DogWay.Right),
    ...facing(turnFromSide, DogWay.Right),
    ...sitDown,
];

/** A bark from its seat as it hands the turn over. */
export const handOver = [...barkSeated, ...breathe];

/** The frames it is off the ground in, where its shadow shrinks. */
export const isAirborne = (frame: string) =>
    /^(jump-down-[234]|leap-left-[234]|jump-land-left-0|spring-back-left-[345]|snap-left-[34])$/.test(
        frame,
    );

//  ---- Its moods ----

/** Its walk, the side's own when calm and its mood's otherwise, `step`
 *  frames on. */
export const readWalkFrame = (mood: DogMood, way: DogWay, step: number) =>
    mood === DogMood.Calm
        ? `stroll-${way}-${2 + (step % 4)}`
        : `${mood}-walk-${way}-${step % 4}`;

/** Metres a second it leads at in a mood it walks in, so the mood reads:
 *  glad at a brisk walk, sad at a trudge, scared at a creep. */
const moodPace: Partial<Record<DogMood, number>> = {
    [DogMood.Happy]: 3.2,
    [DogMood.Sad]: 1.5,
    [DogMood.Scared]: 1.4,
};

/** The pace it leads at in `mood` facing `way`, where its mood walk is
 *  drawn, or null where it runs. */
export const readMoodPace = (mood: DogMood, way: DogWay) =>
    way === DogWay.Left || way === DogWay.Right
        ? (moodPace[mood] ?? null)
        : null;

/** The side it cowers toward: the enemy's, at `threatX` east, or the side
 *  it faces where no enemy is seen, such as for a hurt alone. */
export const readCowerSide = (
    threatX: number | null,
    placeX: number,
    way: DogWay,
): DogSide =>
    threatX === null
        ? readSide(way)
        : threatX < placeX
          ? DogWay.Left
          : DogWay.Right;

/** A flinch, sinking low with its tail tucked. */
const cowerDown = beats("cower-left", [0, 70], [1, 100], [2, 120]);
/** Its crouch, trembling, which plays again while it is scared. */
export const tremble = beats("cower-left", [3, 90], [2, 90]);

/** From `frame` up and side on facing `way`, into its crouch, or null while
 *  it must finish a move first. */
export function readScared(frame: string, way: DogWay): readonly Beat[] | null {
    const up = readDeparture(frame, way);
    return up && [...up, ...facing([...cowerDown, ...tremble], way)];
}

/** Up out of its crouch facing `way`, and back into its seat. */
export const readFromCower = (way: DogWay): readonly Beat[] => [
    ...facing(beats("cower-left", [1, 110], [0, 100]), way),
    ...facing(turnFromSide, way),
    ...sitDown,
];

/** A running jump side on, each frame by the metres it covers: two strides
 *  of the run, the leap's push and flight, and its landing. */
const runningJump = [
    ["run-left-0", 0.35],
    ["run-left-1", 0.35],
    ["leap-left-1", 0.7],
    ["leap-left-2", 0.7],
    ["jump-land-left-0", 0.7],
    ["jump-land-left-1", 0.6],
] as const;
export const jumpMetres = runningJump.reduce(
    (total, [, metres]) => total + metres,
    0,
);
/** The run's frame the landing goes on into. */
export const jumpLandsOnStride = 5;

/** The running jump's frame `metres` into it, facing `way`. */
export function readJumpFrame(way: DogSide, metres: number) {
    let left = metres;
    for (const [frame, length] of runningJump) {
        if (left < length) return frame.replace("-left", `-${way}`);
        left -= length;
    }
    return runningJump[runningJump.length - 1][0].replace("-left", `-${way}`);
}

/** Whether each stretch between `points`, in order along its route, keeps
 *  to `side`, so a jump over them never turns up or down. */
export function isRunOnSide(
    points: readonly { x: number; z: number }[],
    side: DogSide,
) {
    for (let index = 1; index < points.length; index += 1) {
        const from = points[index - 1];
        const to = points[index];
        if (readDogWay(to.x - from.x, to.z - from.z) !== side) return false;
    }
    return true;
}

/** The least speed it jumps at, the clear straight it needs beyond the
 *  jump, the least seconds between two, and the share of strides it jumps
 *  on where it may. A lead's sprint off its seat reaches about 6.4 m/s
 *  with 5 m to go at its first full stride, and slows into its stop after
 *  that, so the floor sits under it. A lead runs about 7 m, so the jump
 *  may land into its stop, and few strides are long and clear enough, so
 *  it takes about one in three of them. */
export const jumpTuning = {
    leastSpeed: 6,
    clearBeyond: 0.3,
    leastSeconds: 5,
    chance: 0.35,
};

/** What a jump is weighed by, at the start of a stride. */
interface JumpCheck {
    way: DogWay;
    speed: number;
    /** Metres of straight way ahead of it. */
    clearMetres: number;
    sinceJumpSeconds: number;
    /** From 0 to 1. */
    roll: number;
    mood: DogMood;
}

/** Whether it jumps on this stride: now and then on a long clear run, side
 *  on, never into a turn and only when calm: a mood has its own pace. */
export const isJumpReady = ({
    way,
    speed,
    clearMetres,
    sinceJumpSeconds,
    roll,
    mood,
}: JumpCheck) =>
    (way === DogWay.Left || way === DogWay.Right) &&
    mood === DogMood.Calm &&
    speed >= jumpTuning.leastSpeed &&
    clearMetres >= jumpMetres + jumpTuning.clearBeyond &&
    sinceJumpSeconds >= jumpTuning.leastSeconds &&
    roll < jumpTuning.chance;

//  ---- Getting off again ----

/** A row's frames from `from` back to its first, at a hurry. */
const backOut = (row: string, from: number): readonly Beat[] =>
    Array.from({ length: from }, (_, index) => [
        `${row}-${from - 1 - index}`,
        70,
    ]);

/** A hurry's milliseconds a frame, on its way off from lying. */
const hurry = 60;

/** A lying frame's way to its chest with its head up, at a hurry, or null
 *  for a frame it is not lying in. */
function readToChest(name: string): readonly Beat[] | null {
    const cut = name.lastIndexOf("-");
    const row = name.slice(0, cut);
    const index = Number(name.slice(cut + 1));
    const hurried = (...indices: number[]): readonly Beat[] =>
        indices.map((at) => [`${row}-${at}`, hurry]);
    const toFirst = Array.from({ length: index }, (_, at) => index - 1 - at);
    /** On to the row's `last` frame, or back to its first where that is
     *  nearer: both are the chest pose. */
    const toNearerEnd = (last: number) =>
        index < last - index
            ? hurried(...toFirst)
            : hurried(
                  ...Array.from(
                      { length: last - index },
                      (_, at) => index + 1 + at,
                  ),
              );
    switch (row) {
        case "rest-chest-left":
            return [];
        case "yawn-chest-left":
            return toNearerEnd(5);
        case "look-chest-left":
            return toNearerEnd(6);
        case "lie-chest-left":
            return index === 5 ? [] : null;
        case "doze-chest-left":
        case "flop-left":
            return hurried(...toFirst);
        case "curl-left":
        case "curl-in-left":
        case "curl-breath-left":
        case "curl-dream-left":
            //  Out of the ring by its way in, then up off its doze.
            return [
                ...(row === "curl-in-left"
                    ? []
                    : beats("curl-in-left", [0, hurry])),
                ...beats("doze-chest-left", [2, hurry], [1, hurry], [0, hurry]),
            ];
        case "sleep-flat-left":
            return beats(
                "flop-left",
                [3, hurry],
                [2, hurry],
                [1, hurry],
                [0, hurry],
            );
        case "roll-left":
            //  Back over the way it went, or on over from its back.
            return index < 3
                ? hurried(...toFirst)
                : hurried(...[7, 8, 9].filter((at) => at > index));
        default:
            return null;
    }
}

/** Up off its chest onto its feet, side on, at a hurry. */
const getUpInAHurry = beats(
    "lie-chest-left",
    [4, hurry],
    [3, hurry],
    [2, hurry],
    [1, hurry],
    [0, hurry],
);

/** Whether `frame` lies on the ground side on. */
export const isLying = (frame: string) =>
    readToChest(readDrawn(frame).name) !== null;

/** The rows it sits, stands and stands side on in, and the frames that
 *  take it out of each, or null for a frame it is in the air or halfway
 *  through a move in. */
function readExit(row: string, index: number): readonly Beat[] | null {
    switch (row) {
        case "seated-down":
        case "tilt-down":
        case "wag-seated-down":
        case "bark-seated-down":
        case "down":
        case "wag-down":
        case "left":
        case "happy-walk-left":
        case "sad-walk-left":
        case "scared-walk-left":
            return [];
        case "cower-left":
            return beats(row, [1, hurry], [0, hurry]);
        case "scratch-seated-down":
            return index === 0 || index === 7
                ? []
                : beats(row, [6, 70], [7, 60]);
        case "lounge-down":
            return backOut(row, Math.min(index, 3));
        case "lie-down":
            return backOut(row, Math.min(index, 3));
        case "jump-down":
        case "shake-down":
            return index === 0 || index === 6 ? [] : null;
        case "sniff-left":
            return index === 0 || index === 7 ? [] : beats(row, [7, 70]);
        case "stretch-left":
            return index === 0 || index === 6
                ? []
                : beats(row, [5, 80], [6, 70]);
        case "snap-left":
            return index > 2 && index < 6 ? null : [];
        case "bow-left":
            //  Down a little way it comes back up, and from the bow itself it
            //  rises as the act does.
            return index < 3
                ? beats(
                      row,
                      ...[1, 0]
                          .slice(2 - index)
                          .map((at) => [at, hurry] as const),
                  )
                : index === 7
                  ? []
                  : beats(row, [7, hurry]);
        case "lie-chest-left":
            return Array.from({ length: index }, (_, at) => [
                `${row}-${index - 1 - at}`,
                hurry,
            ]);
        default: {
            const toChest = readToChest(`${row}-${index}`);
            return toChest && [...toChest, ...getUpInAHurry];
        }
    }
}

/** From `frame` off at a run `way`, or null while it must finish a move
 *  first. */
export function readDeparture(
    frame: string,
    way: DogWay,
): readonly Beat[] | null {
    const { name, isMirrored } = readDrawn(frame);
    const cut = name.lastIndexOf("-");
    const row = name.slice(0, cut);
    const exit = readExit(row, Number(name.slice(cut + 1)));
    if (!exit) return null;
    if (row.endsWith("left")) {
        const side = isMirrored ? DogWay.Right : DogWay.Left;
        const turn =
            way === side
                ? []
                : way === DogWay.Up
                  ? facing(turnAwayFromSide, side)
                  : [...facing(turnFromSide, side), ...turnTo(way)];
        //  Up off the ground it turns at a hurry too, so it is off soon
        //  whichever way it lay.
        const isUp = isLying(name);
        return [
            ...facing(exit, side),
            ...(isUp ? turn.map(([turned]): Beat => [turned, hurry]) : turn),
        ];
    }
    const isStanding = /^(down|wag-down|jump-down|shake-down)$/.test(row);
    return [...exit, ...(isStanding ? [] : rise), ...turnTo(way)];
}
