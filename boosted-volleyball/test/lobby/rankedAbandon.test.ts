// @vitest-environment node
import {
    LeaveReason,
    readPlayerId,
    returnPlayers,
    setQueueEligibility,
} from "@spawnite/engine/core";
import {
    addPlayer,
    addTraitForTest,
    dropPlayer,
    removePlayer,
    rejoinPlayer,
    runAuthoritativeSystemForTest,
    test as it,
} from "@spawnite/engine/testing";
import { expect, vi } from "vitest";
import { ArrivalTrait, leaveMatch } from "../../src/lobby/matchRoom";
import {
    MatchMode,
    MatchRoomPhase,
    MatchRoomTrait,
    newMatchRoom,
} from "../../src/lobby/matchRoomRecord";
import {
    blockRankedAbandon,
    rankedAbandons,
} from "../../src/lobby/rankedAbandon";
import { rankedQueue } from "../../src/room";
import { MatchPhase, MatchTrait, RefereeTrait } from "../../src/rules/match";
import { Side } from "../../src/rules/sides";

// The test-world harness has no queue driver. Replace only the external
// eligibility write; the actual leave hooks and room guards still run.
vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    setQueueEligibility: vi.fn(() => 1),
    returnPlayers: vi.fn(() => 2),
}));

it("blocks a first confirmed Ranked abandon immediately and only once", ({
    createTestWorld,
}) => {
    vi.mocked(setQueueEligibility).mockClear();
    const made = createTestWorld({ plugins: [rankedAbandons()] });
    const ada = addPlayer(made.world, { name: "Ada" });
    const id = readPlayerId(ada);
    made.world.spawn(RefereeTrait, MatchTrait({ phase: MatchPhase.Playing }));
    made.world.spawn(
        MatchRoomTrait({
            ...newMatchRoom(),
            mode: MatchMode.Ranked,
            phase: MatchRoomPhase.Playing,
            startedIds: [id],
        }),
    );
    runAuthoritativeSystemForTest(made, (step) =>
        blockRankedAbandon(step, ada),
    );
    runAuthoritativeSystemForTest(made, (step) =>
        blockRankedAbandon(step, ada),
    );
    removePlayer(made.world, ada, { reason: LeaveReason.Left });
    expect(setQueueEligibility).toHaveBeenCalledTimes(1);
    expect(setQueueEligibility).toHaveBeenCalledWith(expect.anything(), id, {
        queue: rankedQueue,
        blockedForSeconds: 180,
        status: "Left a Ranked match",
    });
});

it("books the first ordinary leave of a playing Ranked match", ({
    createTestWorld,
}) => {
    vi.mocked(setQueueEligibility).mockClear();
    const made = createTestWorld({ plugins: [rankedAbandons()] });
    const ada = addPlayer(made.world, { name: "Ada" });
    const id = readPlayerId(ada);
    made.world.spawn(RefereeTrait, MatchTrait({ phase: MatchPhase.Playing }));
    made.world.spawn(
        MatchRoomTrait({
            ...newMatchRoom(),
            mode: MatchMode.Ranked,
            phase: MatchRoomPhase.Playing,
            startedIds: [id],
        }),
    );
    removePlayer(made.world, ada, { reason: LeaveReason.Left });
    expect(setQueueEligibility).toHaveBeenCalledExactlyOnceWith(
        expect.anything(),
        id,
        {
            queue: rankedQueue,
            blockedForSeconds: 180,
            status: "Left a Ranked match",
        },
    );
});

for (const scenario of [
    { label: "unstarted player", isInPlace: false, isStarted: false },
    { label: "in-place contest", isInPlace: true, isStarted: true },
]) {
    it(`does not book a block for an ${scenario.label}`, ({
        createTestWorld,
    }) => {
        vi.mocked(setQueueEligibility).mockClear();
        const made = createTestWorld({ plugins: [rankedAbandons()] });
        const ada = addPlayer(made.world, { name: "Ada" });
        made.world.spawn(
            RefereeTrait,
            MatchTrait({ phase: MatchPhase.Playing }),
        );
        made.world.spawn(
            MatchRoomTrait({
                ...newMatchRoom(),
                mode: MatchMode.Ranked,
                phase: MatchRoomPhase.Playing,
                isInPlace: scenario.isInPlace,
                startedIds: scenario.isStarted ? [readPlayerId(ada)] : [],
            }),
        );
        removePlayer(made.world, ada, { reason: LeaveReason.Left });
        expect(setQueueEligibility).not.toHaveBeenCalled();
    });
}

it("leaves a held reconnect alone and blocks when the hold really expires", ({
    createTestWorld,
}) => {
    vi.mocked(setQueueEligibility).mockClear();
    const made = createTestWorld({ plugins: [rankedAbandons()] });
    const ada = addPlayer(made.world, { name: "Ada" });
    const id = readPlayerId(ada);
    made.world.spawn(RefereeTrait, MatchTrait({ phase: MatchPhase.Playing }));
    made.world.spawn(
        MatchRoomTrait({
            ...newMatchRoom(),
            mode: MatchMode.Ranked,
            phase: MatchRoomPhase.Playing,
            startedIds: [id],
        }),
    );
    dropPlayer(made.world, ada);
    made.step();
    rejoinPlayer(made.world, ada);
    expect(setQueueEligibility).not.toHaveBeenCalled();
    dropPlayer(made.world, ada);
    removePlayer(made.world, ada, { reason: LeaveReason.HoldEnded });
    expect(setQueueEligibility).toHaveBeenCalledTimes(1);
});

for (const scenario of [
    {
        mode: MatchMode.Casual,
        phase: MatchRoomPhase.Playing,
        hasResult: false,
        reason: LeaveReason.Left,
    },
    {
        mode: MatchMode.Private,
        phase: MatchRoomPhase.Playing,
        hasResult: false,
        reason: LeaveReason.Left,
    },
    {
        mode: MatchMode.Ranked,
        phase: MatchRoomPhase.Assembling,
        hasResult: false,
        reason: LeaveReason.Left,
    },
    {
        mode: MatchMode.Ranked,
        phase: MatchRoomPhase.Playing,
        hasResult: true,
        reason: LeaveReason.Left,
    },
    {
        mode: MatchMode.Ranked,
        phase: MatchRoomPhase.Playing,
        hasResult: false,
        reason: LeaveReason.Moved,
    },
]) {
    it(`does not penalize ${scenario.reason} during ${scenario.phase} (mode: ${scenario.mode}, result: ${scenario.hasResult})`, ({
        createTestWorld,
    }) => {
        vi.mocked(setQueueEligibility).mockClear();
        const made = createTestWorld({ plugins: [rankedAbandons()] });
        const ada = addPlayer(made.world, { name: "Ada" });
        const id = readPlayerId(ada);
        const { reason, ...record } = scenario;
        made.world.spawn(
            RefereeTrait,
            MatchTrait({ phase: MatchPhase.Playing }),
        );
        made.world.spawn(
            MatchRoomTrait({ ...newMatchRoom(), ...record, startedIds: [id] }),
        );
        removePlayer(made.world, ada, { reason });
        expect(setQueueEligibility).not.toHaveBeenCalled();
    });
}

it("does not block a leave after the winning point but before the room writes its result", ({
    createTestWorld,
}) => {
    vi.mocked(setQueueEligibility).mockClear();
    const made = createTestWorld({ plugins: [rankedAbandons()] });
    const ada = addPlayer(made.world, { name: "Ada" });
    made.world.spawn(
        RefereeTrait,
        MatchTrait({ phase: MatchPhase.Over, winner: Side.Blue }),
    );
    made.world.spawn(
        MatchRoomTrait({
            ...newMatchRoom(),
            mode: MatchMode.Ranked,
            phase: MatchRoomPhase.Playing,
            startedIds: [readPlayerId(ada)],
        }),
    );
    removePlayer(made.world, ada, { reason: LeaveReason.Left });
    expect(setQueueEligibility).not.toHaveBeenCalled();
});

it("books the block before the explicit Leave match moves the player home", ({
    createTestWorld,
}) => {
    vi.mocked(setQueueEligibility).mockClear();
    vi.mocked(returnPlayers).mockClear();
    const made = createTestWorld({ plugins: [rankedAbandons()] });
    const ada = addPlayer(made.world, { name: "Ada" });
    addTraitForTest(ada, ArrivalTrait);
    made.world.spawn(RefereeTrait, MatchTrait({ phase: MatchPhase.Playing }));
    made.world.spawn(
        MatchRoomTrait({
            ...newMatchRoom(),
            mode: MatchMode.Ranked,
            phase: MatchRoomPhase.Playing,
            startedIds: [readPlayerId(ada)],
        }),
    );
    expect(
        runAuthoritativeSystemForTest(made, (step) => leaveMatch(step, ada)),
    ).toBe(true);
    expect(setQueueEligibility).toHaveBeenCalledTimes(1);
    expect(returnPlayers).toHaveBeenCalledTimes(1);
    expect(
        vi.mocked(setQueueEligibility).mock.invocationCallOrder[0],
    ).toBeLessThan(vi.mocked(returnPlayers).mock.invocationCallOrder[0]);
    expect(
        runAuthoritativeSystemForTest(made, (step) => leaveMatch(step, ada)),
    ).toBe(false);
    removePlayer(made.world, ada, { reason: LeaveReason.Left });
    expect(setQueueEligibility).toHaveBeenCalledTimes(1);
});
