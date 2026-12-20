// @vitest-environment node
import { cosine, sine } from "@spawnite/engine/core";
import { describe, expect, it } from "vitest";
import {
    isSearching,
    LobbyView,
    menuCarSpacing,
    privateSideSeats,
    readMenuSpot,
    readPrivateSeats,
    readPrivateSeatSpot,
    readSetupBallMove,
    readStandingSeat,
    SearchState,
    SetupBallMove,
} from "../../src/lobby/lobby";
import { Quaternion, Vector3 } from "three";
import { Side } from "../../src/rules/sides";
import { findParty, MatchRoomPhase } from "../../src/lobby/matchRoom";
import { searchDropped } from "../../src/lobby/search";
import {
    describeRating,
    describeSearchEnd,
    menuWords,
    formatSearchTime,
} from "../../src/lobby/menuContent";
import {
    MenuScreen,
    readLeaveDetail,
    readDrillResetNote,
    readScreen,
    readSearchLine,
} from "../../src/lobby/useLobbyMenu";
import { findLeftEarly, ReportState } from "../../src/rules/result";
import { tuningDefaults } from "../../src/tuning/defaults";

//  The lobby's decisions as pure functions: who leads the party, where the
//  menu parks the cars, which party a match's player came with, what the
//  search shows, which screen shows, and who left a match early.

describe("readMenuSpot", () => {
    it("parks the party side by side across the practice spawn", () => {
        const spots = [0, 1, 2].map((index) =>
            readMenuSpot(tuningDefaults, index, 3),
        );
        expect(spots.map(({ z }) => z - tuningDefaults.practiceSpawnZ)).toEqual(
            [-menuCarSpacing, 0, menuCarSpacing],
        );
        for (const spot of spots)
            expect(spot.x).toBe(tuningDefaults.practiceSpawnX);
    });

    it("parks a lone car on the spawn itself", () => {
        expect(readMenuSpot(tuningDefaults, 0, 1).z).toBe(
            tuningDefaults.practiceSpawnZ,
        );
    });
});

describe("readPrivateSeatSpot", () => {
    it("stands each side's pair on its own half, turned toward the camera, the nearer seat forward of the other", () => {
        for (const side of [Side.Orange, Side.Blue]) {
            const sign = side === Side.Orange ? -1 : 1;
            const [front, back] = [0, 1].map((seat) =>
                readPrivateSeatSpot(side, seat),
            );
            expect(Math.sign(front.x)).toBe(sign);
            expect(Math.sign(back.x)).toBe(sign);
            expect(Math.abs(front.x)).toBeLessThan(Math.abs(back.x));
            expect(front.z).toBeGreaterThan(back.z);
            for (const spot of [front, back]) {
                // Local -Z is the nose. The camera stands at positive Z.
                expect(-cosine(spot.yaw)).toBeGreaterThan(0.5);
                expect(sine(spot.yaw) * sign).toBeGreaterThan(0.65);
            }
        }
    });

    it("mirrors Blue's seats onto Orange's across the net", () => {
        for (let seat = 0; seat < privateSideSeats; seat++) {
            const orange = readPrivateSeatSpot(Side.Orange, seat);
            const blue = readPrivateSeatSpot(Side.Blue, seat);
            expect(blue.x).toBe(-orange.x);
            expect(blue.z).toBe(orange.z);
        }
    });
});

describe("readStandingSeat", () => {
    const up = new Vector3(0, 1, 0);
    const pose = (x: number, z: number, yaw: number) => ({
        position: { x, z },
        rotation: new Quaternion().setFromAxisAngle(up, yaw),
    });

    it("finds the seat a car stands on, turned toward the camera", () => {
        const spot = readPrivateSeatSpot(Side.Blue, 1);
        expect(readStandingSeat(pose(spot.x, spot.z, spot.yaw))).toEqual({
            side: Side.Blue,
            seat: 1,
        });
    });

    it.each([
        { name: "faces away from the net", along: 0, turn: Math.PI },
        { name: "stands a metre off", along: 1, turn: 0 },
    ])("finds none for a car that $name", ({ along, turn }) => {
        const spot = readPrivateSeatSpot(Side.Orange, 0);
        expect(
            readStandingSeat(pose(spot.x + along, spot.z, spot.yaw + turn)),
        ).toBeNull();
    });
});

describe("readSetupBallMove", () => {
    it.each([
        {
            view: LobbyView.PrivateSetup,
            isHeld: true,
            isAtSetup: true,
            move: null,
        },
        {
            view: LobbyView.PrivateSetup,
            isHeld: false,
            isAtSetup: true,
            move: SetupBallMove.HoldOverNet,
        },
        {
            view: LobbyView.PrivateSetup,
            isHeld: true,
            isAtSetup: false,
            move: SetupBallMove.HoldOverNet,
        },
        {
            view: LobbyView.Menu,
            isHeld: true,
            isAtSetup: true,
            move: SetupBallMove.ReturnToFreePlay,
        },
        { view: LobbyView.Menu, isHeld: false, isAtSetup: true, move: null },
        { view: LobbyView.Menu, isHeld: true, isAtSetup: false, move: null },
        {
            view: LobbyView.Practice,
            isHeld: true,
            isAtSetup: true,
            move: null,
        },
    ])(
        "in $view, a ball held $isHeld at the setup's spot $isAtSetup: $move",
        ({ view, isHeld, isAtSetup, move }) => {
            expect(readSetupBallMove({ view, isHeld, isAtSetup })).toBe(move);
        },
    );
});

describe("readPrivateSeats", () => {
    const sides = { a: Side.Orange, b: Side.Orange, c: Side.Blue };

    it("seats each side in join order from the front", () => {
        expect(
            Object.fromEntries(readPrivateSeats(["a", "b", "c"], sides)),
        ).toEqual({ a: 0, b: 1, c: 0 });
    });

    it("keeps a seat a car already stands on, so a switch moves nobody else", () => {
        //  a switched to Blue: b keeps the back seat it stands on.
        const after = { a: Side.Blue, b: Side.Orange, c: Side.Blue };
        const standing = new Map([
            ["b", { side: Side.Orange, seat: 1 }],
            ["c", { side: Side.Blue, seat: 0 }],
        ]);
        expect(
            Object.fromEntries(
                readPrivateSeats(["a", "b", "c"], after, standing),
            ),
        ).toEqual({ a: 1, b: 1, c: 0 });
    });

    it("ignores a seat on the other side's half, and two cars on one seat", () => {
        const standing = new Map([
            ["a", { side: Side.Blue, seat: 0 }],
            ["b", { side: Side.Orange, seat: 1 }],
            ["c", { side: Side.Orange, seat: 1 }],
        ]);
        const both = { a: Side.Orange, b: Side.Orange, c: Side.Blue };
        expect(
            Object.fromEntries(
                readPrivateSeats(["a", "b", "c"], both, standing),
            ),
        ).toEqual({ a: 0, b: 1, c: 0 });
    });

    it("leaves out a member with no side", () => {
        expect(
            Object.fromEntries(readPrivateSeats(["a", "z"], { a: Side.Blue })),
        ).toEqual({ a: 0 });
    });
});

describe("findParty", () => {
    const groups = [
        { ticketId: "t1", members: [{ playerId: "a" }, { playerId: "b" }] },
        { ticketId: "t2", members: [{ playerId: "c" }] },
    ];

    it.each([
        { playerId: "a", party: "t1" },
        { playerId: "b", party: "t1" },
        { playerId: "c", party: "t2" },
        { playerId: "z", party: "" },
    ])("puts $playerId in the party $party", ({ playerId, party }) => {
        expect(findParty(groups, playerId)).toBe(party);
    });
});

describe("the search", () => {
    it.each([
        { search: SearchState.Idle, isActive: false, line: null },
        {
            search: SearchState.Joining,
            isActive: true,
            line: "Joining the queue…",
        },
        {
            search: SearchState.Searching,
            isActive: true,
            line: "Searching 1:05",
        },
        { search: SearchState.Found, isActive: true, line: "Match found" },
        { search: "timed-out", isActive: false, line: null },
    ])("reads $search", ({ search, isActive, line }) => {
        expect(isSearching(search)).toBe(isActive);
        expect(readSearchLine(search, 65)).toBe(line);
    });

    it("reads a found match as found, then as joining once its beat has shown", () => {
        expect(readSearchLine(SearchState.Found, 0, false)).toBe("Match found");
        expect(readSearchLine(SearchState.Found, 0, true)).toBe(
            "Joining match…",
        );
        expect(readSearchLine(SearchState.Searching, 65, true)).toBe(
            "Searching 1:05",
        );
    });

    it.each([
        { seconds: 0, shown: "0:00" },
        { seconds: 9.9, shown: "0:09" },
        { seconds: 600, shown: "10:00" },
    ])("shows $seconds s as $shown", ({ seconds, shown }) => {
        expect(formatSearchTime(seconds)).toBe(shown);
    });

    it("says why a search ended, with a sentence for a reason the platform adds later", () => {
        expect(describeSearchEnd("timed-out")).toMatch(/No match found/);
        expect(describeSearchEnd("member-missed")).toMatch(
            /Not enough players/,
        );
        expect(describeSearchEnd("a-new-reason")).toMatch(/search stopped/);
    });

    it("says a search a party change ended stopped for it, whoever left or came", () => {
        expect(describeSearchEnd("group-changed")).toBe(
            "The search stopped: the party changed.",
        );
    });

    it("says a search the list lost track of can be picked up, since its ticket may still live", () => {
        expect(describeSearchEnd(searchDropped)).toBe(
            "Lost track of the search. Press Quick Play to pick it up.",
        );
        expect(describeSearchEnd(searchDropped, "Play Ranked")).toBe(
            "Lost track of the search. Press Play Ranked to pick it up.",
        );
    });

    it("shows placement progress or a placed tier, and the rating change with a sign", () => {
        expect(menuWords.rating(null)).toBe("Rating unavailable");
        expect(menuWords.rating({ ordinal: 0, matchesPlayed: 0 })).toBe(
            "Placements 0/5",
        );
        expect(menuWords.rating({ ordinal: 17.26, matchesPlayed: 5 })).toBe(
            "Gold III",
        );
        expect(menuWords.ratingChange(1.44)).toBe("Rating +1.4");
        expect(menuWords.ratingChange(-0.96)).toBe("Rating −1.0");
    });

    it("says how the rated result stands on the way home: updating, its change, or unconfirmed", () => {
        expect(describeRating(ReportState.None, 1.4)).toBeNull();
        expect(describeRating(ReportState.Pending, null)).toBe(
            menuWords.ratingPending,
        );
        expect(describeRating(ReportState.Settled, 1.44)).toBe("Rating +1.4");
        expect(describeRating(ReportState.Settled, null)).toBeNull();
        expect(describeRating(ReportState.Failed, null)).toBe(
            menuWords.ratingFailed,
        );
    });

    it("says a match a side left was won by forfeit", () => {
        expect(menuWords.lastMatch("Blue", 0, 0, true)).toBe(
            "Last match: Blue won 0 : 0 by forfeit",
        );
        expect(menuWords.lastMatch("Blue", 5, 7)).toBe(
            "Last match: Blue won 5 : 7",
        );
    });
});

describe("readScreen", () => {
    it.each([
        { view: LobbyView.Menu, screen: MenuScreen.Menu },
        { view: LobbyView.Practice, screen: MenuScreen.Practice },
        { view: LobbyView.PrivateSetup, screen: MenuScreen.PrivateSetup },
        { view: LobbyView.Match, screen: MenuScreen.None },
    ])("shows $screen for the lobby's $view", ({ view, screen }) => {
        expect(
            readScreen({
                view,
                phase: undefined,
                isInPlace: false,
                isLeaving: false,
                hasHomeRequest: false,
            }),
        ).toBe(screen);
    });

    it.each([
        {
            phase: MatchRoomPhase.Assembling,
            hasHomeRequest: false,
            screen: MenuScreen.Assembling,
        },
        {
            phase: MatchRoomPhase.Playing,
            hasHomeRequest: false,
            screen: MenuScreen.None,
        },
        {
            phase: MatchRoomPhase.Home,
            hasHomeRequest: true,
            screen: MenuScreen.GoingHome,
        },
    ])(
        "shows $screen in a match room $phase",
        ({ phase, hasHomeRequest, screen }) => {
            expect(
                readScreen({
                    view: undefined,
                    phase,
                    isInPlace: false,
                    isLeaving: false,
                    hasHomeRequest,
                }),
            ).toBe(screen);
        },
    );

    it("keeps the way-home menu off a player staying at the results", () => {
        expect(
            readScreen({
                view: undefined,
                phase: MatchRoomPhase.Home,
                isInPlace: false,
                isLeaving: false,
                hasHomeRequest: false,
            }),
        ).toBe(MenuScreen.None);
        expect(
            readScreen({
                view: undefined,
                phase: MatchRoomPhase.Home,
                isInPlace: false,
                isLeaving: false,
                hasHomeRequest: true,
            }),
        ).toBe(MenuScreen.GoingHome);
    });

    it("shows nothing over the lobby's own match", () => {
        expect(
            readScreen({
                view: LobbyView.Match,
                phase: MatchRoomPhase.Playing,
                isInPlace: true,
                isLeaving: false,
                hasHomeRequest: false,
            }),
        ).toBe(MenuScreen.None);
    });

    it("shows the way home to a player who left while the match room assembles", () => {
        expect(
            readScreen({
                view: undefined,
                phase: MatchRoomPhase.Assembling,
                isInPlace: false,
                isLeaving: true,
                hasHomeRequest: true,
            }),
        ).toBe(MenuScreen.GoingHome);
    });

    it("shows the way home to a player who left a match still playing", () => {
        expect(
            readScreen({
                view: undefined,
                phase: MatchRoomPhase.Playing,
                isInPlace: false,
                isLeaving: true,
                hasHomeRequest: true,
            }),
        ).toBe(MenuScreen.GoingHome);
    });
});

describe("readDrillResetNote", () => {
    const pressed = { resetBy: "bo", myId: "ada", resetAt: 10, now: 11 };
    it.each([
        ["another player's press of a moment ago", {}, true],
        ["no press yet", { resetBy: "" }, false],
        ["this player's own press", { myId: "bo" }, false],
        ["a press older than the note's while", { now: 13 }, false],
        ["a press just inside that while", { now: 12.9 }, true],
    ])("names the presser for %s", (_, change, isNamed) => {
        expect(readDrillResetNote({ ...pressed, ...change })).toBe(isNamed);
    });
});

describe("readLeaveDetail", () => {
    const playing = {
        phase: MatchRoomPhase.Playing,
        isInPlace: false,
        isLeader: false,
        isRanked: false,
        isPrivate: false,
        isCancelled: false,
        isLeaving: false,
        hasResult: false,
        partySize: 2,
    };

    it("offers no leave from a match the platform cancelled before it started, which sends everyone back itself", () => {
        expect(
            readLeaveDetail({
                ...playing,
                phase: MatchRoomPhase.Assembling,
                isRanked: true,
                isCancelled: true,
            }),
        ).toBeNull();
    });

    it("says a private match's leave takes the player back to the lobby, never that a bot takes the seat", () => {
        expect(readLeaveDetail({ ...playing, isPrivate: true })).toBe(
            menuWords.leavePrivate,
        );
        expect(menuWords.leavePrivate).not.toBe(menuWords.leaveCasual);
    });

    it("says a bot takes a Casual seat, and a Ranked leave counts as a loss", () => {
        expect(readLeaveDetail(playing)).toBe(menuWords.leaveCasual);
        expect(readLeaveDetail({ ...playing, isRanked: true })).toBe(
            menuWords.leaveRanked,
        );
    });

    it("offers the lobby's own match's leave to the leader alone, for the party", () => {
        expect(
            readLeaveDetail({ ...playing, isInPlace: true, isLeader: true }),
        ).toBe(menuWords.leaveInPlace);
        expect(readLeaveDetail({ ...playing, isInPlace: true })).toBeNull();
    });

    it("tells a leader alone on the lobby's own court that leaving ends the match, with no party named", () => {
        expect(
            readLeaveDetail({
                ...playing,
                isInPlace: true,
                isLeader: true,
                partySize: 1,
            }),
        ).toBe(menuWords.leaveInPlaceAlone);
        expect(menuWords.leaveInPlaceAlone).toBe("Ends the match.");
    });

    it("offers a queue match's leave while its room assembles, saying what it costs there", () => {
        const assembling = { ...playing, phase: MatchRoomPhase.Assembling };
        expect(readLeaveDetail(assembling)).toBe(menuWords.leaveCasual);
        //  A Ranked match short of players is cancelled with no loss, so
        //  the loss is promised only where the match starts.
        expect(readLeaveDetail({ ...assembling, isRanked: true })).toBe(
            menuWords.leaveRankedAssembling,
        );
        expect(menuWords.leaveRankedAssembling).not.toBe(menuWords.leaveRanked);
        expect(readLeaveDetail({ ...assembling, isLeaving: true })).toBeNull();
    });

    it("offers no leave before the lobby's own match plays, after a match, or once the player left", () => {
        expect(
            readLeaveDetail({
                ...playing,
                phase: MatchRoomPhase.Assembling,
                isInPlace: true,
                isLeader: true,
            }),
        ).toBeNull();
        expect(
            readLeaveDetail({ ...playing, phase: MatchRoomPhase.Home }),
        ).toBeNull();
        expect(readLeaveDetail({ ...playing, phase: undefined })).toBeNull();
        expect(readLeaveDetail({ ...playing, isLeaving: true })).toBeNull();
        //  The result shows and its rating is on its way: the way home
        //  waits for it.
        expect(readLeaveDetail({ ...playing, hasResult: true })).toBeNull();
    });
});

describe("findLeftEarly", () => {
    const started = [
        { id: "a", name: "Ada" },
        { id: "b", name: "Bo" },
    ];

    it("names nobody where everyone stayed", () => {
        expect(findLeftEarly(started, new Set(["a", "b"]))).toEqual([]);
    });

    it("names who is gone, in the order they started", () => {
        expect(findLeftEarly(started, new Set(["a"]))).toEqual([
            { id: "b", name: "Bo" },
        ]);
    });
});
