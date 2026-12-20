/** One drawn frame of a monster's sheet and the seconds it shows. */
export interface RowFrame<Frame extends string = string> {
    frame: Frame;
    seconds: number;
}

/** A row of drawn frames, played in order. A frame that shows twice is
 *  drawn once in the sheet and named twice here. */
export type FrameRow<Frame extends string = string> =
    readonly RowFrame<Frame>[];

/** A row of `name`'s frames, each given as its number and its seconds. */
const drawRow = <Name extends string, Index extends number>(
    name: Name,
    ...frames: readonly (readonly [Index, number])[]
): FrameRow<`${Name}-${Index}`> =>
    frames.map(([index, seconds]) => ({
        frame: `${name}-${index}` as const,
        seconds,
    }));

/** Seconds `row` lasts. */
export const measureRow = (row: FrameRow) =>
    row.reduce((sum, { seconds }) => sum + seconds, 0);

/** The frame `row` shows `seconds` in. It holds its last one, or starts
 *  over where it loops. */
export function readRowFrame<Frame extends string>(
    row: FrameRow<Frame>,
    seconds: number,
    isLoop = false,
): Frame {
    let left = isLoop ? seconds % measureRow(row) : seconds;
    for (const each of row) {
        if (left < each.seconds) return each.frame;
        left -= each.seconds;
    }
    return row[row.length - 1].frame;
}

/** The ways a monster is drawn facing. */
export enum DrawnWay {
    Down = "down",
    Left = "left",
    Up = "up",
    Right = "right",
}

/** The drawn way nearest a facing on the ground: down faces the camera,
 *  south. */
export function readDrawnWay(facingX: number, facingZ: number): DrawnWay {
    if (Math.abs(facingZ) >= Math.abs(facingX))
        return facingZ > 0 ? DrawnWay.Down : DrawnWay.Up;
    return facingX > 0 ? DrawnWay.Right : DrawnWay.Left;
}

const turnSeconds = 0.06;
/** The frames the long rail's swing goes round by, from each way it may
 *  start: drawn once, facing down, and shared. */
const turns = {
    [DrawnWay.Down]: [1, 2, 3, 4, 5, 6],
    [DrawnWay.Left]: [1, 2, 3, 4, 5, 6],
    [DrawnWay.Up]: [4, 3, 2, 1, 6, 5],
    [DrawnWay.Right]: [4, 3, 2, 1, 6, 5],
} as const;
/** Seconds the rail takes once round. */
export const railTurnSeconds = turns[DrawnWay.Down].length * turnSeconds;

const drawRailWay = <Way extends DrawnWay>(way: Way) => ({
    idle: drawRow(
        `idle-${way}`,
        [0, 1.3],
        [1, 0.45],
        [2, 1.1],
        [3, 0.26],
        [4, 0.11],
        [5, 0.11],
    ),
    tell: drawRow(`tell-${way}`, [0, 0.22], [1, 0.18], [2, 0.6]),
    /** The rail let go, once round, and carried on by its weight. */
    swing: [
        ...drawRow(`swipe-${way}`, [0, turnSeconds]),
        ...drawRow(
            "swipe-down",
            ...turns[way].map((index) => [index, turnSeconds] as const),
            [turns[way][0], 0.26],
        ),
    ],
    recover: drawRow(
        `recover-${way}`,
        [0, 0.26],
        [1, 0.26],
        [0, 0.26],
        [2, 0.7],
    ),
    hurt: drawRow(`hurt-${way}`, [0, 0.11], [1, 0.07], [2, 0.42]),
});

/** The long rail's rows, each drawn four ways. */
export const railRows = {
    [DrawnWay.Down]: drawRailWay(DrawnWay.Down),
    [DrawnWay.Left]: drawRailWay(DrawnWay.Left),
    [DrawnWay.Up]: drawRailWay(DrawnWay.Up),
    [DrawnWay.Right]: drawRailWay(DrawnWay.Right),
};
/** Its fall, drawn one way. */
export const railFall = [
    ...drawRow("hurt-down", [0, 0.14]),
    ...drawRow("fall", [0, 0.65], [1, 0.42], [2, 0.52], [3, 0.09], [4, 1.4]),
];

const beat = 0.12;
/** The boss's rows, drawn one way. */
export const bossRows = {
    stand: [
        ...drawRow("tug", [8, 1.5]),
        ...drawRow("stand", [0, 0.11], [1, 0.11], [0, 0.11], [1, 0.9]),
    ],
    /** Two heaves at its post, and the hop. */
    heave: drawRow(
        "tell",
        [0, 0.24],
        [1, 0.24],
        [0, 0.16],
        [2, 0.2],
        [3, 0.12],
        [4, 0.1],
    ),
    /** Hung in the air as its crow flies past, for as long as the wind-up
     *  leaves. */
    hang: drawRow(
        "tell",
        [5, 0.13],
        [6, 0.13],
        [7, 0.13],
        [8, 0.13],
        [9, 0.13],
        [10, 0.13],
    ),
    /** The drop, whose end is the hit. */
    drop: drawRow("slam", [0, 0.06]),
    /** Flat in its crater, then tugging its post out. */
    stuck: [
        ...drawRow("slam", [1, 0.09], [2, 0.09], [3, 0.12]),
        ...drawRow(
            "tug",
            [0, 0.15],
            [1, 0.15],
            [2, 0.15],
            [3, 0.22],
            [4, 0.22],
            [5, 0.22],
            [6, 0.22],
            [7, 0.1],
        ),
    ],
    /** Out of the ground again. */
    out: drawRow("tug", [8, 0.6]),
    hurt: drawRow("hurt", [0, 0.14], [1, 0.26]),
};
/** Its fall, at whose end its crow keeps the hat. */
export const bossFall = drawRow(
    "fall",
    [0, 0.3],
    ...([1, 2, 3, 4, 1, 5, 6, 7, 8, 5, 9, 10, 11, 12, 9, 7, 8] as const).map(
        (index) => [index, beat] as const,
    ),
    ...([13, 14, 15, 16] as const).map((index) => [index, beat] as const),
    [17, 0.16],
    [18, 0.16],
    [19, 0.42],
    ...([20, 21, 22, 23] as const).map((index) => [index, beat] as const),
    [24, 0.16],
    [25, 0.6],
    [26, 0.16],
    [25, 0.16],
    [26, 0.16],
    [25, 1.5],
);

//  The crow's theft of the boss's hat, in the stretches the boss's rules
//  read: the hat is off from the lift to the catch.
const land = drawRow("idle", [0, 0.11], [1, 0.11], [2, 0.16]);
const carry = drawRow(
    "idle",
    [3, 0.1],
    [4, 0.1],
    [5, 0.1],
    ...([6, 7, 8, 9, 10, 11, 12, 13, 10, 14, 15, 16, 17, 14, 15] as const).map(
        (index) => [index, beat] as const,
    ),
);
const letGo = drawRow("idle", [18, 0.09], [19, 0.16]);
const sulk = drawRow("idle", [20, 0.16], [21, 0.9]);
const straighten = drawRow("idle", [22, 0.14], [23, 0.26]);

/** The hat's two rows: stolen and given back, and snatched back as a
 *  player comes near. */
export const hatRows = {
    theft: [...land, ...carry, ...letGo, ...sulk, ...straighten],
    snatch: [...letGo, ...straighten],
};
/** Seconds into the theft its hat leaves its head and is back on it, and
 *  into the snatch it starts to push the hat straight. */
export const hatSeconds = {
    off: measureRow(land),
    on: measureRow([...land, ...carry, ...letGo]),
    straighten: measureRow(letGo),
};
