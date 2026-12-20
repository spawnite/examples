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

// Keep the idle drift separate from the half-second move between menus.

const frame = 1 / 60;

/** The settled shot of the page open now, at `seconds` into its drift. */
function readSettled(
    world: Parameters<typeof placeLobbyCamera>[0],
    seconds: number,
) {
    const shot = createLobbyShot();
    placeLobbyCamera(
        world,
        createLobbyCameraHold(),
        {
            frameHeight: 1080,
            deltaSeconds: frame,
            isLeaverHome: false,
            isStill: false,
            seconds,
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
        let seconds = 0;
        const step = () => {
            seconds += frame;
            placeLobbyCamera(
                world,
                hold,
                {
                    frameHeight: 1080,
                    deltaSeconds: frame,
                    isLeaverHome: false,
                    isStill: false,
                    seconds,
                },
                out,
            );
        };
        const expectAt = (page: HomePage) => {
            const settled = readSettled(world, seconds);
            expect(useHomePage.getState().page).toBe(page);
            //  The eased camera trails its own idle drift by a few mm.
            expect(out.eye.distanceTo(settled.eye)).toBeLessThan(0.01);
            expect(out.target.distanceTo(settled.target)).toBeLessThan(0.01);
        };
        useHomePage.getState().setPage(HomePage.Modes);
        for (let index = 0; index < 120; index++) step();
        expectAt(HomePage.Modes);
        const homeX = out.eye.x;
        useHomePage.getState().setPage(HomePage.Training);
        step();
        const awayX = readSettled(world, seconds).eye.x;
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
            seconds: 0,
        };
        useHomePage.getState().setPage(HomePage.Training);
        for (let index = 0; index < 60; index++)
            placeLobbyCamera(world, hold, lens, out);
        useRailTab.getState().setTab(RailTab.Rank);
        placeLobbyCamera(world, hold, lens, out);
        for (let index = 0; index < 30; index++)
            placeLobbyCamera(world, hold, lens, out);
        const home = readSettled(world, 0);
        expect(out.eye.distanceTo(home.eye)).toBeLessThan(1e-3);
        expect(out.target.distanceTo(home.target)).toBeLessThan(1e-3);
    });
});
