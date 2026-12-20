import {
    readNightRowFor,
    shadeScale,
    stream,
    waveLimit,
    type NightKnobs,
    type NightPlan,
} from "./table";

//  A home night's wave as a stream: its opening at once, then one more each
//  cadence while a place is free, the side it comes from moving round the
//  column after each run, its flame threats late in it, and one place kept for
//  a flame threat still to come. Pure numbers over the siege's record, so a
//  test reads a wave's order without a world. `src/night/siege.ts` births what
//  these answer.

/** A wave's pace for the defenders its plan counts: the knobs' opening at
 *  every size, and their solo cadence, slowed by its night's row and
 *  quickened by S(n) for a party, so a party meets its larger wave in about
 *  a solo wave's time. */
export interface StreamPace {
    opening: number;
    cadenceSeconds: number;
    /** The fewest seconds from a flame-biter to the wave's next flame
     *  threat. */
    threatGapSeconds: number;
    /** The share of hunters that precede the first flame threat. */
    threatFrom?: number;
}

/** Which night a pace is read for beside its level: whether it is the
 *  group's first night, and the wave, from 1, whose opening it reads. */
export interface PaceNight {
    isFirstNight?: boolean;
    wave?: number;
}

/** The pace of wave `wave` of the night to `level` planned for
 *  `defenders` on the knobs' stream, the first night's eased row where
 *  `isFirstNight`. */
export function readStreamPace(
    defenders: number,
    knobs: Pick<NightKnobs, "stream">,
    level: number,
    { isFirstNight = false, wave = 1 }: PaceNight = {},
): StreamPace {
    const scale = shadeScale(Math.min(Math.max(Math.round(defenders), 1), 8));
    const row = readNightRowFor(level, isFirstNight);
    return {
        opening: row.openings?.[wave - 1] ?? knobs.stream.opening,
        cadenceSeconds:
            (knobs.stream.cadenceSeconds *
                (row.releaseScales?.[wave - 1] ?? row.releaseScale ?? 1)) /
            scale,
        threatGapSeconds: knobs.stream.threatGapSeconds / scale,
    };
}

/** Wave `wave` of `plan`'s time limit, from the moment it opens: hidden
 *  for the longer of `waveLimit.leastHiddenSeconds` and its planned stream
 *  plus `waveLimit.pastStreamSeconds`, then shown for
 *  `waveLimit.shownSeconds`. The planned stream is its creatures past the
 *  opening at the wave's pace, and the least gap after each flame-biter:
 *  the time it takes to come out where no cap holds it. */
export function readWaveLimitSeconds(
    plan: Pick<NightPlan, "level" | "defenders" | "waves">,
    wave: number,
    knobs: Pick<NightKnobs, "stream">,
    isFirstNight = false,
) {
    const planned = plan.waves[wave - 1];
    const pace = readStreamPace(plan.defenders, knobs, plan.level, {
        isFirstNight,
        wave,
    });
    const creatures = planned
        ? planned.shades +
          planned.runners +
          planned.flameBiters +
          planned.casters +
          planned.breakers
        : 0;
    const streamSeconds =
        Math.max(creatures - pace.opening, 0) * pace.cadenceSeconds +
        (planned?.flameBiters ?? 0) * pace.threatGapSeconds;
    const hiddenSeconds = Math.ceil(
        Math.max(
            waveLimit.leastHiddenSeconds,
            streamSeconds + waveLimit.pastStreamSeconds,
        ),
    );
    return { hiddenSeconds, seconds: hiddenSeconds + waveLimit.shownSeconds };
}

/** The side, from 0, the release after `out` hunters comes from: a run of
 *  3, then runs of 2 and 3 in turn. Each side is a turn
 *  of `readSideTurn` round from the one before. */
export function readStreamSide(out: number) {
    const [first, ...turns] = stream.sideRuns;
    let left = out - first;
    for (let side = 0; ; side++) {
        if (left < 0) return side;
        left -= turns[side % turns.length];
    }
}

/** Radians a stream's side moves round the column at each change, for a
 *  night on `lanes` sides at once: a quarter turn on one, else half the
 *  way to the next lane, so every new side lies between the old ones. */
export const readSideTurn = (lanes: number) =>
    lanes <= 1 ? Math.PI / 2 : Math.PI / Math.max(lanes, 1);

/** The side the wave's newest hunter out came from, or -1 with none out. */
export function readNewestSide(record: {
    huntersPlanned: number;
    shadesLeft: number;
}) {
    const out = record.huntersPlanned - record.shadesLeft;
    return out > 0 ? readStreamSide(out - 1) : -1;
}

/** The side a wave's next release comes from: a hunter's by its run, and
 *  a flame threat's the one after the newest hunter's, so each side a
 *  wave opens is the one after the last it opened. */
export const readReleaseSide = (
    record: { huntersPlanned: number; shadesLeft: number },
    isThreat: boolean,
) =>
    isThreat
        ? readNewestSide(record) + 1
        : readStreamSide(record.huntersPlanned - record.shadesLeft);

/** Whether a birth on `side` opens a side of its wave, with `opened` the
 *  newest side the wave opened so far, -1 before its first: the wave's
 *  call for its first, a side's call for each later one, and none for a
 *  side already open. A threat may open the next side while hunters still
 *  come down the one before, so a lower side opens nothing. */
export function readSideOpening(opened: number, side: number) {
    if (side <= opened) return undefined;
    return opened < 0 ? SideCall.Wave : SideCall.Side;
}

/** The call a side's opening sounds. */
export enum SideCall {
    Wave = "wave",
    Side = "side",
}

/** A lane's mouth on `bearing`, `out` metres from `post`, where its
 *  creatures come out of the dark. */
export const readLaneMouth = (
    post: { x: number; z: number },
    out: number,
    bearing: number,
) => ({
    x: post.x + Math.cos(bearing) * out,
    z: post.z + Math.sin(bearing) * out,
});

/** The bearing in radians of a night's `lane`th lane from its post. */
export function readLaneBearing(
    { lanes, laneAngle }: { lanes: number; laneAngle: number },
    lane: number,
) {
    return laneAngle + (lane * Math.PI * 2) / Math.max(lanes, 1);
}

/** Radians round from its wave's first side the stream's `side` stands:
 *  turned one way on an odd wave and the other on an even one. */
export const readStreamTurn = (
    record: { lanes: number; wave: number },
    side: number,
) => side * readSideTurn(record.lanes) * (record.wave % 2 === 0 ? -1 : 1);

/** What a stream reads of its wave: the hunters and flame threats it
 *  planned and those still to come. */
export interface WaveLeft {
    huntersPlanned: number;
    shadesLeft: number;
    runnersPlanned: number;
    runnersLeft: number;
    bitersLeft: number;
    castersLeft: number;
    breakersLeft: number;
    /** Game seconds the next flame threat may come at, a gap after a
     *  flame-biter; -1 while none holds it. */
    threatAtSeconds: number;
}

/** A wave's flame threat, as the release picks it. */
export type ThreatPick = "breaker" | "caster" | "biter" | "runner";

/** Whether the wave's next flame threat waits the stream's gap after
 *  `threat`: only after a flame-biter, which a player kills at the post,
 *  so two casters keep their pair and a run of runners its pace. */
export const isGapAfter = (threat: ThreatPick) => threat === "biter";

/** The flame threats a wave still holds: its runners, flame-biters,
 *  casters and heavies, each of which goes for the lantern. */
export const countThreatsLeft = (
    wave: Pick<
        WaveLeft,
        "runnersLeft" | "bitersLeft" | "castersLeft" | "breakersLeft"
    >,
) => wave.runnersLeft + wave.bitersLeft + wave.castersLeft + wave.breakersLeft;

/** Whether the wave's next flame threat may come, with `threatsPlanned`
 *  in the wave: the first once `stream.threatFrom` of its hunters are out
 *  and the rest spaced through those still to come, so each meets a fight
 *  already under way, and at once in a wave of no hunters or none still to
 *  come. */
export function isThreatDue(
    wave: WaveLeft,
    threatsPlanned: number,
    threatFrom: number = stream.threatFrom,
) {
    const left = countThreatsLeft(wave);
    if (left <= 0) return false;
    if (wave.shadesLeft <= 0) return true;
    const index = threatsPlanned - left;
    const out = wave.huntersPlanned - wave.shadesLeft;
    const share = threatFrom + ((1 - threatFrom) * index) / threatsPlanned;
    //  A hair under, so a share that is whole in exact arithmetic is.
    return out >= Math.ceil(wave.huntersPlanned * share - 1e-9);
}

/** The places a wave's hunters may fill of `aliveCap`: one is kept while
 *  a flame threat is still to come, so a full crowd never holds it back. */
export const readHunterCap = (wave: WaveLeft, aliveCap: number) =>
    countThreatsLeft(wave) > 0 ? Math.max(aliveCap - 1, 1) : aliveCap;

/** Whether the wave's next flame threat comes at `nowSeconds`, with
 *  `living` bodies standing of `aliveCap`: once its share is due, a place
 *  is free and the gap after a flame-biter has run. A crowd of hunters
 *  nobody thins brings none early. */
export const isThreatReleaseDue = (
    wave: WaveLeft,
    threatsPlanned: number,
    living: number,
    aliveCap: number,
    nowSeconds: number,
    threatFrom?: number,
) =>
    living < aliveCap &&
    nowSeconds >= wave.threatAtSeconds &&
    isThreatDue(wave, threatsPlanned, threatFrom);

/** The next body a stream may bring out. Its opening spends no cadence. */
type StreamRelease = "opening" | "hunter" | ThreatPick;

export interface StreamQueue extends WaveLeft {
    threatsPlanned: number;
    aliveCap: number;
    eliteCap: number;
    releaseAtSeconds: number;
    isCapHeld: boolean;
}

/** The next due body with a place to stand, or undefined. A due release
 *  held by the cap or the gap after a biter waits for its place. The caller
 *  applies the room's birth budget and picks the ground. */
export function readStreamRelease(
    wave: StreamQueue,
    pace: StreamPace,
    nowSeconds: number,
    living: number,
    elites: number,
): StreamRelease | undefined {
    const out = wave.huntersPlanned - wave.shadesLeft;
    const isOpening = out < pace.opening && wave.shadesLeft > 0;
    if (!isOpening && nowSeconds < wave.releaseAtSeconds) return;
    if (
        !isOpening &&
        isThreatReleaseDue(
            wave,
            wave.threatsPlanned,
            living,
            wave.aliveCap,
            nowSeconds,
            pace.threatFrom,
        )
    ) {
        if (elites < wave.eliteCap) {
            if (wave.breakersLeft > 0) return "breaker";
            if (wave.castersLeft > 0) return "caster";
        }
        if (wave.bitersLeft > 0) return "biter";
        if (wave.runnersLeft > 0) return "runner";
    }
    if (wave.shadesLeft > 0 && living < readHunterCap(wave, wave.aliveCap))
        return isOpening ? "opening" : "hunter";
    if (!isOpening && wave.shadesLeft + countThreatsLeft(wave) > 0)
        wave.isCapHeld = true;
    return undefined;
}

/** Records a successful release and stores when each following body
 *  may come. A blocked or spent birth leaves its body queued. */
export function noteStreamRelease(
    wave: StreamQueue,
    pace: StreamPace,
    release: StreamRelease,
) {
    if (release === "breaker") wave.breakersLeft--;
    else if (release === "caster") wave.castersLeft--;
    else if (release === "runner") wave.runnersLeft--;
    else if (release === "biter") wave.bitersLeft--;
    else wave.shadesLeft--;
    if (release !== "opening") {
        wave.releaseAtSeconds = readNextRelease(
            wave.releaseAtSeconds,
            pace.cadenceSeconds,
        );
    }
}

/** The game second of the release after one due at `dueSeconds`. */
export const readNextRelease = (dueSeconds: number, cadenceSeconds: number) =>
    dueSeconds + cadenceSeconds;

/** Moves a release the cap held to `nowSeconds`, the moment a place freed,
 *  so a later wait for the room's births or a clear spot keeps that time. */
export function markPlaceFreed(
    clock: { releaseAtSeconds: number; isCapHeld: boolean },
    nowSeconds: number,
) {
    if (!clock.isCapHeld) return;
    clock.releaseAtSeconds = nowSeconds;
    clock.isCapHeld = false;
}

/** Replicated stream fields `isBiterDueWithin` reads, requiring the spawn retry
 *  clock explicitly so callers never fall back silently to 0. */
export type StreamForecastRecord = Readonly<StreamQueue> & {
    readonly spawnAtSeconds: number;
};

/** Inputs for projecting whether a wave's scheduled releases bring a
 *  flame-biter out within `leadSeconds` of `nowSeconds`. */
export interface BiterForecastOptions {
    pace: StreamPace;
    nowSeconds: number;
    leadSeconds: number;
    living: number;
    elites: number;
}

/** Whether the stream's scheduled releases bring a flame-biter out within
 *  `leadSeconds` of `nowSeconds`, advancing through any intervening opening
 *  or hunter releases at `pace`. Respects `spawnAtSeconds`, `aliveCap`,
 *  `eliteCap` and `threatAtSeconds`, matching `releaseStream`. Cannot predict
 *  when a kill frees a full alive cap or when a blocked spawn clears, and
 *  encountering a held flame-biter still warns if the player has not been
 *  taught yet. */
export function isBiterDueWithin(
    wave: StreamForecastRecord,
    { pace, nowSeconds, leadSeconds, living, elites }: BiterForecastOptions,
): boolean {
    if (wave.bitersLeft <= 0 || wave.releaseAtSeconds < 0) return false;
    //  A hair over, so summed cadences matching the exact boundary in arithmetic
    //  never miss by a float rounding step.
    const horizon = nowSeconds + leadSeconds + 1e-9;
    const sim: StreamQueue = { ...wave };
    let simNow = Math.max(nowSeconds, wave.spawnAtSeconds);
    let simLiving = living;
    let simElites = elites;
    //  Each release can take up to two clock advances (cadence + threat gap)
    //  plus the release pass itself.
    const limit = 3 * (sim.shadesLeft + countThreatsLeft(sim)) + 2;
    for (let step = 0; step < limit; step++) {
        if (simNow > horizon) return false;
        const release = readStreamRelease(
            sim,
            pace,
            simNow,
            simLiving,
            simElites,
        );
        if (release === "biter") return true;
        if (release) {
            markPlaceFreed(sim, simNow);
            noteStreamRelease(sim, pace, release);
            simLiving++;
            if (release === "breaker" || release === "caster") simElites++;
            continue;
        }
        if (simLiving >= sim.aliveCap) return false;
        //  Nothing released at `simNow`: advance to the earliest future clock
        //  that can unblock a release (next cadence or the threat gap once a
        //  threat is otherwise due). Keep `sim.isCapHeld` intact so
        //  `markPlaceFreed` consumes it on the release, matching `releaseStream`.
        let nextTime = Infinity;
        if (sim.releaseAtSeconds > simNow)
            nextTime = Math.min(nextTime, sim.releaseAtSeconds);
        if (
            sim.threatAtSeconds > simNow &&
            isThreatDue(sim, sim.threatsPlanned, pace.threatFrom)
        ) {
            const threatReadyAt = Math.max(
                sim.releaseAtSeconds,
                sim.threatAtSeconds,
            );
            if (threatReadyAt > simNow)
                nextTime = Math.min(nextTime, threatReadyAt);
        }
        if (!Number.isFinite(nextTime) || nextTime > horizon) return false;
        simNow = nextTime;
    }
    return false;
}
