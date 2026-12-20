// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
    readUnixSeconds,
    requireAuthority,
    stepWorld,
    WorldProvider,
    type PlayerEntity,
} from "@spawnite/engine";
import { setUnixSeconds } from "@spawnite/engine/testing";
import { completeTutorial, resetTutorials } from "@spawnite/engine/tutorials";
import {
    IslandCaption,
    islandCaptionLine,
    islandCaptionSeconds,
    LobbyCaption,
    lobbyCaptionLine,
    useEndLobbyCaption,
} from "../../src/hud/SceneCaption";
import { StrictMode } from "react";
import {
    islandIntroTutorial,
    lobbyIntroTutorial,
} from "../../src/controls/tutorials";
import { join, openBareIsland } from "../island";

//  The scenes' captions on the page: the island's goes on its own after
//  its time and completes its tutorial, and the lobby's stands until the
//  lobby closes and completes it then.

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

it("shows the island's line for its time, then completes its tutorial", async () => {
    const world = await openDue();
    render(
        <WorldProvider world={world}>
            <IslandCaption />
        </WorldProvider>,
    );
    expect(screen.getByText(islandCaptionLine)).toBeTruthy();

    await act(async () => {
        setUnixSeconds(
            world,
            readUnixSeconds(world) + islandCaptionSeconds - 1,
        );
        stepWorld(world);
    });
    expect(screen.getByText(islandCaptionLine)).toBeTruthy();
    expect(held.complete).not.toHaveBeenCalled();

    await act(async () => {
        setUnixSeconds(world, readUnixSeconds(world) + 1);
        stepWorld(world);
    });
    expect(screen.queryByText(islandCaptionLine)).toBeNull();
    expect(held.complete).toHaveBeenCalledWith(islandIntroTutorial.name);
});

it("shows the island's line again after Show tutorials again", async () => {
    const world = await openDue();
    render(
        <WorldProvider world={world}>
            <IslandCaption />
        </WorldProvider>,
    );
    await act(async () => {
        setUnixSeconds(world, readUnixSeconds(world) + islandCaptionSeconds);
        stepWorld(world);
        completeTutorial(
            requireAuthority(world),
            held.player!,
            islandIntroTutorial,
        );
        stepWorld(world);
    });
    expect(screen.queryByText(islandCaptionLine)).toBeNull();

    await act(async () => {
        resetTutorials(requireAuthority(world), held.player!);
        stepWorld(world);
    });
    expect(screen.getByText(islandCaptionLine)).toBeTruthy();
});

it("shows the island's line again after Show tutorials again before the room took its end", async () => {
    const world = await openDue();
    render(
        <WorldProvider world={world}>
            <IslandCaption />
        </WorldProvider>,
    );
    await act(async () => {
        setUnixSeconds(world, readUnixSeconds(world) + islandCaptionSeconds);
        stepWorld(world);
    });
    expect(screen.queryByText(islandCaptionLine)).toBeNull();

    await act(async () => {
        resetTutorials(requireAuthority(world), held.player!);
        stepWorld(world);
    });
    expect(screen.getByText(islandCaptionLine)).toBeTruthy();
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
