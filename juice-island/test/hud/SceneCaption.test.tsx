// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import {
    readUnixSeconds,
    requireAuthority,
    stepWorld,
    useMenu,
    WorldProvider,
    type PlayerEntity,
} from "@spawnite/engine";
import { setUnixSeconds } from "@spawnite/engine/testing";
import { completeTutorial, resetTutorials } from "@spawnite/engine/tutorials";
import {
    IslandCaption,
    LobbyCaption,
    lobbyCaptionLine,
    useEndLobbyCaption,
} from "../../src/hud/SceneCaption";
import { StrictMode } from "react";
import {
    islandIntroTutorial,
    lobbyIntroTutorial,
} from "../../src/controls/tutorials";
import { Sheet, useHud } from "../../src/hud/hudStore";
import { join, openBareIsland } from "../island";

// A player without an opening goal still sees the introduction.

const held = vi.hoisted(() => ({
    player: undefined as PlayerEntity | undefined,
    complete: vi.fn(),
}));
vi.mock("@spawnite/engine", async (original) => {
    const engine = await original<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        ...(await import("@spawnite/testing/hud")).fakeHud(),
        usePlayer: () => held.player,
    };
});
vi.mock("@spawnite/engine/tutorials", async (original) => {
    const tutorials =
        await original<typeof import("@spawnite/engine/tutorials")>();
    return {
        ...tutorials,
        useCompleteTutorial: (tutorial: { name: string }) => () =>
            held.complete(tutorial.name),
    };
});

afterEach(() => {
    cleanup();
    held.complete.mockReset();
});

async function openDue() {
    const { world } = await openBareIsland();
    held.player = join(world).player;
    stepWorld(world);
    return world;
}

it("starts the goal without waiting for a second line, including after a tutorial reset", async () => {
    const world = await openDue();
    render(
        <StrictMode>
            <WorldProvider world={world}>
                <IslandCaption hasGoal />
            </WorldProvider>
        </StrictMode>,
    );
    expect(screen.queryByRole("status")).toBeNull();
    expect(held.complete.mock.calls).toEqual([[islandIntroTutorial.name]]);

    act(() => {
        completeTutorial(
            requireAuthority(world),
            held.player!,
            islandIntroTutorial,
        );
        stepWorld(world);
    });
    act(() => {
        resetTutorials(requireAuthority(world), held.player!);
        stepWorld(world);
    });
    expect(held.complete.mock.calls).toEqual([
        [islandIntroTutorial.name],
        [islandIntroTutorial.name],
    ]);
});

it("gives the player five clear seconds after the menu or a sheet interrupts the introduction", async () => {
    const world = await openDue();
    onTestFinished(() => {
        useMenu.getState().closeMenu();
        useHud.getState().close();
    });
    useMenu.getState().openMenu();
    render(
        <WorldProvider world={world}>
            <IslandCaption hasGoal={false} />
        </WorldProvider>,
    );
    const advance = (seconds: number) =>
        act(async () => {
            setUnixSeconds(world, readUnixSeconds(world) + seconds);
            stepWorld(world);
        });
    await advance(5);
    expect(held.complete).not.toHaveBeenCalled();
    act(() => useMenu.getState().closeMenu());
    await advance(4);
    act(() => useHud.setState({ sheet: Sheet.More }));
    expect(screen.queryByRole("status")).toBeNull();
    await advance(2);
    act(() => useHud.getState().close());
    await advance(4);
    expect(screen.getByRole("status")).toBeTruthy();
    expect(held.complete).not.toHaveBeenCalled();
    await advance(1);
    expect(held.complete.mock.calls).toEqual([[islandIntroTutorial.name]]);
});

it("shows the island's line for its time, then completes its tutorial", async () => {
    const world = await openDue();
    render(
        <WorldProvider world={world}>
            <IslandCaption hasGoal={false} />
        </WorldProvider>,
    );
    expect(
        screen.getByText("Grow fruit, press juice, sell bottles"),
    ).toBeTruthy();

    await act(async () => {
        setUnixSeconds(world, readUnixSeconds(world) + 4);
        stepWorld(world);
    });
    expect(
        screen.getByText("Grow fruit, press juice, sell bottles"),
    ).toBeTruthy();
    expect(held.complete).not.toHaveBeenCalled();

    await act(async () => {
        setUnixSeconds(world, readUnixSeconds(world) + 1);
        stepWorld(world);
    });
    expect(
        screen.queryByText("Grow fruit, press juice, sell bottles"),
    ).toBeNull();
    expect(held.complete).toHaveBeenCalledWith(islandIntroTutorial.name);
});

it("shows the island's line again after Show tutorials again", async () => {
    const world = await openDue();
    render(
        <WorldProvider world={world}>
            <IslandCaption hasGoal={false} />
        </WorldProvider>,
    );
    await act(async () => {
        setUnixSeconds(world, readUnixSeconds(world) + 5);
        stepWorld(world);
        completeTutorial(
            requireAuthority(world),
            held.player!,
            islandIntroTutorial,
        );
        stepWorld(world);
    });
    expect(
        screen.queryByText("Grow fruit, press juice, sell bottles"),
    ).toBeNull();

    await act(async () => {
        resetTutorials(requireAuthority(world), held.player!);
        stepWorld(world);
    });
    expect(
        screen.getByText("Grow fruit, press juice, sell bottles"),
    ).toBeTruthy();
});

it("shows the island's line again after Show tutorials again before the room took its end", async () => {
    const world = await openDue();
    render(
        <WorldProvider world={world}>
            <IslandCaption hasGoal={false} />
        </WorldProvider>,
    );
    await act(async () => {
        setUnixSeconds(world, readUnixSeconds(world) + 5);
        stepWorld(world);
    });
    expect(
        screen.queryByText("Grow fruit, press juice, sell bottles"),
    ).toBeNull();

    await act(async () => {
        resetTutorials(requireAuthority(world), held.player!);
        stepWorld(world);
    });
    expect(
        screen.getByText("Grow fruit, press juice, sell bottles"),
    ).toBeTruthy();
});

it("stands the lobby's line while the lobby shows, and completes its tutorial once as the lobby closes, under StrictMode too", async () => {
    const world = await openDue();
    const Page = ({ isOpen }: EndLobbyCaptionProps) => {
        useEndLobbyCaption(isOpen);
        return isOpen ? <LobbyCaption /> : null;
    };
    const mount = (isOpen: boolean) => (
        <StrictMode>
            <WorldProvider world={world}>
                <Page isOpen={isOpen} />
            </WorldProvider>
        </StrictMode>
    );
    const page = render(mount(false));
    page.rerender(mount(true));
    expect(screen.getByText(lobbyCaptionLine)).toBeTruthy();
    expect(held.complete).not.toHaveBeenCalled();

    page.rerender(mount(false));
    expect(screen.queryByText(lobbyCaptionLine)).toBeNull();
    expect(held.complete).toHaveBeenCalledTimes(1);
    expect(held.complete).toHaveBeenCalledWith(lobbyIntroTutorial.name);
});

interface EndLobbyCaptionProps {
    isOpen: boolean;
}
