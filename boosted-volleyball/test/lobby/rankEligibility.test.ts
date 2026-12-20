// @vitest-environment node
import { readQueueEligibility } from "@spawnite/engine/core";
import {
    addPlayer,
    addTraitForTest,
    runAuthoritativeSystemForTest,
    test as it,
} from "@spawnite/engine/testing";
import { expect, vi } from "vitest";
import { PublicRankTrait, RankTrait, showRanks } from "../../src/lobby/rank";
import { rankedQueue, room } from "../../src/room";

// The testing queue has no eligibility route. Feed the room a platform
// snapshot without changing the real trait writes or rating read.
vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    isQueueServiceConfigured: () => true,
    readQueueEligibility: vi.fn(),
}));

it("copies only the Ranked queue's acknowledged block and clears it when the platform's read expires", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ room, kind: "lobby" });
    const ada = addPlayer(made.world, { name: "Ada" });
    addTraitForTest(ada, RankTrait);
    addTraitForTest(ada, PublicRankTrait);
    vi.mocked(readQueueEligibility).mockReturnValue({
        qualified: false,
        blockedSecondsLeft: 179,
        status: "Left a Ranked match",
    });
    runAuthoritativeSystemForTest(made, showRanks);
    expect(readQueueEligibility).toHaveBeenCalledWith(
        expect.anything(),
        ada,
        rankedQueue,
    );
    expect(ada.get(RankTrait)).toMatchObject({
        blockedSecondsLeft: 179,
        blockedStatus: "Left a Ranked match",
    });
    expect(ada.get(PublicRankTrait)).toEqual({
        tier: "unranked",
        division: null,
    });
    vi.mocked(readQueueEligibility).mockReturnValue({
        qualified: false,
        blockedSecondsLeft: 0,
        status: null,
    });
    runAuthoritativeSystemForTest(made, showRanks);
    expect(ada.get(RankTrait)).toMatchObject({
        blockedSecondsLeft: 0,
        blockedStatus: null,
    });
});
