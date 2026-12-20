// @vitest-environment node
import { it } from "@spawnite/engine/testing";
import { describe, expect } from "vitest";
import {
    createLobbyCameraHold,
    placeLobbyCamera,
    readPageHome,
} from "../../../src/views/camera/lobbyCamera";
import { createLobbyShot } from "../../../src/views/camera/lobbyShot";
import {
    homeStage,
    readStageInvite,
    readStageMatrix,
} from "../../../src/views/lobby/lobbyStage";
import { LobbyTrait, LobbyView } from "../../../src/lobby/lobby";

//  A player who left a private match the lobby still plays sees Home with
//  no car: the stage's shot frames the beach for that page all the same,
//  and the cars stay on the court.

describe("placeLobbyCamera for a private match's leaver", () => {
    const lens = {
        frameHeight: 1080,
        deltaSeconds: 1 / 60,
        seconds: 0,
        isStill: false,
    };

    it("frames the stage, leaving the cars on the court", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        const hold = createLobbyCameraHold();
        const out = createLobbyShot();
        expect(
            placeLobbyCamera(world, hold, { ...lens, isLeaverHome: true }, out),
        ).toBe(true);
        expect(out.target.distanceTo(homeStage.target)).toBeLessThan(5);
        expect(readStageInvite(world, 1, 16 / 9)).toBeNull();
    });

    it("shows nothing off Home for a player who stayed", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        const hold = createLobbyCameraHold();
        expect(
            placeLobbyCamera(
                world,
                hold,
                { ...lens, isLeaverHome: false },
                createLobbyShot(),
            ),
        ).toBe(false);
        expect(hold.isShown).toBe(false);
    });
});

describe("the stage's shot under Reduced motion", () => {
    it("cuts to the shot with no reveal and holds it with no drift", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        world.spawn(LobbyTrait({ view: LobbyView.Menu }));
        const hold = createLobbyCameraHold();
        const out = createLobbyShot();
        const still = {
            frameHeight: 1080,
            deltaSeconds: 1 / 60,
            isLeaverHome: false,
            isStill: true,
        };
        for (const seconds of [0, 4.2, 9.7]) {
            placeLobbyCamera(world, hold, { ...still, seconds }, out);
            expect(out.eye.distanceTo(homeStage.eye)).toBeLessThan(1e-6);
            expect(out.target.distanceTo(homeStage.target)).toBeLessThan(1e-6);
        }
    });
});

describe("the stage's gate", () => {
    it("reads the home from the page's world on each frame, whatever the camera last framed", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld();
        const home = world.spawn(LobbyTrait({ view: LobbyView.Menu }));
        //  Invite stands on the second slot while the player stands alone.
        expect(readStageInvite(world, 1, 16 / 9)).toBe(homeStage.lineups[1][1]);

        //  The private setup takes the camera before the home's branch.
        home.destroy();
        world.spawn(LobbyTrait({ view: LobbyView.PrivateSetup }));
        expect(readStageInvite(world, 2, 16 / 9)).toBeNull();
        expect(readStageMatrix(world, home, 2, 16 / 9)).toBeNull();
    });
});

describe("readPageHome", () => {
    it.for([
        {
            who: "a player on the lobby's home",
            view: LobbyView.Menu,
            isLeaverHome: false,
            home: { isHome: true, isEndShown: true },
        },
        {
            who: "a player who left the private match the lobby still plays",
            view: LobbyView.Match,
            isLeaverHome: true,
            home: { isHome: true, isEndShown: false },
        },
        {
            who: "a player in the private match, and the leader who left it, who reads its results",
            view: LobbyView.Match,
            isLeaverHome: false,
            home: { isHome: false, isEndShown: true },
        },
    ])(
        "gives $who the home and the end shot as the page shows them",
        ({ view, isLeaverHome, home }, { createTestWorld }) => {
            const { world } = createTestWorld();
            world.spawn(LobbyTrait({ view }));
            expect(readPageHome(world, isLeaverHome)).toEqual(home);
        },
    );
});
