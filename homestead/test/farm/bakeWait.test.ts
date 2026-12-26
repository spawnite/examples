// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    readBakeWaitSeconds,
    readNextPutInSeconds,
    type HazelTrips,
} from "../../src/farm/bakeWait";

/** Hazel's trips on the farm with the home plot alone, measured. */
const homeTrips: HazelTrips = {
    loadedSeconds: 39.4,
    cutSeconds: 25.6,
    growSeconds: 34.4,
    fromMillSeconds: 19.7,
    landingSeconds: 2.4,
    fetchSeconds: 37.2,
    cutFirstSeconds: 8.5,
    fromPostSeconds: 4.9,
    detourSeconds: 14.3,
};

//  Live play's seconds from the put-in to the crate, from 13:30.
describe("a bake's wait", () => {
    it.for([
        {
            name: "with wheat in hand",
            options: { isWheatInHand: true, isSown: true },
            liveSeconds: 41.5,
        },
        {
            name: "with no wheat and her plots unsown",
            options: { isWheatInHand: false, isSown: false },
            liveSeconds: 53.3,
        },
        {
            name: "with no wheat and her plots sown",
            options: { isWheatInHand: false, isSown: true },
            liveSeconds: 46.4,
        },
    ])(
        "ends within 5 s of live play's and no sooner $name",
        ({ options, liveSeconds }) => {
            const waitSeconds = readBakeWaitSeconds({
                trips: homeTrips,
                lateOrderSeconds: 0,
                ...options,
            });

            expect(waitSeconds).toBeGreaterThanOrEqual(liveSeconds);
            expect(waitSeconds).toBeLessThanOrEqual(liveSeconds + 5);
        },
    );

    it("holds the bake and her walk from her post where her trips are shorter", () => {
        const trips = { ...homeTrips, loadedSeconds: 20 };

        expect(
            readBakeWaitSeconds({
                trips,
                isWheatInHand: true,
                isSown: true,
                lateOrderSeconds: 0,
            }),
        ).toBeCloseTo(30 + 4.9 + 2.4);
    });

    it("holds an order she starts as the bake comes ready", () => {
        expect(
            readBakeWaitSeconds({
                trips: homeTrips,
                isWheatInHand: false,
                isSown: false,
                lateOrderSeconds: 35.1,
            }),
        ).toBeCloseTo(30 + 35.1 + 2.4);
    });
});

describe("the put-in after a bake's", () => {
    it.for([
        {
            name: "a bake she loaded the mill beside",
            landsInSeconds: 41.8,
            nextSeconds: 79,
        },
        {
            name: "a bake that found her with no wheat",
            landsInSeconds: 56.5,
            nextSeconds: 102.2,
        },
    ])(
        "comes after her fetch from $name",
        ({ landsInSeconds, nextSeconds }) => {
            expect(readNextPutInSeconds(landsInSeconds, homeTrips)).toBeCloseTo(
                nextSeconds,
            );
        },
    );
});
