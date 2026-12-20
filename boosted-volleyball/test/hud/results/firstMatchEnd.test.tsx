// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { usePlayer, WorldProvider } from "@spawnite/engine";
import {
    CommandStatus,
    createGameWorld,
    sendCommand,
    type World,
} from "@spawnite/engine/core";
import { addPlayer } from "@spawnite/engine/testing";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { game } from "../../../src/game";
import { readEndFooter } from "../../../src/hud/endFooter";
import { startFirstBotMatch } from "../../../src/hud/lesson/LessonFinish";
import { useResultsFooter } from "../../../src/hud/MatchEnd";
import { lobbies, LobbyTrait } from "../../../src/lobby/lobby";
import {
    MatchMode,
    MatchRoomTrait,
    newMatchRoom,
    PrivateMatchRefusal,
    PrivateMatchTrait,
} from "../../../src/lobby/matchRoomRecord";
import {
    MatchPhase,
    MatchTrait,
    RefereeTrait,
} from "../../../src/rules/matchState";
import { Side } from "../../../src/rules/sides";

//  The first bot match from the lesson's finish ends with Rematch and Back
//  to lobby alone, and so do its rematches. Any other private match offers
//  Play again and Back to setup. The room's answers are played here by
//  hand.

const party = vi.hoisted(() => ({
    leader: null,
    members: [] as unknown[],
    memberIds: ["ada"],
}));

vi.mock("@spawnite/engine/core", async (original) => ({
    ...(await original<typeof import("@spawnite/engine/core")>()),
    sendCommand: vi.fn(),
}));
vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    usePlayer: vi.fn(),
}));
vi.mock("@spawnite/engine/matches", async (original) => ({
    ...(await original<typeof import("@spawnite/engine/matches")>()),
    useMatchResultsActions: () => ({ playAgain: null, backToLobby: null }),
}));
vi.mock("../../../src/lobby/party", async (original) => ({
    ...(await original<typeof import("../../../src/lobby/party")>()),
    readLobbyParty: () => party,
    useLobbyParty: () => party,
}));

let world: ReturnType<typeof createGameWorld>;
/** Whether the room takes the next start. */
let isStartTaken = true;
/** Whether the start's answer reaches the page before the new epoch. */
let isAnswerFirst = false;
let late: (() => void) | null = null;

beforeEach(() => {
    isStartTaken = true;
    isAnswerFirst = false;
    late = null;
    world = createWorld();
});
afterEach(() => {
    cleanup();
    world.destroy();
});

/** Ada's lobby with a private match whose last contest is over. */
function createWorld() {
    const made = createGameWorld(game);
    const ada = addPlayer(made, { name: "Ada" });
    party.members = [ada];
    vi.mocked(usePlayer).mockReturnValue(ada);
    made.spawn(LobbyTrait({ leader: ada }));
    made.spawn(PrivateMatchTrait);
    made.spawn(
        MatchRoomTrait({
            ...newMatchRoom(),
            mode: MatchMode.Private,
            isInPlace: true,
        }),
    );
    made.spawn(
        RefereeTrait,
        MatchTrait({ phase: MatchPhase.Over, winner: Side.Orange }),
    );
    vi.mocked(sendCommand).mockImplementation((async (
        _world: World,
        command: unknown,
        payload: { expectedEpoch?: number },
    ) => {
        if (command !== lobbies.commands.startPrivateMatch)
            return { status: CommandStatus.Accepted };
        if (!isStartTaken || payload.expectedEpoch !== readEpoch())
            return {
                status: CommandStatus.Refused,
                reason: PrivateMatchRefusal.Busy,
            };
        if (isAnswerFirst) late = moveEpoch;
        else moveEpoch();
        return { status: CommandStatus.Accepted };
        //  The room's answer stands in for every command's own type.
    }) as unknown as typeof sendCommand);
    return made;
}

function readPrivate() {
    const record = world.queryFirst(PrivateMatchTrait);
    const kept = record?.get(PrivateMatchTrait);
    if (!record || !kept) throw new Error("No private match.");
    return { record, kept };
}

function readEpoch() {
    return readPrivate().kept.contestEpoch;
}

/** Every accepted start, and every close, moves the contest on by one. */
function moveEpoch() {
    const { record, kept } = readPrivate();
    record.set(PrivateMatchTrait, {
        ...kept,
        contestEpoch: kept.contestEpoch + 1,
    });
}

function openResults() {
    const { result, rerender } = renderHook(() => useResultsFooter(), {
        wrapper: ({ children }: { children: ReactNode }) => (
            <WorldProvider world={world}>{children}</WorldProvider>
        ),
    });
    const readButtons = () => {
        rerender();
        return readEndFooter(result.current).buttons;
    };
    return {
        readLabels: () => readButtons().map(({ label }) => label),
        pressRematch: () =>
            act(async () => {
                readButtons()[0]?.press?.();
            }),
    };
}

const firstMatch = ["Rematch", "Back to lobby"];
const custom = ["Play again", "Back to setup", "Back to lobby"];

it("offers Rematch and Back to lobby alone at the first bot match's end, its rematches and a refused one", async () => {
    await startFirstBotMatch(world);
    const { readLabels, pressRematch } = openResults();
    expect(readLabels()).toEqual(firstMatch);
    isStartTaken = false;
    await pressRematch();
    expect(readEpoch()).toBe(1);
    expect(readLabels()).toEqual(firstMatch);
    isStartTaken = true;
    await pressRematch();
    expect(readEpoch()).toBe(2);
    expect(readLabels()).toEqual(firstMatch);
    //  The room's yes can reach the page before its new epoch.
    isAnswerFirst = true;
    await pressRematch();
    expect(readLabels()).toEqual(firstMatch);
    act(() => late?.());
    expect(readEpoch()).toBe(3);
    expect(readLabels()).toEqual(firstMatch);
});

it("keeps Back to setup for a custom match, after the first match and after a first match the room refused", async () => {
    //  The room refused the start, and the player starts the setup's own.
    isStartTaken = false;
    await startFirstBotMatch(world);
    moveEpoch();
    const { readLabels, pressRematch } = openResults();
    expect(readLabels()).toEqual(custom);
    isStartTaken = true;
    await pressRematch();
    expect(readLabels()).toEqual(custom);
    //  The first match, closed, then a custom one.
    await startFirstBotMatch(world);
    expect(readLabels()).toEqual(firstMatch);
    moveEpoch();
    moveEpoch();
    expect(readLabels()).toEqual(custom);
    await pressRematch();
    expect(readLabels()).toEqual(custom);
});

it("keeps Back to setup in another lobby at the same epoch", async () => {
    await startFirstBotMatch(world);
    world.destroy();
    world = createWorld();
    moveEpoch();
    expect(openResults().readLabels()).toEqual(custom);
});
