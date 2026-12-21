// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import { WorldProvider, type Entity } from "@spawnite/engine";
import { PathTrait, findQueuedWalk, sendCommand } from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { writePredictedForTest } from "@spawnite/engine/testing";
import { findWalkSpot } from "../../src/controls/tutorials";
import { WalkTutorialTarget } from "../../src/hud/WalkTutorialTarget";
import { join, openIsland, step } from "../island";

const seat = vi.hoisted(() => ({ player: undefined as Entity | undefined }));
vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    usePlayer: () => seat.player,
}));
vi.mock("@spawnite/engine/tutorials", async (original) => ({
    ...(await original<typeof import("@spawnite/engine/tutorials")>()),
    TutorialTarget: () => <span>Walk</span>,
}));
afterEach(() => {
    cleanup();
    seat.player = undefined;
});

it("retires the cue before arrival from queue through path and brings it back on a stop", async () => {
    const { world } = await openIsland();
    const { player, character } = join(world);
    seat.player = player;
    step(world);
    const to = new Vector3(...findWalkSpot(world, player)!);
    const cue = () => (
        <WorldProvider world={world}>
            <WalkTutorialTarget />
        </WorldProvider>
    );
    const { rerender } = render(cue());
    expect(screen.queryByText("Walk")).not.toBeNull();
    void sendCommand(
        world,
        characters.commands.walk,
        { to },
        { entity: character },
    );
    expect(findQueuedWalk(world, character)?.to).toEqual(to);
    rerender(cue());
    expect(screen.queryByText("Walk")).toBeNull();
    step(world);
    expect(findQueuedWalk(world, character)).toBeNull();
    writePredictedForTest(character, PathTrait, {
        destination: to,
        corners: [to.clone()],
    });
    rerender(cue());
    expect(screen.queryByText("Walk")).toBeNull();
    writePredictedForTest(character, PathTrait, { corners: [] });
    rerender(cue());
    expect(screen.queryByText("Walk")).not.toBeNull();
});
