import { describe, expect, it } from "vitest";
import { LobbyView } from "../../../src/lobby/lobbyRecord";
import {
    groupByScreens,
    isBallScreen,
    pickVenueScreen,
    VenueScreen,
} from "../../../src/views/venue/venueScreens";

describe("pickVenueScreen", () => {
    it("names the home while the lobby shows its menu", () => {
        expect(
            pickVenueScreen({
                view: LobbyView.Menu,
                isPrivateCourt: false,
                isCourseRunning: false,
                isMatchLive: false,
            }),
        ).toBe(VenueScreen.Home);
    });

    it("names the course while a circuit runs in practice", () => {
        expect(
            pickVenueScreen({
                view: LobbyView.Practice,
                isPrivateCourt: false,
                isCourseRunning: true,
                isMatchLive: false,
            }),
        ).toBe(VenueScreen.Course);
    });

    it("names practice for free play and the drills", () => {
        expect(
            pickVenueScreen({
                view: LobbyView.Practice,
                isPrivateCourt: false,
                isCourseRunning: false,
                isMatchLive: false,
            }),
        ).toBe(VenueScreen.Practice);
    });

    it("names the match for a lobby's match, its setup and a world with no lobby", () => {
        for (const view of [LobbyView.Match, LobbyView.PrivateSetup, undefined])
            expect(
                pickVenueScreen({
                    view,
                    isPrivateCourt: false,
                    isCourseRunning: false,
                    isMatchLive: false,
                }),
            ).toBe(VenueScreen.Match);
    });
});

describe("pickVenueScreen on a player's own court", () => {
    it("names practice or the course by what runs there, whatever the lobby's view", () => {
        for (const view of [LobbyView.Menu, LobbyView.Practice])
            for (const [isCourseRunning, screen] of [
                [false, VenueScreen.Practice],
                [true, VenueScreen.Course],
            ] as const)
                expect(
                    pickVenueScreen({
                        view,
                        isPrivateCourt: true,
                        isCourseRunning,
                        isMatchLive: false,
                    }),
                ).toBe(screen);
    });
});

describe("pickVenueScreen with a live match", () => {
    it("names the match whatever the lobby's view, as a match on its court shows", () => {
        for (const view of [LobbyView.Menu, LobbyView.Practice])
            expect(
                pickVenueScreen({
                    view,
                    isPrivateCourt: false,
                    isCourseRunning: false,
                    isMatchLive: true,
                }),
            ).toBe(VenueScreen.Match);
    });
});

describe("groupByScreens", () => {
    const pieces = [
        { name: "palm" },
        { name: "boat", screens: [VenueScreen.Home, VenueScreen.Course] },
        { name: "rock", screens: Object.values(VenueScreen) },
        { name: "skiff", screens: [VenueScreen.Course, VenueScreen.Home] },
        { name: "lamp", screens: [VenueScreen.Match] },
    ];

    it("puts every piece that shows on every screen in the first group", () => {
        const [everywhere] = groupByScreens(pieces);
        expect(everywhere?.screens).toEqual(Object.values(VenueScreen));
        expect(everywhere?.members.map(({ name }) => name)).toEqual([
            "palm",
            "rock",
        ]);
    });

    it("groups the others by the same screens in any order, one group a set", () => {
        const groups = groupByScreens(pieces).slice(1);
        expect(
            groups.map(({ members }) => members.map(({ name }) => name)),
        ).toEqual([["boat", "skiff"], ["lamp"]]);
        expect(groups[0]?.screens).toEqual([
            VenueScreen.Home,
            VenueScreen.Course,
        ]);
    });

    it("keeps an empty first group when no piece shows everywhere", () => {
        const [everywhere, ...rest] = groupByScreens([pieces[4]]);
        expect(everywhere?.members).toEqual([]);
        expect(rest).toHaveLength(1);
    });
});

describe("isBallScreen", () => {
    it("holds a ball in play in the match and practice, not the home or course", () => {
        expect(
            [
                VenueScreen.Home,
                VenueScreen.Course,
                VenueScreen.Practice,
                VenueScreen.Match,
            ].map(isBallScreen),
        ).toEqual([false, false, true, true]);
    });
});
