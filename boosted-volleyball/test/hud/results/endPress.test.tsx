// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { WorldProvider } from "@spawnite/engine";
import { createGameWorld, readLocalPlayer } from "@spawnite/engine/core";
import { addPlayer, addTraitForTest } from "@spawnite/engine/testing";
import { holdKey } from "@spawnite/engine/testing/page";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CarTrait } from "../../../src/car/car";
import { game } from "../../../src/game";
import { MatchEnd } from "../../../src/hud/MatchEnd";
import { ArrivalTrait } from "../../../src/lobby/matchRoom";
import { PartyReturn } from "../../../src/lobby/partyLeader";
import { ResultsView } from "../../../src/hud/results/ResultsBoard";
import { readRankCard } from "../../../src/hud/results/rankCard";
import {
    MatchPhase,
    MatchTrait,
    RefereeTrait,
} from "../../../src/rules/matchState";
import { ReportState } from "../../../src/rules/result";
import { Side, SideTrait } from "../../../src/rules/sides";
import { isEndSkipped } from "../../../src/views/effects/endLineUp";

const clock = vi.hoisted(() => ({ seconds: 0 }));
vi.mock("@spawnite/engine/core", async (original) => ({
    ...(await original<typeof import("@spawnite/engine/core")>()),
    readGameSeconds: () => clock.seconds,
    readLocalPlayer: vi.fn(),
}));
vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
    useFreeCursor: () => undefined,
}));
vi.mock("@spawnite/engine/matches", async (original) => ({
    ...(await original<typeof import("@spawnite/engine/matches")>()),
    useMatchResultsActions: () => ({ playAgain: null, backToLobby: null }),
}));

let world: ReturnType<typeof createGameWorld>;
const score = { winner: Side.Orange, orange: 7, blue: 5 };
beforeEach(() => {
    clock.seconds = 0;
    world = createGameWorld(game);
    world.spawn(
        RefereeTrait,
        MatchTrait({ phase: MatchPhase.Over, lineUpAtSeconds: 0, ...score }),
    );
});
afterEach(() => {
    cleanup();
    vi.mocked(readLocalPlayer).mockReset();
    world.destroy();
});

function Court({ children }: { children: ReactNode }) {
    return <WorldProvider world={world}>{children}</WorldProvider>;
}

/** Mounts the match's end for a player on `side`, past the input hold,
 *  with W still held from the rally. */
function showEnd(side: Side) {
    //  The hold puts the game's key table on, which says whose key each
    //  press is. It reads the game's world alone, and this one has no page.
    holdKey({ world } as Parameters<typeof holdKey>[0], "KeyW");
    const car = world.spawn(CarTrait, SideTrait({ side }));
    vi.mocked(readLocalPlayer).mockReturnValue(
        addPlayer(world, { name: "Jamie", controlled: car }),
    );
    render(
        <>
            <canvas />
            <MatchEnd />
        </>,
        { wrapper: Court },
    );
    clock.seconds = 1.5;
}

const pressPointer = (button: number, pointerType = "mouse") =>
    fireEvent.pointerDown(document.querySelector("canvas")!, {
        button,
        pointerType,
    });
const pressKey = (code: string) => fireEvent.keyDown(window, { code });

/** A fresh press of each of the car's controls by its default binding. */
const carPresses = [
    { name: "boost (left click)", press: () => pressPointer(0) },
    { name: "boost (J)", press: () => pressKey("KeyJ") },
    { name: "jump (right click)", press: () => pressPointer(2) },
    { name: "jump (K)", press: () => pressKey("KeyK") },
    { name: "throttle (W)", press: () => pressKey("KeyW") },
    { name: "steer (D)", press: () => pressKey("KeyD") },
    { name: "lift (Space)", press: () => pressKey("Space") },
    { name: "slide (Shift)", press: () => pressKey("ShiftLeft") },
    { name: "set (F)", press: () => pressKey("KeyF") },
    { name: "ball camera (C)", press: () => pressKey("KeyC") },
];

it.each(carPresses)(
    "leaves the line-up up when a winner presses $name, and skips it for a loser",
    ({ press }) => {
        showEnd(Side.Orange);
        press();
        expect(isEndSkipped(world)).toBe(false);
        cleanup();
        clock.seconds = 0;
        showEnd(Side.Blue);
        press();
        expect(isEndSkipped(world)).toBe(true);
    },
);

it.each([
    { name: "a key the car has no use for", press: () => pressKey("KeyP") },
    { name: "a click the car has no use for", press: () => pressPointer(3) },
    { name: "a tap", press: () => pressPointer(0, "touch") },
])("skips the line-up for a winner on $name", ({ press }) => {
    showEnd(Side.Orange);
    press();
    expect(isEndSkipped(world)).toBe(true);
});

it("skips nothing for a loser on a key still held from the rally", () => {
    showEnd(Side.Blue);
    for (const code of ["Space", "ShiftLeft", "KeyW"])
        fireEvent.keyDown(window, { code, repeat: true });
    expect(isEndSkipped(world)).toBe(false);
});

it("ignores a press during a pending report and accepts the next one without restarting the board clock", () => {
    const board = (resultState: ReportState) => (
        <ResultsView
            className=""
            shade={null}
            headline={{ ...score, mySide: Side.Orange }}
            rankCard={readRankCard({
                isRanked: true,
                resultState,
                rank: {
                    isRatingAvailable: true,
                    ordinal: 16.4,
                    matchesPlayed: 12,
                    change: 1.6,
                },
            })}
            teams={[]}
            footer={{
                isInPlace: false,
                secondsLeft: 30,
                playAgain: null,
                backToLobby: null,
                modeName: "Ranked",
                searchSeconds: 0,
                side: Side.Orange,
            }}
            isSettled={false}
        />
    );
    const { rerender } = render(board(ReportState.Pending), { wrapper: Court });
    clock.seconds = 0.7;
    fireEvent.keyDown(window, { code: "KeyP" });
    fireEvent.keyUp(window, { code: "KeyP" });
    rerender(board(ReportState.Settled));
    screen.getByText("Gold II");
    expect(isEndSkipped(world)).toBe(false);
    fireEvent.keyDown(window, { code: "KeyP" });
    expect(isEndSkipped(world)).toBe(true);
});

it("shows the verdict plate and final score together over the winners", () => {
    const { container } = render(<MatchEnd />, { wrapper: Court });
    expect(container.querySelector(".ss-res-verdict-slab")).not.toBeNull();
    expect(container.querySelector(".ss-res-score")?.textContent).toBe("7 – 5");
});

it("says who takes a member home while the winners still show", () => {
    const member = addPlayer(world, { name: "Jamie" });
    addTraitForTest(member, ArrivalTrait, {
        partyReturn: PartyReturn.TakenAlong,
        partyLeaderName: "Ada",
    });
    vi.mocked(readLocalPlayer).mockReturnValue(member);
    const { container } = render(<MatchEnd />, { wrapper: Court });
    expect(container.querySelector(".ss-res-verdict-slab")).not.toBeNull();
    expect(container.querySelector(".ss-res-actions")).toBeNull();
    screen.getByText("Ada is taking the party back to the lobby.");
});

it("keeps the early skip for a fresh press after the input hold", () => {
    const { rerender, container } = render(<MatchEnd />, { wrapper: Court });
    clock.seconds = 1.29;
    rerender(<MatchEnd />);
    expect(container.querySelector(".ss-res-score")?.textContent).toBe("7 – 5");
    fireEvent.keyDown(window, { code: "KeyP" });
    expect(isEndSkipped(world)).toBe(false);
    clock.seconds = 1.3;
    rerender(<MatchEnd />);
    expect(container.querySelector(".ss-res-score")?.textContent).toBe("7 – 5");
    fireEvent.keyUp(window, { code: "KeyP" });
    expect(isEndSkipped(world)).toBe(false);
    fireEvent.keyDown(window, { code: "KeyP" });
    expect(isEndSkipped(world)).toBe(true);
});
