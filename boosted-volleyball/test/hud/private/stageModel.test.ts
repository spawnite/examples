// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    readStage,
    StageLeaveWay,
    StagePending,
    type StageFacts,
    type StageMember,
} from "../../../src/hud/private/stageModel";
import { MenuPress } from "../../../src/hud/kit/menu";
import { stageWords } from "../../../src/hud/private/stageWords";
import { privateWords } from "../../../src/lobby/homeContent";
import {
    PrivateBotSkill,
    PrivateMatchRefusal,
} from "../../../src/lobby/matchRoomRecord";
import { RankTier } from "../../../src/lobby/rankDisplay";
import { Side } from "../../../src/rules/sides";

//  The private setup's stage as data: who stands on which seat, the bots
//  in the open ones, and the bar's controls for the leader and a member.

function member(
    id: string,
    side: Side | null,
    more: Partial<StageMember> = {},
): StageMember {
    return {
        id,
        name: id,
        side,
        isYou: false,
        isLeader: false,
        badge: { tier: RankTier.Gold, division: 2 },
        isAway: false,
        isArriving: false,
        ...more,
    };
}

function facts(more: Partial<StageFacts> = {}): StageFacts {
    return {
        members: [
            member("Jamie", Side.Orange, { isLeader: true, isYou: true }),
            member("Alex", Side.Blue),
            member("Sam", Side.Orange),
        ],
        standing: new Map(),
        isLeader: true,
        leaderName: "Jamie",
        botSkill: PrivateBotSkill.Standard,
        pending: null,
        refusal: null,
        isSearching: false,
        ...more,
    };
}

/** A full lobby, two a side. */
function four() {
    return [
        member("Jamie", Side.Orange, { isLeader: true, isYou: true }),
        member("Alex", Side.Blue),
        member("Sam", Side.Orange),
        member("Kai", Side.Blue),
    ];
}

describe("readStage", () => {
    it("seats each side's players from the front and fills the rest with bots at the room's bot skill", () => {
        const stage = readStage(facts({ botSkill: PrivateBotSkill.Pro }));
        const [orange, blue] = stage.sides;
        expect(orange?.side).toBe(Side.Orange);
        expect(orange?.seats.map((seat) => seat.memberId)).toEqual([
            "Jamie",
            "Sam",
        ]);
        expect(orange?.canJoin).toBe(false);
        expect(blue?.seats.map((seat) => seat.memberId)).toEqual([
            "Alex",
            null,
        ]);
        //  Join stands on the other side's heading, with a seat open there.
        expect(blue?.canJoin).toBe(true);
        expect(blue?.seats[1]?.plate).toEqual({
            name: stageWords.botName("Pro"),
            isLeader: false,
            line: "",
            emblem: null,
            isMarked: false,
        });
    });

    it("keeps a seat a car stands on, as the room does, so a ghost never stands on a player", () => {
        const stage = readStage(
            facts({
                members: [
                    member("Jamie", Side.Orange, {
                        isLeader: true,
                        isYou: true,
                    }),
                    member("Alex", Side.Blue),
                ],
                standing: new Map([["Jamie", { side: Side.Orange, seat: 1 }]]),
            }),
        );
        expect(stage.sides[0]?.seats.map((seat) => seat.memberId)).toEqual([
            null,
            "Jamie",
        ]);
    });

    it("shows a member the room's bot skill, closed, and that the leader picks", () => {
        const stage = readStage(
            facts({
                isLeader: false,
                botSkill: PrivateBotSkill.Pro,
                members: [
                    member("Jamie", Side.Orange, { isLeader: true }),
                    member("Alex", Side.Blue, { isYou: true }),
                ],
            }),
        );
        expect(stage.bar.skill).toEqual({
            picker: stageWords.picks("Jamie"),
            shown: PrivateBotSkill.Pro,
        });
        expect(stage.sides[1]?.seats[1]?.plate.name).toBe(
            stageWords.botName("Pro"),
        );
        expect(stage.bar.start).toBeNull();
        expect(stage.bar.waiting).toEqual({ leaderName: "Jamie" });
        //  A member leaves the party, always with the one ask.
        expect(stage.bar.leave).toEqual({
            way: StageLeaveWay.LeaveParty,
            label: privateWords.leaveParty,
            ask: privateWords.leavePartyAsk,
            askLeave: privateWords.leaveParty,
            isConfirmed: true,
        });
    });

    it("names the leader's plate, the page's own, and a friend just arrived", () => {
        const stage = readStage(
            facts({
                members: [
                    member("Jamie", Side.Orange, {
                        isLeader: true,
                        isYou: true,
                    }),
                    member("Alex", Side.Blue, { isArriving: true }),
                ],
            }),
        );
        const jamie = stage.sides[0]?.seats[0];
        //  The page's own seat says so apart from the name, so a long
        //  name gives way and the mark stays whole.
        expect(jamie?.plate.name).toBe("Jamie");
        expect(jamie?.isYou).toBe(true);
        expect(jamie?.plate.isLeader).toBe(true);
        expect(stage.sides[1]?.seats[0]?.plate.isMarked).toBe(true);
        expect(stage.sides[1]?.seats[0]?.isYou).toBe(false);
    });

    it("keeps a friend's name whole when it ends as the page's own mark does", () => {
        const stage = readStage(
            facts({
                members: [
                    member("Jamie", Side.Orange, { isLeader: true }),
                    member("sam", Side.Blue, {
                        name: "Sam (you)",
                        isYou: false,
                    }),
                    member("Alex", Side.Blue, { isYou: true }),
                ],
            }),
        );
        const sam = stage.sides[1]?.seats.find(
            (seat) => seat.memberId === "sam",
        );
        expect(sam?.plate.name).toBe("Sam (you)");
        expect(sam?.isYou).toBe(false);
        const alex = stage.sides[1]?.seats.find(
            (seat) => seat.memberId === "Alex",
        );
        expect(alex?.plate.name).toBe("Alex");
        expect(alex?.isYou).toBe(true);
        //  A bot's seat is nobody's own.
        expect(stage.sides[0]?.seats[1]?.isYou).toBe(false);
    });

    it("closes Switch side and Join while the other side is full", () => {
        const stage = readStage(
            facts({
                members: [
                    member("Jamie", Side.Blue, { isLeader: true, isYou: true }),
                    member("Alex", Side.Orange),
                    member("Sam", Side.Orange),
                ],
            }),
        );
        expect(stage.bar.side).toEqual({
            mine: Side.Blue,
            other: Side.Orange,
            canSwitch: false,
        });
        expect(stage.sides.map((side) => side.canJoin)).toEqual([false, false]);
        expect(stage.hints).toEqual([]);
    });

    it("offers a member no Join when four play", () => {
        const stage = readStage(
            facts({
                isLeader: false,
                members: [
                    member("Jamie", Side.Orange, { isLeader: true }),
                    member("Alex", Side.Blue, { isYou: true }),
                    member("Sam", Side.Orange),
                    member("Kai", Side.Blue),
                ],
            }),
        );
        expect(stage.bar.side.canSwitch).toBe(false);
        expect(stage.sides.some((side) => side.canJoin)).toBe(false);
        expect(stage.bar.waiting).toEqual({ leaderName: "Jamie" });
    });

    it.each([
        {
            name: "the leader alone, on Blue's front seat",
            members: [
                member("Jamie", Side.Orange, { isLeader: true, isYou: true }),
            ],
            seat: { side: Side.Blue, seat: 0 },
        },
        {
            name: "a side each, on Orange's back seat",
            members: [
                member("Jamie", Side.Orange, { isLeader: true, isYou: true }),
                member("Alex", Side.Blue),
            ],
            seat: { side: Side.Orange, seat: 1 },
        },
        {
            name: "two on Orange, on Blue's back seat",
            members: [
                member("Jamie", Side.Orange, { isLeader: true, isYou: true }),
                member("Sam", Side.Orange),
                member("Alex", Side.Blue),
            ],
            seat: { side: Side.Blue, seat: 1 },
        },
        { name: "a full lobby, on no seat", members: four(), seat: null },
    ])(
        "marks Invite's key on the seat a friend who joins takes: $name",
        ({ members, seat }) => {
            const stage = readStage(facts({ members }));
            const offered = stage.sides
                .flatMap((side) => side.seats)
                .filter((each) => each.isLandingSeat)
                .map((each) => ({ side: each.side, seat: each.seat }));
            expect(offered).toEqual(seat ? [seat] : []);
        },
    );

    it("offers Invite on every bot's seat while the lobby has room", () => {
        const stage = readStage(
            facts({
                members: [
                    member("Jamie", Side.Orange, {
                        isLeader: true,
                        isYou: true,
                    }),
                    member("Alex", Side.Blue),
                ],
            }),
        );
        const seats = stage.sides.flatMap((side) => side.seats);
        expect(
            seats.filter((each) => each.isInviteSeat).map((each) => each.side),
        ).toEqual([Side.Orange, Side.Blue]);
        expect(
            seats.every((each) => each.isInviteSeat === !each.memberId),
        ).toBe(true);
    });

    it("names a bot's seat by the bot alone", () => {
        const stage = readStage(
            facts({
                members: [
                    member("Jamie", Side.Orange, {
                        isYou: true,
                        isLeader: true,
                    }),
                ],
            }),
        );
        const lines = stage.sides.flatMap((side) =>
            side.seats
                .filter((seat) => seat.memberId === null)
                .map((seat) => seat.plate.line),
        );
        expect(lines).toEqual(["", "", ""]);
    });

    it("marks a seat held for a reconnect", () => {
        const stage = readStage(
            facts({
                members: [
                    member("Jamie", Side.Orange, {
                        isLeader: true,
                        isYou: true,
                    }),
                    member("Alex", Side.Blue, { isAway: true }),
                ],
            }),
        );
        expect(stage.sides[1].seats[0]).toMatchObject({
            memberId: "Alex",
            isAway: true,
        });
        expect(stage.sides[0].seats[0].isAway).toBe(false);
    });

    it("lets the leader start, and lists only Switch side, whose key no control shows", () => {
        const stage = readStage(facts());
        expect(stage.bar.start).toEqual({ isEnabled: true, reason: null });
        //  Friends are in the lobby, so Leave asks first.
        expect(stage.bar.leave).toEqual({
            way: StageLeaveWay.EndForParty,
            label: privateWords.leave,
            ask: privateWords.leaveAsk,
            askLeave: privateWords.endMatch,
            isConfirmed: true,
        });
        //  Start shows Select's key and the foot's Back its own.
        expect(stage.hints).toEqual([
            { press: MenuPress.SwitchSide, label: privateWords.switchSide },
        ]);
    });

    it("lets the leader alone leave with no ask", () => {
        const stage = readStage(
            facts({
                members: [
                    member("Jamie", Side.Orange, {
                        isLeader: true,
                        isYou: true,
                    }),
                ],
            }),
        );
        expect(stage.bar.leave?.isConfirmed).toBe(false);
    });

    it("lists a member's Switch side alone, Leave party's key on its button", () => {
        const stage = readStage(
            facts({
                isLeader: false,
                members: [
                    member("Jamie", Side.Orange, { isLeader: true }),
                    member("Alex", Side.Blue, { isYou: true }),
                ],
            }),
        );
        expect(stage.hints).toEqual([
            { press: MenuPress.SwitchSide, label: privateWords.switchSide },
        ]);
    });

    it.each([
        {
            name: "a member reconnecting",
            more: {
                members: [
                    member("Jamie", Side.Orange, {
                        isLeader: true,
                        isYou: true,
                    }),
                    member("Alex", Side.Blue, { isAway: true }),
                ],
            },
            reason: stageWords.startAway("Alex"),
        },
        {
            name: "a search under way",
            more: { isSearching: true },
            reason: stageWords.refusals[PrivateMatchRefusal.Searching],
        },
    ])("holds Start in place with its reason for $name", ({ more, reason }) => {
        expect(readStage(facts(more)).bar.start).toEqual({
            isEnabled: false,
            reason,
        });
    });

    it("shows a pending press's line and keeps the controls as they were, so the focus stays", () => {
        const stage = readStage(facts({ pending: StagePending.Start }));
        expect(stage.bar.status).toBe(stageWords.pending[StagePending.Start]);
        expect(stage.bar.start?.isEnabled).toBe(true);
        expect(stage.bar.side.canSwitch).toBe(true);
        expect(stage.bar.leave).not.toBeNull();
    });

    it("shows a bot skill pick's pending line with the skill this page shows", () => {
        const stage = readStage(facts({ pending: StagePending.Skill }));
        expect(stage.bar.status).toBe(stageWords.pending[StagePending.Skill]);
        expect(stage.bar.skill.shown).toBe(PrivateBotSkill.Standard);
        expect(stage.bar.skill.picker).toBeNull();
    });

    it("says why the room refused the last press", () => {
        const stage = readStage(
            facts({ refusal: PrivateMatchRefusal.StaleEpoch }),
        );
        expect(stage.bar.status).toBe(
            stageWords.refusals[PrivateMatchRefusal.StaleEpoch],
        );
    });

    it("keeps a refusal's line while a later press waits", () => {
        const stage = readStage(
            facts({
                refusal: PrivateMatchRefusal.SideFull,
                pending: StagePending.Start,
            }),
        );
        expect(stage.bar.status).toBe(
            stageWords.refusals[PrivateMatchRefusal.SideFull],
        );
    });

    it("draws no seat for a member the room has not yet given a side", () => {
        const stage = readStage(
            facts({
                members: [
                    member("Jamie", Side.Orange, {
                        isLeader: true,
                        isYou: true,
                    }),
                    member("Kit", null),
                ],
            }),
        );
        expect(
            stage.sides.flatMap((side) =>
                side.seats.map((seat) => seat.memberId),
            ),
        ).toEqual(["Jamie", null, null, null]);
    });
});
