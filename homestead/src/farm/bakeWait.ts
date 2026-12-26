import { bakery } from "./workshops";

/** Seconds of Hazel's trips between her stations, her acts on the way
 *  counted, as the farm stands. */
export interface HazelTrips {
    /** From a bake's put-in, with wheat in her bag: by the mill to load it,
     *  the plot nearest it, and back to the oven. */
    loadedSeconds: number;
    /** From the oven to the mill with a plot's wheat, which stands ripe. */
    cutSeconds: number;
    /** The same with a plot she has yet to sow. */
    growSeconds: number;
    /** From loading the mill back to the oven, her hand-over at each. */
    fromMillSeconds: number;
    /** From a bake's take-out to its loaves in the crate. */
    landingSeconds: number;
    /** From the crate to the next bake's put-in, by the mill's flour. */
    fetchSeconds: number;
    /** What cutting a ripe plot adds to her way to the mill. */
    cutFirstSeconds: number;
    /** From her post to the oven. */
    fromPostSeconds: number;
    /** What taking a bake out and stacking it adds to a round. */
    detourSeconds: number;
}

/** What `readBakeWaitSeconds` takes: her trips, and what she has to do
 *  while the bake is in. */
export interface BakeWaitOptions {
    trips: Readonly<HazelTrips>;
    /** Whether she holds a grind of wheat as the bake goes in. */
    isWheatInHand: boolean;
    /** Whether her plots were sown before the bake went in. */
    isSown: boolean;
    /** Seconds of the longest order she may start as the bake comes ready,
     *  or 0 where she takes her orders in turn. */
    lateOrderSeconds: number;
}

/** Seconds from a bake's put-in to its loaves in the crate. In its wait
 *  she loads the mill, from her plots first with no wheat in hand, and she
 *  comes back to it as that trip ends or as the bake does. */
export function readBakeWaitSeconds({
    trips,
    isWheatInHand,
    isSown,
    lateOrderSeconds,
}: BakeWaitOptions) {
    const plotSeconds = isSown ? trips.cutSeconds : trips.growSeconds;
    return (
        Math.max(
            bakery.seconds + Math.max(trips.fromPostSeconds, lateOrderSeconds),
            isWheatInHand
                ? trips.loadedSeconds
                : plotSeconds + trips.fromMillSeconds,
        ) + trips.landingSeconds
    );
}

/** The seconds two reads of one wait may part by, its sums rounded. */
const roundingSeconds = 0.01;

/** Seconds from a bake's put-in to the next one's, where the first lands
 *  `landsInSeconds` after it went in: she fetches the next one's flour once
 *  it has. A first bake that kept her longer than her way by the mill found
 *  her with no wheat in hand, so she has none in the next one's wait
 *  either, and cuts a plot first. */
export function readNextPutInSeconds(
    landsInSeconds: number,
    trips: Readonly<HazelTrips>,
) {
    const loadedWaitSeconds = readBakeWaitSeconds({
        trips,
        isWheatInHand: true,
        isSown: true,
        lateOrderSeconds: 0,
    });
    const isCutFirst = landsInSeconds > loadedWaitSeconds + roundingSeconds;
    return (
        landsInSeconds +
        trips.fetchSeconds +
        (isCutFirst ? trips.cutFirstSeconds : 0)
    );
}
