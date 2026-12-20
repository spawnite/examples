// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    BoostCandidate,
    pickSeconds,
    useBoostCandidate,
} from "../../src/sound/thrusters";

//  The page's pick of the boost: the candidate heard follows a pick
//  after the engines' deadline, so its files have usually decoded by its
//  first start or tail.

const { Burner, Ignition, Rush } = BoostCandidate;

describe("useBoostCandidate", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => {
        useBoostCandidate.getState().pick(Ignition);
        vi.runAllTimers();
        vi.useRealTimers();
    });

    it("starts on the ignition over the jet's roar", () => {
        expect(useBoostCandidate.getState()).toMatchObject({
            candidate: Ignition,
            heard: Ignition,
        });
    });

    it.each([
        {
            case: "a pick, heard once its files have had their time",
            picks: [{ at: 0, pick: Burner }],
            heard: [
                { at: pickSeconds * 1000 - 1, is: Ignition },
                { at: pickSeconds * 1000, is: Burner },
            ],
        },
        {
            case: "a pick again before the first is heard",
            picks: [
                { at: 0, pick: Burner },
                { at: 1000, pick: Rush },
                { at: 1500, pick: Burner },
            ],
            heard: [
                { at: pickSeconds * 1000, is: Ignition },
                { at: 1500 + pickSeconds * 1000 - 1, is: Ignition },
                { at: 1500 + pickSeconds * 1000, is: Burner },
            ],
        },
        {
            case: "a pick back to the candidate heard",
            picks: [
                { at: 0, pick: Rush },
                { at: 500, pick: Ignition },
            ],
            heard: [
                { at: 500, is: Ignition },
                { at: 10_000, is: Ignition },
            ],
        },
    ])("plays $case", ({ picks, heard }) => {
        const events = [
            ...picks.map(({ at, pick }) => ({ at, pick, is: undefined })),
            ...heard.map(({ at, is }) => ({ at, pick: undefined, is })),
        ].sort((a, b) => a.at - b.at || (a.pick ? -1 : 1));
        let now = 0;
        for (const { at, pick, is } of events) {
            vi.advanceTimersByTime(at - now);
            now = at;
            if (pick) useBoostCandidate.getState().pick(pick);
            else expect(useBoostCandidate.getState().heard).toBe(is);
        }
    });

    it("shows a pick at once, before it is heard", () => {
        useBoostCandidate.getState().pick(Rush);
        expect(useBoostCandidate.getState()).toMatchObject({
            candidate: Rush,
            heard: Ignition,
        });
    });
});
