// @vitest-environment node
import {
    emitEvent,
    MatchResultEvent,
    MatchResultOutcome,
    readPlayerId,
    readTrait,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- the test exercises the owner and everyone reaches with actual room pages
import {
    createTestQueue,
    startTestRoom,
    type TestRoom,
} from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import { game } from "../../src/game";
import { describeRating } from "../../src/lobby/menuContent";
import { ReportState } from "../../src/rules/result";
import { RankTrait, PublicRankTrait } from "../../src/lobby/rank";
import { Court } from "../../src/scenes/Court";

let opened: TestRoom | undefined;
afterEach(async () => {
    await opened?.close();
    opened = undefined;
});

it("gives the owner a real first rating and the other page only the public badge", async () => {
    opened = await startTestRoom({
        game,
        scene: Court,
        queue: createTestQueue(),
        kind: "lobby",
    });
    const ada = await opened.joinPage({ name: "Ada" });
    const bo = await opened.joinPage({ name: "Bo" });
    await opened.play(0.5);
    const mine = ada.findPageEntity(ada.player);
    const other = bo.findPageEntity(ada.player);
    expect(mine && readTrait(mine, RankTrait)).toMatchObject({
        isRatingAvailable: true,
        matchesPlayed: 0,
        change: null,
        blockedSecondsLeft: 0,
        blockedStatus: null,
    });
    expect(mine && readTrait(mine, RankTrait)).not.toHaveProperty("hasChange");
    expect(mine && readTrait(mine, RankTrait)?.ordinal).toBeCloseTo(0);
    expect(other && readTrait(other, PublicRankTrait)).toEqual({
        tier: "unranked",
        division: null,
    });
    expect(other && readTrait(other, RankTrait)).toBeUndefined();

    // Feed the actual result event through the room system, including a
    // genuine zero after a nonzero change. No event on the following
    // tick must leave the latest change intact.
    for (const change of [2, 0]) {
        await opened.runAuthoritativeSystem((step) => {
            const before = {
                value: 25,
                uncertainty: 8,
                ordinal: 1,
                matchesPlayed: 1,
            };
            emitEvent(step, MatchResultEvent, {
                request: change === 0 ? 2 : 1,
                contest: "main",
                outcome: MatchResultOutcome.Played,
                ratings: [
                    {
                        playerId: readPlayerId(ada.player),
                        before,
                        after: {
                            ...before,
                            value: before.value + change,
                            ordinal: before.ordinal + change,
                            matchesPlayed: 2,
                        },
                    },
                ],
                reason: null,
            });
        });
        await opened.play(0.5);
        const actual = mine && readTrait(mine, RankTrait)?.change;
        expect(actual).toBe(change);
        expect(describeRating(ReportState.Settled, actual ?? null)).toBe(
            change === 0 ? "Rating +0.0" : "Rating +2.0",
        );
        expect(other && readTrait(other, RankTrait)).toBeUndefined();
        await opened.play(0.5);
        expect(mine && readTrait(mine, RankTrait)?.change).toBe(change);
    }
}, 120_000);

it("reports unavailable rather than unplaced when there is no queue service", async () => {
    opened = await startTestRoom({ game, scene: Court, kind: "lobby" });
    const ada = await opened.joinPage({ name: "Ada" });
    await opened.play(0.5);
    const mine = ada.findPageEntity(ada.player);
    expect(mine && readTrait(mine, RankTrait)).toMatchObject({
        isRatingAvailable: false,
    });
    expect(mine && readTrait(mine, PublicRankTrait)).toEqual({
        tier: "unavailable",
        division: null,
    });
}, 120_000);
