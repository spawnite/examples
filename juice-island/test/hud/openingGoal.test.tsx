// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { requireAuthority, setTrait, WorldProvider } from "@spawnite/engine";
import { addCargo } from "@spawnite/engine/carrying";
import { useOpeningHints } from "../../src/hud/openingGoal";
import { lime } from "../../src/juice/cargo";
import { findJuicery, findSocket, SocketTrait } from "../../src/juice/stations";
import { JuiceryTrait } from "../../src/juice/upgrades";
import { HelpersTrait } from "../../src/workers/helpers";
import { mountIsland, unmountIslands } from "./islandWorld";

afterEach(async () => {
    cleanup();
    await unmountIslands();
});

it.each([
    { sold: 0, title: "Pick the limes", price: "From 5 coins per lime" },
    { sold: 2, title: "Build the press", price: "From 6 coins per bottle" },
])(
    "shows a base price on $title even with golden fruit",
    async ({ sold, title, price }) => {
        const { world } = await mountIsland(undefined, 1);
        const writer = requireAuthority(world);
        const tree = findSocket(world, 0)!;
        setTrait(writer, tree, SocketTrait, { planted: true });
        addCargo(writer, tree, [{ cargo: lime, data: { goldenAtSeconds: 1 } }]);
        setTrait(writer, findJuicery(world)!, JuiceryTrait, {
            goalCount: sold,
        });
        const { result } = renderHook(useOpeningHints, {
            wrapper: ({ children }) => (
                <WorldProvider world={world}>{children}</WorldProvider>
            ),
        });
        expect(result.current.goal?.title).toBe(title);
        expect(result.current.goal?.reason).toBe(price);
    },
);

it.each([
    {
        fasterHandle: false,
        title: "Faster handle",
        rate: "Hold for 8 → 12 bottles/min",
    },
    {
        fasterHandle: true,
        title: "Plant another tree",
        rate: "Normally 2 → 4 limes/min",
    },
])(
    "shows the change in capacity for $title",
    async ({ fasterHandle, title, rate }) => {
        const { world } = await mountIsland(undefined, 3);
        const writer = requireAuthority(world);
        setTrait(writer, findSocket(world, 0)!, SocketTrait, { planted: true });
        setTrait(writer, world.query(HelpersTrait)[0], HelpersTrait, {
            workers: 1,
        });
        setTrait(writer, findJuicery(world)!, JuiceryTrait, { fasterHandle });
        const { result } = renderHook(useOpeningHints, {
            wrapper: ({ children }) => (
                <WorldProvider world={world}>{children}</WorldProvider>
            ),
        });
        expect(result.current.goal?.title).toBe(title);
        expect(result.current.goal?.reason).toBe(rate);
    },
);
