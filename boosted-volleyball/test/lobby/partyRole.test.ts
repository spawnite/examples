import { describe, expect, it } from "vitest";
import {
    canLeaveParty,
    canRemove,
    PartyRole,
    readLeadChange,
    readPartyRole,
    type LeadSeen,
} from "../../src/lobby/partyRole";

describe("readPartyRole", () => {
    it.each([
        {
            name: "a member",
            playerId: "bo",
            leaderId: "ada",
            count: 2,
            queue: false,
            role: PartyRole.Member,
        },
        {
            name: "the leader with a member",
            playerId: "ada",
            leaderId: "ada",
            count: 2,
            queue: false,
            role: PartyRole.Leader,
        },
        {
            name: "a player alone",
            playerId: "ada",
            leaderId: "ada",
            count: 1,
            queue: false,
            role: PartyRole.Alone,
        },
        {
            name: "a player in no party",
            playerId: "bo",
            leaderId: null,
            count: 0,
            queue: false,
            role: PartyRole.None,
        },
        {
            name: "a page with no player yet",
            playerId: null,
            leaderId: "ada",
            count: 2,
            queue: false,
            role: PartyRole.None,
        },
        {
            name: "a member in a queue's match room",
            playerId: "bo",
            leaderId: "ada",
            count: 2,
            queue: true,
            role: PartyRole.None,
        },
        {
            name: "the leader in a queue's match room",
            playerId: "ada",
            leaderId: "ada",
            count: 2,
            queue: true,
            role: PartyRole.None,
        },
    ])("reads $name as $role", (row) => {
        expect(
            readPartyRole({
                playerId: row.playerId,
                leaderId: row.leaderId,
                memberCount: row.count,
                isQueueMatchRoom: row.queue,
            }),
        ).toBe(row.role);
    });
});

describe("canLeaveParty", () => {
    it.each([
        [PartyRole.Member, true],
        [PartyRole.Leader, true],
        [PartyRole.Alone, false],
        [PartyRole.None, false],
    ] as const)("offers Leave party to %s: %s", (role, can) => {
        expect(canLeaveParty(role)).toBe(can);
    });
});

describe("canRemove", () => {
    it.each([
        {
            name: "the leader on a member's row",
            role: PartyRole.Leader,
            target: "bo",
            can: true,
        },
        {
            name: "the leader on the leader's own row",
            role: PartyRole.Leader,
            target: "ada",
            can: false,
        },
        {
            name: "a member on another member's row",
            role: PartyRole.Member,
            target: "bo",
            can: false,
        },
        {
            name: "a player alone",
            role: PartyRole.Alone,
            target: "bo",
            can: false,
        },
    ])("offers Remove to $name: $can", (row) => {
        expect(
            canRemove({
                role: row.role,
                playerId: "ada",
                targetId: row.target,
            }),
        ).toBe(row.can);
    });
});

describe("readLeadChange", () => {
    const seen: LeadSeen = { partyId: "p1", leaderId: "ada" };
    const now = (
        partyId: string | null,
        leaderId: string | null,
        leaderName: string | null = leaderId,
    ) => ({
        partyId,
        leaderId,
        leaderName,
    });

    it.each([
        {
            name: "the first sight of a party",
            before: null,
            at: now("p1", "ada"),
            after: seen,
            passedTo: null,
        },
        {
            name: "the same leader",
            before: seen,
            at: now("p1", "ada"),
            after: seen,
            passedTo: null,
        },
        {
            name: "the lead passing",
            before: seen,
            at: now("p1", "bo", "Bo"),
            after: { partyId: "p1", leaderId: "bo" },
            passedTo: "Bo",
        },
        {
            name: "another party, as after a move",
            before: seen,
            at: now("p2", "cy"),
            after: { partyId: "p2", leaderId: "cy" },
            passedTo: null,
        },
        {
            name: "no party for a moment",
            before: seen,
            at: now(null, null),
            after: seen,
            passedTo: null,
        },
        {
            name: "a leader between connections",
            before: seen,
            at: now("p1", "bo", null),
            after: seen,
            passedTo: null,
        },
    ])(
        "says nothing but who leads now on $name",
        ({ before, at, after, passedTo }) => {
            expect(readLeadChange(before, at)).toEqual({
                seen: after,
                passedTo,
            });
        },
    );

    it("says the lead passed once the new leader binds after a moment unread", () => {
        const unread = readLeadChange(seen, now("p1", "bo", null));
        expect(
            readLeadChange(unread.seen, now("p1", "bo", "Bo")).passedTo,
        ).toBe("Bo");
    });

    it("says nothing when a leader's replaced connection comes back with the same id", () => {
        const gone = readLeadChange(seen, now(null, null));
        expect(
            readLeadChange(gone.seen, now("p1", "ada", "Ada")).passedTo,
        ).toBeNull();
    });
});
