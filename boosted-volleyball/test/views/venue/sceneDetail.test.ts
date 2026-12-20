// @vitest-environment node
import { it } from "@spawnite/engine/testing";
import { describe, expect } from "vitest";
import { LobbyTrait, LobbyView } from "../../../src/lobby/lobby";
import {
    pickSceneDetail,
    pickSceneWhere,
    pickVenueDress,
    readSceneWhere,
    SceneWhere,
} from "../../../src/views/venue/sceneDetail";
import { VenueScreen } from "../../../src/views/venue/venueScreens";

//  One table for the scene's detail: the lobby spends more on the beach and
//  the sea, and a match keeps the frame it had.

describe("pickSceneDetail", () => {
    const high = { landCells: 120 };
    const low = { landCells: 84 };
    const lobby = { surf: true, photographedSand: true };
    const course = { surf: false, photographedSand: false };
    const match = { surf: false, photographedSand: false };
    it.for([
        {
            isLow: false,
            where: SceneWhere.Lobby,
            detail: { ...lobby, ...high },
        },
        { isLow: true, where: SceneWhere.Lobby, detail: { ...lobby, ...low } },
        {
            isLow: false,
            where: SceneWhere.Course,
            detail: { ...course, ...high },
        },
        {
            isLow: true,
            where: SceneWhere.Course,
            detail: { ...course, ...low },
        },
        {
            isLow: false,
            where: SceneWhere.Match,
            detail: { ...match, ...high },
        },
        { isLow: true, where: SceneWhere.Match, detail: { ...match, ...low } },
    ])("low $isLow in the $where", ({ isLow, where, detail }) => {
        expect(pickSceneDetail({ isLow, where })).toEqual(detail);
    });
});

describe("pickSceneWhere", () => {
    const shared = {
        isPrivateCourt: false,
        isCourseRunning: false,
        isMatchLive: false,
    };
    it.for([
        {
            name: "the shared court under the menu",
            facts: { ...shared, view: LobbyView.Menu },
            where: SceneWhere.Lobby,
        },
        {
            name: "the shared court under a private match's setup",
            facts: { ...shared, view: LobbyView.PrivateSetup },
            where: SceneWhere.Lobby,
        },
        {
            name: "a player's own court under the setup",
            facts: {
                ...shared,
                view: LobbyView.PrivateSetup,
                isPrivateCourt: true,
            },
            where: SceneWhere.Match,
        },
        {
            name: "a live match under the menu's view it left set",
            facts: { ...shared, view: LobbyView.Menu, isMatchLive: true },
            where: SceneWhere.Match,
        },
        {
            name: "a live match under the setup's view",
            facts: {
                ...shared,
                view: LobbyView.PrivateSetup,
                isMatchLive: true,
            },
            where: SceneWhere.Match,
        },
        {
            name: "practice on the shared court",
            facts: { ...shared, view: LobbyView.Practice },
            where: SceneWhere.Match,
        },
        {
            name: "a flight course in practice",
            facts: {
                ...shared,
                view: LobbyView.Practice,
                isCourseRunning: true,
            },
            where: SceneWhere.Course,
        },
        {
            name: "a flight course on a player's own court",
            facts: {
                ...shared,
                view: undefined,
                isPrivateCourt: true,
                isCourseRunning: true,
            },
            where: SceneWhere.Course,
        },
        {
            name: "the lobby's match view",
            facts: { ...shared, view: LobbyView.Match },
            where: SceneWhere.Match,
        },
        {
            name: "a match's own room, with no lobby",
            facts: { ...shared, view: undefined, isMatchLive: true },
            where: SceneWhere.Match,
        },
    ])("$name: $where", ({ facts, where }) => {
        expect(pickSceneWhere(facts)).toBe(where);
    });
});

describe("readSceneWhere", () => {
    it.for([
        { view: LobbyView.Menu, where: SceneWhere.Lobby },
        { view: LobbyView.PrivateSetup, where: SceneWhere.Lobby },
        { view: LobbyView.Practice, where: SceneWhere.Match },
        { view: LobbyView.Match, where: SceneWhere.Match },
    ])("stands in the $where on $view", (row, { createTestWorld }) => {
        const { world } = createTestWorld();
        world.spawn(LobbyTrait({ view: row.view }));
        expect(readSceneWhere(world)).toBe(row.where);
    });

    it("stands in the match in a match's own room, which holds no lobby", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        expect(readSceneWhere(world)).toBe(SceneWhere.Match);
    });
});

describe("pickVenueDress", () => {
    const { Home, Match, Practice, Course } = VenueScreen;
    it.for([
        ["the home", Home, SceneWhere.Lobby, false, Home, true],
        ["a custom match's setup", Match, SceneWhere.Lobby, false, Home, false],
        ["a live match", Match, SceneWhere.Match, false, Match, false],
        ["the home of a leaver", Home, SceneWhere.Lobby, true, Home, false],
        ["practice", Practice, SceneWhere.Match, false, Practice, false],
        ["the course", Course, SceneWhere.Course, false, Course, false],
    ] as const)(
        "dresses %s",
        ([, view, where, isLeaverHome, kit, isParked]) => {
            expect(pickVenueDress(view, where, isLeaverHome)).toEqual({
                kit,
                isParked,
            });
        },
    );
});
