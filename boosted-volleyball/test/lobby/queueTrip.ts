import { act, cleanup, render, renderHook } from "@testing-library/react/pure";
import { WorldProvider } from "@spawnite/engine";
import {
    useMatchResultsActions,
    type MatchResultsActions,
} from "@spawnite/engine/matches";
import {
    CommandStatus,
    readGameSeconds,
    readTickets,
    readTrait,
    requirePlayerId,
    requireRoomId,
    sendCommand,
    setTrait,
    type Plugin,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestQueue,
    type TestRoom,
} from "@spawnite/room/testing";
import globalJsdom from "global-jsdom";
import { createElement } from "react";
import { expect } from "vitest";
import { game } from "../../src/game";
import { useIsEndShown, useResultsFooter } from "../../src/hud/MatchEnd";
import { EndActions } from "../../src/hud/results/EndActions";
import {
    findLobby,
    lobbies,
    LobbyTrait,
    SearchState,
} from "../../src/lobby/lobby";
import { findMatchRoom, MatchRoomTrait } from "../../src/lobby/matchRoom";
import { findMatchEntity, MatchPhase, MatchTrait } from "../../src/rules/match";
import { Side } from "../../src/rules/sides";
import { Court } from "../../src/scenes/Court";
import { findTuningEntity, TuningTrait } from "../../src/tuning/tuning";

//  The trip through the queue as the network tests drive it: lobbies, a
//  match room, a search from a page, and the results' real page actions.

export const link = { latencyMilliseconds: 60, jitterMilliseconds: 10 };

const rooms: TestRoom[] = [];

/** Closes every room the test opened, the last first. */
export async function closeRooms() {
    for (const room of rooms.splice(0).reverse()) await room.close();
}

/** A lobby owned by `owner`, on the trip's queue. */
export async function openLobby(queue: TestQueue, owner: string, seed: number) {
    const room = await startTestRoom({
        game,
        scene: Court,
        queue,
        kind: "lobby",
        roomId: requireRoomId(`lobby-${owner}`),
        privateRoom: { leaderPlayerId: requirePlayerId(owner) },
        seed,
    });
    rooms.push(room);
    return room;
}

/** The match room the queue sends groups to. */
export async function openMatch(
    queue: TestQueue,
    testPlugins: readonly Plugin[] = [],
) {
    const room = await startTestRoom({
        game,
        scene: Court,
        queue,
        kind: "match",
        matchRoom: true,
        testPlugins,
        roomId: requireRoomId("match"),
        seed: 9,
    });
    rooms.push(room);
    return room;
}

/** The lobby's record on `room`. */
export function readLobby(room: TestRoom) {
    const entity = findLobby(room.world);
    return entity && readTrait(entity, LobbyTrait);
}

/** The match room's record on `room`. */
export function readRoom(room: TestRoom) {
    const entity = findMatchRoom(room.world);
    return entity && readTrait(entity, MatchRoomTrait);
}

/** Presses Play Casual, or Play Ranked where `isRanked`, for `room`'s
 *  party from `leader`'s page, and answers the ticket's id once the lobby
 *  reads it searching. */
export async function searchFrom(
    room: TestRoom,
    leader: { world: TestRoom["world"] },
    { isRanked = false } = {},
) {
    const { playCasual, playRanked } = lobbies.commands;
    const played = await room.playUntil(
        sendCommand(leader.world, isRanked ? playRanked : playCasual, {}),
    );
    expect(played.status).toBe(CommandStatus.Accepted);
    await room.playUntil(
        () => readLobby(room)?.search === SearchState.Searching,
    );
    const [ticket] = await room.runAuthoritativeSystem(readTickets);
    if (!ticket) throw new Error("The queue showed no ticket.");
    return ticket.id;
}

/** Reads or presses the real page hook, keeping the DOM mounted until
 *  the room answers the command. */
export async function withResultActions(
    page: TestPage,
    read: (actions: MatchResultsActions) => void,
    settle: () => Promise<void>,
) {
    const restore = globalJsdom();
    try {
        const hook = renderHook(useMatchResultsActions, {
            wrapper: ({ children }) =>
                createElement(WorldProvider, { world: page.world }, children),
        });
        act(() => read(hook.result.current));
        // The command is answered while the page still has its DOM. Do
        // not wrap the room clock in act: its own scene flushes React.
        await settle();
    } finally {
        try {
            cleanup();
        } finally {
            restore();
        }
    }
}

/** Presses Back to lobby on the actual player's page. */
export async function pressResultHome(room: TestRoom, page: TestPage) {
    await room.play(0.5);
    await withResultActions(
        page,
        ({ backToLobby }) => {
            expect(backToLobby?.isEnabled).toBe(true);
            backToLobby?.press();
        },
        () => room.play(0.75),
    );
}

/** The results as the player's actual page draws them: whether the match
 *  end shows at all, by the gate MatchEnd itself reads, then the top
 *  status's line and Cancel, the countdown, the line under the buttons and
 *  the buttons. The
 *  HUD's layer needs the screen only `<Game>` mounts, so the footer draws
 *  here in place. */
export function readPageFooter(page: TestPage) {
    const restore = globalJsdom();
    try {
        let isShown = false;
        const { container } = render(
            createElement(
                WorldProvider,
                { world: page.world },
                createElement(() => {
                    isShown = useIsEndShown();
                    return createElement(EndActions, useResultsFooter());
                }),
            ),
        );
        const search = container.querySelector(".ss-strip");
        const cancel = search?.querySelector("button");
        return {
            isShown,
            searchLine:
                search?.querySelector(".ss-strip-head")?.textContent ?? null,
            canCancel: cancel ? !cancel.disabled : null,
            countdown:
                container.querySelector(".ss-res-countdown")?.textContent ||
                null,
            status:
                container.querySelector(".ss-res-note")?.textContent || null,
            buttons: Array.from(
                container.querySelectorAll<HTMLButtonElement>(
                    ".ss-res-buttons button",
                ),
                (button) =>
                    [
                        button.querySelector(".ss-k-label, .ss-k-main-label")
                            ?.textContent,
                        !button.disabled,
                    ] as const,
            ),
        };
    } finally {
        try {
            cleanup();
        } finally {
            restore();
        }
    }
}

/** Places the match at the results without simulating the deciding rally. */
export async function showResults(
    match: TestRoom,
    { resultSeconds = 30, celebrationSeconds = 1 } = {},
) {
    await match.runAuthoritativeSystem((step) => {
        const tuning = findTuningEntity(step.world);
        const entity = findMatchEntity(step.world);
        if (!tuning || !entity) throw new Error("No match or tuning.");
        setTrait(step, tuning, TuningTrait, {
            celebrationSeconds,
            resultSeconds,
        });
        setTrait(step, entity, MatchTrait, {
            phase: MatchPhase.Over,
            winner: Side.Orange,
            orange: 9,
            blue: 8,
            phaseAtSeconds: readGameSeconds(step),
        });
    });
    await match.play(0.5);
}
