// @vitest-environment node
import type { Entity } from "@spawnite/engine/core";
import { describe, expect, it } from "vitest";
import {
    readShownStage,
    settleStrike,
    type PendingStrike,
    type StrikeHappening,
} from "../../src/farm/strikes";

//  settleStrike compares handles by identity alone, so a stand-in object
//  stands for each swinger.
const farmer = {} as Entity;
const villager = {} as Entity;

/** Seconds the swing plays before a missing strike lands. */
const swingSeconds = 0.46;

/** Runs `happenings` in order from nothing waiting, and gathers every
 *  stage they land and what is left waiting. */
function play(happenings: readonly StrikeHappening[]) {
    let pending: PendingStrike | null = null;
    const landed: number[] = [];
    for (const happening of happenings) {
        const settled = settleStrike(pending, happening);
        pending = settled.pending;
        landed.push(...settled.landed);
    }
    return { landed, pending };
}

const raised = (
    stage: number,
    startedAtSeconds: number,
    by: Entity | null = farmer,
) => ({ kind: "raised", by, stage, startedAtSeconds }) as const;
/** A frame after `elapsedSeconds`, the site at `stage` and look at `shown`. */
const frame = (elapsedSeconds: number, stage = 0, shown = stage) =>
    ({ kind: "frame", elapsedSeconds, swingSeconds, stage, shown }) as const;
const struck = (by = farmer) => ({ kind: "struck", by }) as const;

describe("a build's strike", () => {
    it("lands a stage on its swinger's strike, once", () => {
        expect(
            play([
                raised(2, 1),
                frame(5 / 60, 2, 1),
                struck(),
                frame(100 / 60, 2),
            ]),
        ).toEqual({ landed: [2], pending: null });
    });

    it("waits for its own swinger's strike, not another's", () => {
        expect(play([raised(2, 1), struck(villager)]).landed).toEqual([]);
    });

    it("lands a strikeless stage once the whole swing has passed, mid-build and the last", () => {
        for (const stage of [2, 5])
            expect(
                play([
                    raised(stage, 1),
                    frame(27 / 60, stage, 1),
                    frame(28 / 60, stage),
                ]),
            ).toEqual({
                landed: [stage],
                pending: null,
            });
    });

    it("keeps waiting while the game is paused, its game time held", () => {
        expect(
            play([
                raised(3, 1),
                ...[10 / 60, 10 / 60, 10 / 60].map((seconds) =>
                    frame(seconds, 3, 2),
                ),
            ]),
        ).toEqual({
            landed: [],
            pending: { by: farmer, stage: 3, startedAtSeconds: 1 },
        });
    });

    it("lands a waiting stage before the next delivery's", () => {
        expect(play([raised(1, 1), raised(2, 1 + 5 / 60), struck()])).toEqual({
            landed: [1, 2],
            pending: null,
        });
    });

    it("lands a delivery with no swinger at once", () => {
        expect(play([raised(4, 1, null)])).toEqual({
            landed: [4],
            pending: null,
        });
    });

    it("lands a stage the world set with no delivery, as a playtest's set does", () => {
        expect(play([frame(0, 5, 0)])).toEqual({
            landed: [5],
            pending: null,
        });
    });

    it("lands no stage the look already shows", () => {
        expect(play([frame(0, 3, 3)]).landed).toEqual([]);
    });

    it("waits for the strike of a delivery the world already shows", () => {
        expect(play([raised(2, 1), frame(5 / 60, 2, 1)])).toEqual({
            landed: [],
            pending: { by: farmer, stage: 2, startedAtSeconds: 1 },
        });
    });

    it("drops a waiting stage the world set back, so its strike lands nothing", () => {
        const setBack = [raised(2, 1), frame(5 / 60, 0, 1)];
        expect(play([...setBack, struck(), frame(6 / 60, 0, 0)])).toEqual({
            landed: [0],
            pending: null,
        });
        expect(play([...setBack, frame(100 / 60, 0, 0)]).landed).toEqual([0]);
    });
});

describe("the stage a site shows", () => {
    it("shows a standing building's last stage, whatever its site's, as a set of its state leaves it", () => {
        expect(
            readShownStage({ stage: 0, isStanding: true, buildStages: 5 }),
        ).toBe(5);
    });

    it("shows an unbuilt site's own stage", () => {
        expect(
            readShownStage({ stage: 3, isStanding: false, buildStages: 5 }),
        ).toBe(3);
    });
});
