// @vitest-environment jsdom
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setWorldStanding } from "@spawnite/engine/testing";
import { useOpeningHints } from "../../src/hud/openingGoal";
import {
    requireAuthority,
    setTrait,
    stepWorld,
    WorldProvider,
    WorldStanding,
} from "@spawnite/engine";
import { findJuicery } from "../../src/juice/stations";
import { JuiceryTrait } from "../../src/juice/upgrades";
import { useHud } from "../../src/hud/hudStore";
import { LevelChip } from "../../src/hud/LevelChip";
import { TapKind } from "../../src/controls/tap";
import { mountIsland, unmountIslands } from "./islandWorld";

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    ...(await import("@spawnite/testing/hud")).fakeHud(),
}));

//  The first goal belongs to the opening card. After the first boat the
//  chip names the work that opens the next level.

afterEach(async () => {
    cleanup();
    useHud.setState(useHud.getInitialState(), true);
    await unmountIslands();
});

function IslandLevel() {
    const { goal } = useOpeningHints();
    return <LevelChip hasGoal={!!goal} />;
}

it.each([1, 2, 3])(
    "keeps level %i for a visitor until promotion gives them a goal",
    async (level) => {
        const { world, ada } = await mountIsland({ isPublic: false }, level);
        const page = () => (
            <WorldProvider world={world}>
                <IslandLevel />
            </WorldProvider>
        );
        const hud = render(page());
        expect(
            screen.getByRole("button", {
                name: new RegExp("Island level " + level),
            }),
        ).toBeTruthy();
        act(() => {
            setWorldStanding(world, ada, WorldStanding.Member);
            stepWorld(world);
        });
        hud.rerender(page());
        expect(screen.queryByRole("button")).toBeNull();
    },
);

it("leaves the opening goal to the guide even after the sale", async () => {
    const { world } = await mountIsland(undefined, 1);
    setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
        goalCount: 10,
    });
    render(
        <WorldProvider world={world}>
            <IslandLevel />
        </WorldProvider>,
    );

    expect(screen.queryByRole("button")).toBeNull();
});

it("selects the station its goal counts at, whose bubble buys the next level", async () => {
    const { world } = await mountIsland(undefined, 4);
    setTrait(requireAuthority(world), findJuicery(world)!, JuiceryTrait, {
        goalCount: 10,
    });
    render(
        <WorldProvider world={world}>
            <IslandLevel />
        </WorldProvider>,
    );

    const chip = screen.getByRole("button", { name: /10 of 40 trips/ });
    expect(chip.textContent).toContain("trips");
    fireEvent.click(chip);

    expect(useHud.getState().selection).toEqual({
        kind: TapKind.Counter,
        index: 0,
    });
});
