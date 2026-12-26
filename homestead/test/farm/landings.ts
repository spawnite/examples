//  A crate's landings as two runs of one start show them, and which run had
//  each first. jobTimeline.tsx records the runs.

/** A change of a crate: the units it holds past those at the start from
 *  `seconds` on, and the last second it was read without them. */
export interface Landing {
    units: number;
    afterSeconds: number;
    seconds: number;
}

/** Under any tick, so sums of seconds that differ in their last bits read
 *  as the same one. */
const sameSeconds = 1e-6;

/** Collects a crate's landings from its count at each second read, from
 *  `startSeconds` on. What the first read finds is held as from then. */
export function createLandingReader(startSeconds: number) {
    const landings: Landing[] = [];
    let units = 0;
    let afterSeconds = startSeconds;
    return {
        landings,
        read(seconds: number, now: number) {
            if (now !== units)
                landings.push({ units: now, afterSeconds, seconds });
            units = now;
            afterSeconds = seconds;
        },
    };
}

/** Whether a second lies inside a span that ends at `until`. */
export const isWithin = (seconds: number, until: number) =>
    seconds <= until + sameSeconds;

/** What `listSettleSeconds` takes: the first second the time away can be
 *  settled at, the span's end, the seconds between two settles, and live
 *  play's landings. */
export interface SettleSecondsOptions {
    from: number;
    until: number;
    every: number;
    live: readonly Landing[];
}

/** The seconds to settle a time away at: every `every` seconds, the span's
 *  end, and the last second live play's crate stood without each landing,
 *  where a time away that holds it is sooner. */
export function listSettleSeconds({
    from,
    until,
    every,
    live,
}: SettleSecondsOptions) {
    const seconds = [until, ...live.map(({ afterSeconds }) => afterSeconds)];
    for (let index = 1; index * every < until; index++)
        seconds.push(index * every);
    return seconds
        .filter((each) => isWithin(from, each) && isWithin(each, until))
        .sort((left, right) => left - right)
        .filter(
            (each, index, all) =>
                index === 0 || !isWithin(each, all[index - 1] ?? 0),
        );
}

/** Whether a run had a landing before live play did. */
export enum LandingOrder {
    /** It held the units at a second live play did not yet. */
    Sooner = "sooner",
    /** It did not hold them at the last second live play lacked them. */
    NotSooner = "not-sooner",
    /** It was not read closely enough round live play's landing to say. */
    Unsure = "unsure",
}

/** The landings that first brought two runs' crates to `units`, null where
 *  one never held as many in the span. */
export interface PairedLanding {
    units: number;
    live: Landing | null;
    other: Landing | null;
    order: LandingOrder;
}

function orderLandings(live: Landing | null, other: Landing | null) {
    if (!other) return LandingOrder.NotSooner;
    if (!live || isWithin(other.seconds, live.afterSeconds))
        return LandingOrder.Sooner;
    return isWithin(live.afterSeconds, other.afterSeconds)
        ? LandingOrder.NotSooner
        : LandingOrder.Unsure;
}

/** Pairs each count either crate rose to with the landing that first
 *  brought each to as many, since one run can land a small batch with a
 *  later full one. Live play is read at every tick, and both runs to the
 *  same end. */
export function pairLandings(
    live: readonly Landing[],
    other: readonly Landing[],
): PairedLanding[] {
    const findFirst = (landings: readonly Landing[], units: number) =>
        landings.find((landing) => landing.units >= units) ?? null;
    const counts = new Set([...live, ...other].map(({ units }) => units));
    return [...counts]
        .filter((units) => units > 0)
        .sort((left, right) => left - right)
        .map((units) => {
            const first = findFirst(live, units);
            const second = findFirst(other, units);
            return {
                units,
                live: first,
                other: second,
                order: orderLandings(first, second),
            };
        });
}
