import type { TuningKey } from "../tuning/defaults";
import { DrillKind } from "./drillKind";

//  The drills' authored shots: a fixed set of reps each drill steps
//  through, as Rocket League's training packs do, with no random variation
//  (shots are reproducible and testable). Mirror moves a shot that leaves
//  the centre line to the other side. Free play has no feed, and the
//  Serve's shots are one serve from the match's one spot, a few times.

/** What one shot changes in its drill's feed, as tuning keys. */
export interface DrillShot {
    /** The shot's own id within its drill, kebab-case, which no shot added
     *  before it moves. */
    key: string;
    /** The shot's name on the options card. */
    name: string;
    /** The Dig's side target, and the Smash's set and the Hang's ball
     *  off the centre line. */
    sideKey?: TuningKey;
    /** The Smash's set and the Hang's ball from the net. */
    fromNetKey?: TuningKey;
    /** The Hang's ball height. */
    heightKey?: TuningKey;
    /** Where the wall read meets the side wall past the net. */
    bankKey?: TuningKey;
    /** Whether the ball hangs still until a car touches it, as the
     *  hanging ball's do, in a pack whose other shots are fed. */
    isStill?: boolean;
}

const standard: DrillShot = { key: "standard", name: "Standard" };
const only: readonly DrillShot[] = [standard];

/** A serve a pack repeats: one shot each, so the pack counts them. */
const serve = (key: string): DrillShot => ({ key, name: "Serve" });

export const drillShots: Readonly<Record<DrillKind, readonly DrillShot[]>> = {
    [DrillKind.FreePlay]: only,
    [DrillKind.Serve]: [
        serve("standard"),
        serve("second"),
        serve("third"),
        serve("fourth"),
    ],
    [DrillKind.Dig]: [
        { key: "centre", name: "Centre" },
        { key: "wide", name: "Wide", sideKey: "drillDigWideZ" },
    ],
    //  The first ball hangs still where a jump and a flip meet it, before
    //  the sets that rise and fall.
    [DrillKind.Smash]: [
        {
            key: "still",
            name: "Still",
            heightKey: "drillHangHeight",
            fromNetKey: "drillHangFromNet",
            isStill: true,
        },
        { key: "centre", name: "Centre" },
        { key: "deep", name: "Deep", fromNetKey: "drillSmashDeepFromNet" },
        { key: "wide", name: "Wide", sideKey: "drillSmashWideZ" },
    ],
    //  Easy to hard, each where one move reaches it: the lift over the
    //  net, a long carry from the back, then a turn in, made only in a
    //  narrow band of take-off and flip timings. The jump and flip alone
    //  opens the Smash pack.
    [DrillKind.Hang]: [
        {
            key: "high",
            name: "High",
            heightKey: "drillHangHighHeight",
            fromNetKey: "drillHangHighFromNet",
        },
        {
            key: "deep",
            name: "Deep",
            heightKey: "drillHangDeepHeight",
            fromNetKey: "drillHangDeepFromNet",
        },
        {
            key: "wide",
            name: "Wide",
            heightKey: "drillHangWideHeight",
            fromNetKey: "drillHangWideFromNet",
            sideKey: "drillHangWideZ",
        },
    ],
    [DrillKind.WallRead]: [
        {
            key: "short-bank",
            name: "Short bank",
            bankKey: "drillWallReadBankFromNet",
        },
        {
            key: "deep-bank",
            name: "Deep bank",
            bankKey: "drillWallReadDeepBankFromNet",
        },
    ],
};

/** Whether `drill`'s shot at `shotIndex` hangs its ball still until a
 *  touch: every hanging ball's, and a fed pack's still shot. */
export function isStillShot(drill: DrillKind, shotIndex: number) {
    return (
        drill === DrillKind.Hang ||
        readDrillShot(drill, shotIndex).isStill === true
    );
}

/** How many shots `drill` steps through. */
export function readShotCount(drill: DrillKind) {
    return drillShots[drill].length;
}

/** `drill`'s shot at `shotIndex`, the first where the index is out of
 *  range, as a stored index read on a drill with fewer shots is. */
export function readDrillShot(drill: DrillKind, shotIndex: number) {
    const shots = drillShots[drill];
    return shots[shotIndex] ?? shots[0] ?? standard;
}

/** One shot of a drill's pack: an authored shot, or its mirror where the
 *  mirror moves it. */
export interface PackShot {
    /** The drill, the shot's key and its side, such as
     *  "smash:deep:normal": a shot added to the pack keeps every other
     *  entry's id. */
    id: string;
    name: string;
    shotIndex: number;
    isMirrored: boolean;
}

/** Whether Mirror moves `shot` off its own line. */
function isMovedByMirror(shot: DrillShot) {
    return shot.sideKey !== undefined || shot.bankKey !== undefined;
}

const packs = new Map<DrillKind, readonly PackShot[]>();

/** `drill`'s pack in play order, from the easiest: each shot, then its
 *  mirror as a shot of its own where the mirror moves it, as a Rocket
 *  League pack lists each shot it plays. */
export function readPackShots(drill: DrillKind): readonly PackShot[] {
    const known = packs.get(drill);
    if (known) return known;
    const pack = drillShots[drill].flatMap((shot, shotIndex) => {
        const entry = (isMirrored: boolean): PackShot => ({
            id: `${drill}:${shot.key}:${isMirrored ? "mirror" : "normal"}`,
            name: shot.name,
            shotIndex,
            isMirrored,
        });
        return isMovedByMirror(shot)
            ? [entry(false), entry(true)]
            : [entry(false)];
    });
    packs.set(drill, pack);
    return pack;
}

/** Where a drill's shot stands in its pack: a mirror that moves nothing is
 *  its shot's place, and a shot the pack lacks is the first. */
export function readPackIndex(
    drill: DrillKind,
    { shotIndex, isMirrored }: Pick<PackShot, "shotIndex" | "isMirrored">,
) {
    const pack = readPackShots(drill);
    const exact = pack.findIndex(
        (entry) =>
            entry.shotIndex === shotIndex && entry.isMirrored === isMirrored,
    );
    if (exact !== -1) return exact;
    return Math.max(
        0,
        pack.findIndex((entry) => entry.shotIndex === shotIndex),
    );
}

/** The pack's shot `step` places after the one at `index`, wrapping at
 *  both ends. */
export function readSteppedPackShot(
    drill: DrillKind,
    index: number,
    step: 1 | -1,
): PackShot {
    const pack = readPackShots(drill);
    const count = pack.length;
    const entry = pack[(((index + step) % count) + count) % count];
    if (!entry) throw new Error(`The ${drill} drill has an empty pack.`);
    return entry;
}
