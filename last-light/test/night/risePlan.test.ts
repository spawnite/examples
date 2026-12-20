// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readRiseStep } from "./risePlan";

//  The first session's way to level 3 on its ember stake: the
//  driver's choice in test/night/firstSession.page.ts, which the page run
//  on the GPU job plays.

describe("the first session's rise to level 3", () => {
    it.each([
        ["a short bag", 19],
        ["a full bag", 25],
    ])(
        "waits for the ended night to settle before it reads %s",
        (_name, embers) => {
            expect(
                readRiseStep({
                    embers,
                    needed: 25,
                    replayWait: 0,
                    riseWait: 0,
                    isSettling: true,
                }),
            ).toEqual({ step: "settle" });
        },
    );

    it("holds the day's replay for its pot where the bag is short", () => {
        expect(
            readRiseStep({
                embers: 13,
                needed: 25,
                replayWait: 0,
                riseWait: 900,
                isSettling: false,
            }),
        ).toEqual({ step: "replay" });
    });

    it("stops, naming the embers, where the bag is short and the replay is used", () => {
        expect(
            readRiseStep({
                embers: 19,
                needed: 25,
                replayWait: 1680,
                riseWait: 0,
                isSettling: false,
            }),
        ).toEqual({ step: "short", held: 19, needed: 25 });
    });

    it("waits for the rise's allowance where the bag holds the stake", () => {
        expect(
            readRiseStep({
                embers: 25,
                needed: 25,
                replayWait: 0,
                riseWait: 1680,
                isSettling: false,
            }),
        ).toEqual({ step: "wait", seconds: 1680 });
    });

    it("rings the rise once the bag holds the stake and its allowance is free", () => {
        expect(
            readRiseStep({
                embers: 31,
                needed: 25,
                replayWait: 1680,
                riseWait: 0,
                isSettling: false,
            }),
        ).toEqual({ step: "ring" });
    });
});
