// @vitest-environment node
import {
    emitEvent,
    LeaveReason,
    MatchResultEvent,
    MatchResultRefusal,
    readMatch,
    reportMatchResult,
    requireAuthority,
    requirePlayerId,
    setQueueEligibility,
    type MatchRecord,
    type MatchStanding,
} from "@spawnite/engine/core";
import {
    addPlayer,
    addTraitForTest,
    dropPlayer,
    removePlayer,
    runAuthoritativeSystemForTest,
    setTraitForTest,
    test as it,
} from "@spawnite/engine/testing";
import { expect, vi } from "vitest";
import {
    ArrivalTrait,
    readMatchRoomAnswers,
    stepMatchRoom,
} from "../../src/lobby/matchRoom";
import {
    MatchMode,
    MatchRoomPhase,
    MatchRoomTrait,
    newMatchRoom,
} from "../../src/lobby/matchRoomRecord";
import { rankedAbandons } from "../../src/lobby/rankedAbandon";
import { rankedQueue } from "../../src/room";
import { MatchPhase, MatchTrait, RefereeTrait } from "../../src/rules/match";
import { ReportState } from "../../src/rules/result";
import { Side } from "../../src/rules/sides";

// The queue stand-in has no eligibility route. Fake the platform's match
// snapshot and outbound writes, not the room's result or leave rules.
vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    readMatch: vi.fn(),
    setQueueEligibility: vi.fn(() => 1),
    reportMatchResult: vi.fn(() => 2),
}));

const adaId = requirePlayerId("Ada");
const otherIds = ["Bo", "Cy", "Dee"].map(requirePlayerId);

/** A platform fixture with one player in each group and four seats across two teams.
 * The branded match and ticket IDs are test fixtures, not platform requests. */
function readPlatformMatch({
    isMissing = false,
    isLeftAtAssembly = false,
    isLateArrival = false,
    isForfeit = false,
} = {}): MatchRecord {
    const others = isForfeit ? otherIds.slice(1) : otherIds;
    return {
        id: "ranked-fixture" as MatchRecord["id"],
        queueName: "ranked",
        assemblesAtSeconds: 0,
        assembled: {
            arrivedPlayerIds:
                isMissing || isLeftAtAssembly || isLateArrival
                    ? others
                    : [adaId, ...others],
            missingPlayerIds: [
                ...(isMissing || isLateArrival ? [adaId] : []),
                ...(isForfeit ? otherIds.slice(0, 1) : []),
            ],
            leftPlayerIds: isLeftAtAssembly ? [adaId] : [],
            isComplete:
                !isMissing && !isLeftAtAssembly && !isLateArrival && !isForfeit,
        },
        groups: [adaId, ...otherIds].map((playerId, index) => {
            const team = index < 2 ? "orange" : "blue";
            return {
                ticketId:
                    `ticket-${index}` as MatchRecord["groups"][number]["ticketId"],
                pool: null,
                attributes: null,
                members: [
                    {
                        playerId,
                        origin: null,
                        team,
                        declaredTeam: team,
                        role: null,
                        isBackfill: false,
                    },
                ],
            };
        }),
        teams: ["orange", "blue"].map((name) => ({
            name,
            declaredTeam: name,
            number: 1,
            minPlayers: 2,
            maxPlayers: 2,
        })),
        cancelled: null,
    };
}

interface Scenario {
    name: string;
    isAssembling?: boolean;
    isMissing?: boolean;
    isLeftAtAssembly?: boolean;
    isLateArrival?: boolean;
    isSeatedLate?: boolean;
    isForfeit?: boolean;
    reason?: LeaveReason;
    rejoins?: boolean;
    isHeld?: boolean;
    isImmediate: boolean;
    isLeaver: boolean;
}

const cases: Scenario[] = [
    {
        name: "leaves after platform assembly but before room seating",
        isAssembling: true,
        reason: LeaveReason.Left,
        isImmediate: false,
        isLeaver: true,
    },
    {
        name: "left before assembly",
        isAssembling: true,
        isLeftAtAssembly: true,
        reason: LeaveReason.Left,
        isImmediate: false,
        isLeaver: true,
    },
    {
        name: "idle removal",
        reason: LeaveReason.Idle,
        isImmediate: true,
        isLeaver: true,
    },
    {
        name: "replacement fails, old car is gone and its side forfeits",
        isForfeit: true,
        reason: LeaveReason.ConnectionReplaced,
        isImmediate: false,
        isLeaver: true,
    },
    {
        name: "replacement successfully rejoins",
        reason: LeaveReason.ConnectionReplaced,
        rejoins: true,
        isImmediate: false,
        isLeaver: false,
    },
    {
        name: "confirmed abandon then returns",
        reason: LeaveReason.Left,
        rejoins: true,
        isImmediate: true,
        isLeaver: true,
    },
    {
        name: "rated arrival after seating confirms leave then returns",
        isSeatedLate: true,
        reason: LeaveReason.Left,
        rejoins: true,
        isImmediate: true,
        isLeaver: true,
    },
    {
        name: "held reconnect",
        isHeld: true,
        isImmediate: false,
        isLeaver: false,
    },
    {
        name: "late unrated arrival leaves",
        isLateArrival: true,
        reason: LeaveReason.Left,
        isImmediate: false,
        isLeaver: false,
    },
    {
        name: "never arrived",
        isAssembling: true,
        isMissing: true,
        isImmediate: false,
        isLeaver: false,
    },
];

for (const scenario of cases) {
    it(`blocks exactly the rated leavers once: ${scenario.name}`, ({
        createTestWorld,
    }) => {
        vi.mocked(setQueueEligibility).mockClear();
        vi.mocked(reportMatchResult).mockClear();
        vi.mocked(readMatch).mockReturnValue(readPlatformMatch(scenario));
        const made = createTestWorld({ plugins: [rankedAbandons()] });
        const others = scenario.isForfeit ? otherIds.slice(1) : otherIds;
        for (const name of others)
            addTraitForTest(addPlayer(made.world, { name }), ArrivalTrait);
        let ada =
            scenario.isMissing || scenario.isSeatedLate
                ? null
                : addPlayer(made.world, { name: "Ada" });
        if (ada) addTraitForTest(ada, ArrivalTrait);
        const startedIds =
            scenario.isAssembling || scenario.isSeatedLate
                ? others
                : [adaId, ...others];
        const holder = made.world.spawn(
            MatchRoomTrait({
                ...newMatchRoom(),
                phase: scenario.isAssembling
                    ? MatchRoomPhase.Assembling
                    : MatchRoomPhase.Playing,
                mode: scenario.isAssembling
                    ? MatchMode.Casual
                    : MatchMode.Ranked,
                startedIds: [...startedIds],
            }),
        );
        const match = made.world.spawn(
            RefereeTrait,
            MatchTrait({ phase: MatchPhase.Playing }),
        );
        if (scenario.isSeatedLate) {
            ada = addPlayer(made.world, { name: "Ada" });
            addTraitForTest(ada, ArrivalTrait);
        }
        if (ada && scenario.reason)
            removePlayer(made.world, ada, { reason: scenario.reason });
        if (ada && scenario.isHeld) dropPlayer(made.world, ada);
        if (scenario.rejoins)
            addTraitForTest(
                addPlayer(made.world, { name: "Ada" }),
                ArrivalTrait,
            );
        expect(setQueueEligibility).toHaveBeenCalledTimes(
            scenario.isImmediate ? 1 : 0,
        );
        if (scenario.isAssembling) {
            // The room has now seated those who remain; Ada was in the
            // platform's roster, but not in the room's startedIds.
            setTraitForTest(holder, MatchRoomTrait, {
                ...newMatchRoom(),
                phase: MatchRoomPhase.Playing,
                mode: MatchMode.Ranked,
                startedIds: [...others],
            });
        }
        setTraitForTest(match, MatchTrait, {
            phase: MatchPhase.Over,
            winner: Side.Blue,
            isForfeit: scenario.isForfeit ?? false,
        });
        runAuthoritativeSystemForTest(made, stepMatchRoom);
        const standings: MatchStanding[] = [
            { team: "blue", rank: 1 },
            scenario.isLeaver
                ? {
                      team: "orange",
                      rank: 2,
                      apart: [{ playerIds: [adaId], rank: 3 }],
                  }
                : { team: "orange", rank: 2 },
        ];
        expect(reportMatchResult).toHaveBeenCalledExactlyOnceWith(
            expect.anything(),
            { standings },
        );
        if (scenario.isLeaver)
            expect(setQueueEligibility).toHaveBeenCalledExactlyOnceWith(
                expect.anything(),
                adaId,
                {
                    queue: rankedQueue,
                    blockedForSeconds: 180,
                    status: "Left a Ranked match",
                },
            );
        else expect(setQueueEligibility).not.toHaveBeenCalled();
        runAuthoritativeSystemForTest(made, stepMatchRoom);
        expect(reportMatchResult).toHaveBeenCalledTimes(1);
        expect(setQueueEligibility).toHaveBeenCalledTimes(
            scenario.isLeaver ? 1 : 0,
        );
    });
}

it("retries an unavailable rated result once with the standings at the winning point", ({
    createTestWorld,
}) => {
    const report = vi.mocked(reportMatchResult);
    report.mockClear().mockReturnValueOnce(2).mockReturnValueOnce(3);
    vi.mocked(readMatch).mockReturnValue(readPlatformMatch());
    const made = createTestWorld({ plugins: [rankedAbandons()] });
    for (const name of otherIds)
        addTraitForTest(addPlayer(made.world, { name }), ArrivalTrait);
    const room = made.world.spawn(
        MatchRoomTrait({
            ...newMatchRoom(),
            phase: MatchRoomPhase.Playing,
            mode: MatchMode.Ranked,
            startedIds: [adaId, ...otherIds],
        }),
    );
    made.world.spawn(
        RefereeTrait,
        MatchTrait({ phase: MatchPhase.Over, winner: Side.Blue }),
    );
    runAuthoritativeSystemForTest(made, stepMatchRoom);
    const standings = [
        { team: "blue", rank: 1 },
        { team: "orange", rank: 2, apart: [{ playerIds: [adaId], rank: 3 }] },
    ];
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
        standings,
    });

    // Ada returns after the result. Recomputing the standings would erase her loss.
    addTraitForTest(addPlayer(made.world, { name: "Ada" }), ArrivalTrait);
    const refuse = (request: number) => {
        emitEvent(requireAuthority(made.world), MatchResultEvent, {
            request,
            contest: "main",
            outcome: null,
            ratings: [],
            reason: MatchResultRefusal.Unavailable,
        });
        runAuthoritativeSystemForTest(made, readMatchRoomAnswers);
    };
    refuse(2);
    expect(report).toHaveBeenNthCalledWith(2, expect.anything(), { standings });
    expect(room.get(MatchRoomTrait)).toMatchObject({
        resultRequest: 3,
        resultState: ReportState.Pending,
    });
    refuse(3);
    expect(report).toHaveBeenCalledTimes(2);
    expect(room.get(MatchRoomTrait)?.resultState).toBe(ReportState.Failed);
});
