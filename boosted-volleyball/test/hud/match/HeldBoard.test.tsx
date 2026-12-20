// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { WorldProvider } from "@spawnite/engine";
import { createGameWorld } from "@spawnite/engine/core";
import { holdKey, releaseKey } from "@spawnite/engine/testing/page";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { game } from "../../../src/game";
import { HeldBoard } from "../../../src/hud/match/HeldBoard";
import {
    MatchPhase,
    MatchTrait,
    RefereeTrait,
} from "../../../src/rules/matchState";
import { Side } from "../../../src/rules/sides";
import { MatchStatsTrait } from "../../../src/rules/stats";

//  The scoreboard on a held Tab during a match, as Rocket League's: drawn
//  while the key is down with each player's live counts and the score,
//  gone on its release.

vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

let world: ReturnType<typeof createGameWorld>;
beforeEach(() => {
    world = createGameWorld(game);
    world.spawn(
        RefereeTrait,
        MatchTrait({ phase: MatchPhase.Playing, orange: 3, blue: 2 }),
        MatchStatsTrait({
            ids: ["bot:orange:0", "bot:blue:0"],
            names: ["Bot Ada", "Bot Cy"],
            sides: [Side.Orange, Side.Blue],
            isBots: [true, true],
            points: [3, 2],
            aces: [1, 0],
            smashes: [2, 1],
            blocks: [0, 4],
            sets: [0, 0],
        }),
    );
});
afterEach(() => {
    cleanup();
    world.destroy();
});

function Court({ children }: { children: ReactNode }) {
    return <WorldProvider world={world}>{children}</WorldProvider>;
}

it("draws the board only while Tab is held", () => {
    render(<HeldBoard />, { wrapper: Court });
    expect(screen.queryByText("Bot Ada")).toBeNull();
    act(() => holdKey({ world } as Parameters<typeof holdKey>[0], "Tab"));
    expect(screen.getByText("Bot Ada")).toBeTruthy();
    expect(screen.getByText("Bot Cy")).toBeTruthy();
    expect(screen.getByText("Orange · 3")).toBeTruthy();
    expect(screen.getByText("Blue · 2")).toBeTruthy();
    act(() => releaseKey({ world } as Parameters<typeof releaseKey>[0], "Tab"));
    expect(screen.queryByText("Bot Ada")).toBeNull();
});
