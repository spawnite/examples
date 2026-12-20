import { MathUtils } from "three";
import { Band, bandStarts, type DeepBand } from "../gathering/bands";
import {
    cycleSeconds,
    dawnSeconds,
    daySeconds,
    nightSeconds,
    readCycleSecond,
    twilightSeconds,
} from "../night/clock";
import { arenaPastRim } from "../night/table";

const duskStart = dawnSeconds + daySeconds;
const nightStart = cycleSeconds - nightSeconds;
const noonLookEnd = duskStart - 235;

/** The Deep's night share at each of its day look keys. */
export const deepAirNightKeys = [
    [dawnSeconds + 95, 0.25],
    [dawnSeconds + 282, 0],
    [noonLookEnd, 0],
    [duskStart - 60, 0.65],
    [nightStart, 0.65],
    [nightStart + twilightSeconds, 1],
    [cycleSeconds - 120, 1],
] as const;

// The old look starts warming before 12:00. The cut holds its full day
// reach through noon, then follows the same dusk and night keys.
const closureNightKeys = deepAirNightKeys.map(
    ([second, share]) =>
        [second === noonLookEnd ? readCycleSecond(12) : second, share] as const,
);

/** The share of the settled night look at a second of the cycle. */
export function readDeepFogNightShare(second: number): number {
    const [firstSecond, firstShare] = closureNightKeys[0];
    const cycleSecond = MathUtils.euclideanModulo(second, cycleSeconds);
    const at =
        cycleSecond < firstSecond ? cycleSecond + cycleSeconds : cycleSecond;
    let from: number = firstSecond;
    let fromShare: number = firstShare;
    for (let index = 1; index < closureNightKeys.length; index++) {
        const [to, toShare] = closureNightKeys[index];
        if (at <= to)
            return MathUtils.lerp(
                fromShare,
                toShare,
                MathUtils.smoothstep(at, from, to),
            );
        from = to;
        fromShare = toShare;
    }
    return MathUtils.lerp(
        fromShare,
        firstShare,
        MathUtils.smoothstep(at, from, firstSecond + cycleSeconds),
    );
}

export const deepDayViewDepth = 95;
const nightViewDepth = 80;

/** The settled reach of the Deep's smoke at the cycle's second. */
export function readDeepViewDepth(second: number): number {
    return MathUtils.lerp(
        deepDayViewDepth,
        nightViewDepth,
        readDeepFogNightShare(second),
    );
}

export const woodsBackdropWidth = 12;
export const deepReachWidth = 16;
const bandBlendHalfWidth = 8;
const fourthCrossing = { fromBand: Band.Third, toBand: Band.Fourth } as const;
const bandCrossings = [
    { fromBand: Band.First, toBand: Band.Second },
    { fromBand: Band.Second, toBand: Band.Third },
    fourthCrossing,
] as const;

/** Steps a band's grade turns in, so a camera walking across the line
 *  rewrites the look a few dozen times rather than every frame. */
export const bandAirSteps = 32;

/** How far the Deep's fog has closed its reach for a camera
 *  `depthPastLine` metres past the line: none at the line, whole
 *  `deepReachWidth` in. */
const readReachShare = (depthPastLine: number) =>
    MathUtils.smoothstep(depthPastLine, 0, deepReachWidth);

/** How far the smoke has turned to `band`'s colour for a camera
 *  `depthPastLine` metres past the line, over the metres centred on the
 *  band's line. */
const readBandShare = (
    band: Band.Second | Band.Third | Band.Fourth,
    depthPastLine: number,
) =>
    MathUtils.smoothstep(
        depthPastLine,
        bandStarts[band] - bandBlendHalfWidth,
        bandStarts[band] + bandBlendHalfWidth,
    );

/** How much of `band`'s air lies over the scene's look for a camera
 *  `depthPastLine` metres past the line, in `bandAirSteps`: band 1's as
 *  its fog's reach closes, and a deeper band's as its fog colour turns, so
 *  the grade turns where the fog does. */
export function readBandAirStep(band: DeepBand, depthPastLine: number): number {
    const share =
        band === Band.First
            ? readReachShare(depthPastLine)
            : readBandShare(band, depthPastLine);
    return Math.round(share * bandAirSteps);
}

/** The Deep's crossing weights at the camera's distance past the Woods. */
export function readDeepFogCrossing(depthPastLine: number) {
    const bands =
        bandCrossings.find(
            ({ toBand }) =>
                depthPastLine < bandStarts[toBand] + bandBlendHalfWidth,
        ) ?? fourthCrossing;
    return {
        ...bands,
        backdropShare: MathUtils.smoothstep(
            depthPastLine,
            -woodsBackdropWidth,
            0,
        ),
        reachShare: readReachShare(depthPastLine),
        bandShare: readBandShare(bands.toBand, depthPastLine),
    };
}

/** Seconds a home's hold on the fog takes to come or go as its siege
 *  starts or ends. */
export const homeFadeSeconds = 1;

/** A running home's light as the Deep's fog reads it, and how far its
 *  hold has come in. */
export interface HomeFog {
    x: number;
    z: number;
    radius: number;
    presence: number;
}

/** Steps a home's presence toward its siege's state, taking it whole on a
 *  view's first frame. */
export function stepHomePresence(
    presence: number | undefined,
    isRunning: boolean,
    deltaSeconds: number,
): number {
    const target = isRunning ? 1 : 0;
    if (presence === undefined) return target;
    const step = deltaSeconds / homeFadeSeconds;
    return presence + MathUtils.clamp(target - presence, -step, step);
}

/** Metres the homes hold the Deep's fog back at `eye`, `depthPastLine`
 *  metres past the Woods line: past each arena's wall, the backdrop and the
 *  reach ramps start again, scaled by the home's presence. */
export function readHomeHold(
    depthPastLine: number,
    homes: Iterable<HomeFog>,
    eye: { x: number; z: number },
): number {
    let hold = 0;
    for (const { x, z, radius, presence } of homes) {
        const pastWall =
            Math.hypot(eye.x - x, eye.z - z) -
            radius -
            arenaPastRim -
            woodsBackdropWidth;
        hold = Math.max(hold, presence * Math.max(0, depthPastLine - pastWall));
    }
    return hold;
}
