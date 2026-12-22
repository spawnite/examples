import { expect, it } from "vitest";
import { findPartyLeader, readLeaderMark } from "../../src/lobby/partyLeader";

const ada = { playerId: "Ada" };
const bo = { playerId: "Bo" };
const underAda = { leader: readLeaderMark("Ada") };

it("marks a leader with a whole number every machine reads alike", () => {
    expect(Number.isSafeInteger(readLeaderMark("Ada"))).toBe(true);
    expect(readLeaderMark("Ada")).toBe(readLeaderMark("Ada"));
    expect(readLeaderMark("Ada")).not.toBe(readLeaderMark("Bo"));
});

it.each([
    {
        name: "the leader the party queued under",
        group: { members: [ada, bo], attributes: underAda },
        leader: "Ada",
    },
    {
        name: "the same leader after the leader's own Play again",
        group: { members: [ada, bo], attributes: { ...underAda } },
        leader: "Ada",
    },
    {
        //  The engine queues the presser first and keeps the attributes.
        name: "the same leader after a member's Play again",
        group: { members: [bo, ada], attributes: { ...underAda } },
        leader: "Ada",
    },
    {
        name: "nobody once the leader is no longer in the group",
        group: {
            members: [bo, { playerId: "Cy" }],
            attributes: underAda,
        },
        leader: null,
    },
    {
        name: "the first member on a ticket that names no leader",
        group: { members: [bo, ada], attributes: null },
        leader: "Bo",
    },
    {
        name: "the first member on a ticket with other attributes alone",
        group: { members: [bo, ada], attributes: {} },
        leader: "Bo",
    },
    {
        name: "nobody for a player alone",
        group: { members: [ada], attributes: underAda },
        leader: null,
    },
])("reads $name", ({ group, leader }) => {
    expect(findPartyLeader(group)).toBe(leader);
});
