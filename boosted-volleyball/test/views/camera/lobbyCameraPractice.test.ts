// @vitest-environment node
import { it } from "@spawnite/engine/testing";
import { afterEach, describe, expect } from "vitest";
import { HomePage, useHomePage } from "../../../src/lobby/homePage";
import { RailTab, useRailTab } from "../../../src/lobby/homeRail";
import { LobbyTrait, LobbyView } from "../../../src/lobby/lobby";
import {
    createLobbyCameraHold,
    placeLobbyCamera,
} from "../../../src/views/camera/lobbyCamera";
import { createLobbyShot } from "../../../src/views/camera/lobbyShot";

const frame = 1 / 60;

function readSettled(world: Parameters<typeof placeLobbyCamera>[0]) {
    const shot = createLobbyShot();
    placeLobbyCamera(
        world,
        createLobbyCameraHold(),
        {
            frameHeight: 1080,
            deltaSeconds: frame,
            isLeaverHome: false,
            isStill: false,
        },
        shot,
    );
    return shot;
}

describe("the lobby camera between Home and Practice", () => {
    afterEach(() => {
        useRailTab.getState().setTab(RailTab.Home);
        useHomePage.getState().setPage(HomePage.Modes);
    });

    it("eases into Practice and back without jumping on a reversal", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        world.spawn(LobbyTrait({ view: LobbyView.Menu }));
        const hold = createLobbyCameraHold();
        const out = createLobbyShot();
        const step = () => {
            placeLobbyCamera(
                world,
                hold,
                {
                    frameHeight: 1080,
                    deltaSeconds: frame,
                    isLeaverHome: false,
                    isStill: false,
                },
                out,
            );
        };
        const expectAt = (page: HomePage) => {
            const settled = readSettled(world);
            expect(useHomePage.getState().page).toBe(page);
            expect(out).toEqual(settled);
        };
        useHomePage.getState().setPage(HomePage.Modes);
        for (let index = 0; index < 120; index++) step();
        expectAt(HomePage.Modes);
        const homeX = out.eye.x;
        useHomePage.getState().setPage(HomePage.Training);
        step();
        const awayX = readSettled(world).eye.x;
        expect(homeX - awayX).toBeGreaterThan(1);
        expect(Math.abs(out.eye.x - homeX)).toBeLessThan(0.03);
        for (let index = 1; index < 15; index++) step();
        expect(out.eye.x).toBeCloseTo((homeX + awayX) / 2, 1);
        const middle = out.eye.x;
        useHomePage.getState().setPage(HomePage.Modes);
        step();
        expect(out.eye.x).toBeGreaterThan(middle);
        expect(out.eye.x - middle).toBeLessThan(0.14);
        useHomePage.getState().setPage(HomePage.Training);
        for (let index = 0; index < 18; index++) step();
        expectAt(HomePage.Training);
        useHomePage.getState().setPage(HomePage.Modes);
        step();
        expect(Math.abs(out.eye.x - awayX)).toBeLessThan(0.04);
        for (let index = 1; index < 31; index++) step();
        expectAt(HomePage.Modes);
    });

    it("keeps the Home shot when another tab leaves Practice", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        world.spawn(LobbyTrait({ view: LobbyView.Menu }));
        const hold = createLobbyCameraHold();
        const out = createLobbyShot();
        const lens = {
            frameHeight: 1080,
            deltaSeconds: frame,
            isLeaverHome: false,
            isStill: false,
        };
        useHomePage.getState().setPage(HomePage.Training);
        for (let index = 0; index < 60; index++)
            placeLobbyCamera(world, hold, lens, out);
        useRailTab.getState().setTab(RailTab.Rank);
        placeLobbyCamera(world, hold, lens, out);
        for (let index = 0; index < 30; index++)
            placeLobbyCamera(world, hold, lens, out);
        const home = readSettled(world);
        expect(out).toEqual(home);
    });
});
