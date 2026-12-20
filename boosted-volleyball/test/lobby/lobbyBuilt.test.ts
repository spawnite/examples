// @vitest-environment node
import { CommandStatus, readTrait, sendCommand } from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it, vi } from "vitest";
import { game } from "../../src/game";
import {
    findLobby,
    lobbies,
    LobbyTrait,
    LobbyView,
} from "../../src/lobby/lobby";
import { Court } from "../../src/scenes/Court";

//  The lobby as a built page runs it: development mode is off before any
//  of the game's modules load, so a gate the build would set reads as it
//  does on `spawnite build --serve`. The rest of the lobby in a room is
//  `lobbyRoom.test.ts`.

vi.hoisted(() => {
    vi.stubEnv("DEV", false);
    vi.stubEnv("PROD", true);
});

const timeout = 120_000;
const link = { latencyMilliseconds: 60, jitterMilliseconds: 10 };

let room: TestRoom | undefined;
afterEach(() => room?.close());

it(
    "plays Play Casual's match on the lobby's own court on a built page served with no platform",
    async () => {
        room = await startTestRoom({ game, scene: Court, seed: 1 });
        const started = room;
        const ada = await started.joinPage({ name: "Ada", link, seed: 1 });
        await started.play(0.5);
        const played = await started.playUntil(
            sendCommand(ada.world, lobbies.commands.playCasual, {}),
        );
        expect(played.status).toBe(CommandStatus.Accepted);
        const readView = () => {
            const lobby = findLobby(started.world);
            return lobby ? readTrait(lobby, LobbyTrait)?.view : undefined;
        };
        for (
            let waited = 0;
            waited < 2 && readView() !== LobbyView.Match;
            waited += 0.25
        )
            await started.play(0.25);
        expect(readView()).toBe(LobbyView.Match);
    },
    timeout,
);
