// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, render, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, vi } from "vitest";
import { WorldProvider, type Entity } from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import {
    addOrSetTrait,
    AvatarTrait,
    equipProduct,
    ProductOwnership,
    removeTrait,
    requireAuthority,
    unequipProductSlot,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    setOwnedProductsForTest,
    spawnBareCharacter,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { KeeperView } from "../../src/outfits/KeeperView";
import { outfitBodyColors, outfitSurfaces } from "../../src/outfits/outfits";
import { keeperMaterial } from "../../src/outfits/parts";
import { outfits } from "../../src/outfits/outfits.plugin";
import { TriedOnOutfitTrait, TryOnOutfit } from "../../src/outfits/tryOn";
import { useOutfitLook } from "../../src/outfits/useOutfitLook";
import { keeperOutfitSlot, products } from "../../src/products";

//  Each page draws a keeper in the outfit its player wears, read from the
//  player's slot with the engine's `useEquippedProduct`: the coat's
//  colours or its repainted map handed to the engine's character view, and
//  the rucksack the pack draws, through every change of what the player
//  wears or owns. A creator's try-on comes first.

const drawn = vi.hoisted(() => ({
    bodyColors: [] as unknown[],
    surfaces: [] as unknown[],
}));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        CharacterView: ({
            bodyColors,
            surfaces,
        }: {
            bodyColors?: unknown;
            surfaces?: unknown;
        }) => {
            drawn.bodyColors.push(bodyColors);
            drawn.surfaces.push(surfaces);
            return null;
        },
    };
});

/** A world with Ada, who owns the Trapper, controlling a keeper. */
function setUp(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({
        plugins: [characters(), outfits()],
        products,
    });
    const keeper = spawnBareCharacter(made.world, {
        position: { x: 0, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    addOrSetTrait(requireAuthority(made.world), keeper, AvatarTrait, {
        name: "lantern-keeper",
    });
    const ada = addPlayer(made.world, {
        name: "Ada",
        controlled: keeper,
        owned: { trapper: ProductOwnership.Bought },
    });
    made.step();
    return { ...made, ada, keeper };
}

/** The world as a page's provider hands it to the views. */
const inWorld =
    (world: World) =>
    ({ children }: PropsWithChildren) => (
        <WorldProvider world={world}>{children}</WorldProvider>
    );

/** Each look a keeper can wear, as the page draws it. */
const looks = {
    own: {
        bodyColors: undefined,
        surfaces: undefined,
        rucksack: "pack-rucksack",
        rucksackFar: "pack-rucksack-far",
    },
    pineWarden: {
        bodyColors: undefined,
        surfaces: outfitSurfaces.pineWarden,
        rucksack: "pack-rucksack-warden",
        rucksackFar: "pack-rucksack-warden-far",
    },
    trapper: {
        bodyColors: outfitBodyColors.trapper,
        surfaces: undefined,
        rucksack: "pack-rucksack-trapper",
        rucksackFar: "pack-rucksack-trapper-far",
    },
};

it("draws a keeper in its player's outfit through each change, unequip and end of Plus, and a keeper with no player in his own", ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, ada, keeper } = made;
    act(() => {
        setOwnedProductsForTest(world, ada, {
            pineWarden: ProductOwnership.Subscription,
            trapper: ProductOwnership.Bought,
        });
        made.step();
    });
    const bot = spawnBareCharacter(world, {
        position: { x: 10, y: 0, z: 0 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const { result } = renderHook(
        () => ({
            keeper: useOutfitLook(keeper as Entity),
            bot: useOutfitLook(bot as Entity),
        }),
        { wrapper: inWorld(world) },
    );
    /** Runs `change` in the room as a step does, then steps. */
    const inRoom = (
        change: Parameters<typeof runAuthoritativeSystemForTest>[1],
    ) =>
        act(() => {
            runAuthoritativeSystemForTest(made, change);
            made.step();
        });
    expect(result.current.keeper).toEqual(looks.own);

    inRoom((now) => equipProduct(now, ada, "pineWarden"));
    expect(result.current.keeper).toEqual(looks.pineWarden);
    expect(result.current.bot).toEqual(looks.own);

    inRoom((now) => equipProduct(now, ada, "trapper"));
    expect(result.current.keeper).toEqual(looks.trapper);
    expect(result.current.bot).toEqual(looks.own);

    inRoom((now) => unequipProductSlot(now, ada, keeperOutfitSlot));
    expect(result.current.keeper).toEqual(looks.own);

    //  Plus ends while the Pine Warden is worn: the platform's newer
    //  answer holds the bought Trapper alone, and the keeper goes back to
    //  his own coat and rucksack.
    inRoom((now) => equipProduct(now, ada, "pineWarden"));
    expect(result.current.keeper).toEqual(looks.pineWarden);
    act(() => {
        setOwnedProductsForTest(world, ada, {
            trapper: ProductOwnership.Bought,
        });
        made.step();
    });
    expect(result.current.keeper).toEqual(looks.own);
    expect(result.current.bot).toEqual(looks.own);
});

it("draws a creator's try-on over the worn outfit, and the worn one again once it comes off", ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, ada, keeper } = made;
    const { result } = renderHook(() => useOutfitLook(keeper as Entity), {
        wrapper: inWorld(world),
    });
    act(() => {
        runAuthoritativeSystemForTest(made, (now) =>
            equipProduct(now, ada, "trapper"),
        );
        made.step();
    });
    expect(result.current).toEqual(looks.trapper);

    act(() => {
        addOrSetTrait(requireAuthority(world), keeper, TriedOnOutfitTrait, {
            outfit: TryOnOutfit.PineWarden,
        });
        made.step();
    });
    expect(result.current).toEqual(looks.pineWarden);

    act(() => {
        removeTrait(requireAuthority(world), keeper, TriedOnOutfitTrait);
        made.step();
    });
    expect(result.current).toEqual(looks.trapper);
});

it("hands the engine's character view the coat's colours of the outfit the keeper's player wears, and none in the keeper's own coat", ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, ada, keeper } = made;
    drawn.bodyColors.length = 0;
    drawn.surfaces.length = 0;
    render(<KeeperView entity={keeper as Entity} />, {
        wrapper: inWorld(world),
    });
    expect(drawn.bodyColors.at(-1)).toBeUndefined();
    expect(drawn.surfaces.at(-1)).toBeUndefined();

    act(() => {
        runAuthoritativeSystemForTest(made, (now) =>
            equipProduct(now, ada, "trapper"),
        );
        made.step();
    });
    expect(drawn.bodyColors.at(-1)).toEqual(outfitBodyColors.trapper);
    expect(drawn.surfaces.at(-1)).toBeUndefined();
});

/** The game's own folder, whose `public` the page serves. */
const gameFolder = join(import.meta.dirname, "../..");

/** The names of the materials the keeper's file draws. */
function readKeeperMaterials(): string[] {
    const file = readFileSync(
        join(gameFolder, "public/assets/forest/lantern-keeper.vrm"),
    );
    const jsonLength = file.readUInt32LE(12);
    const json = JSON.parse(
        file.subarray(20, 20 + jsonLength).toString("utf8"),
    ) as { materials: { name: string }[] };
    return json.materials.map((material) => material.name);
}

it("hands the engine's character view the Pine Warden's repainted map on the keeper's own material, with no colour over it", ({
    createTestWorld,
}) => {
    const made = setUp(createTestWorld);
    const { world, ada, keeper } = made;
    act(() => {
        setOwnedProductsForTest(world, ada, {
            pineWarden: ProductOwnership.Subscription,
            trapper: ProductOwnership.Bought,
        });
        made.step();
    });
    drawn.bodyColors.length = 0;
    drawn.surfaces.length = 0;
    render(<KeeperView entity={keeper as Entity} />, {
        wrapper: inWorld(world),
    });
    act(() => {
        runAuthoritativeSystemForTest(made, (now) =>
            equipProduct(now, ada, "pineWarden"),
        );
        made.step();
    });
    //  A part's colour multiplies a surface's map, so the repaint draws
    //  with no tint over it.
    expect(drawn.bodyColors.at(-1)).toBeUndefined();
    const surfaces = drawn.surfaces.at(-1);
    expect(surfaces).toEqual({
        [keeperMaterial]: {
            map: "assets/forest/keeper-pine-warden-colour.webp",
        },
    });
    //  The surface names the material the keeper's file draws, and its
    //  map is a file the game serves.
    expect(readKeeperMaterials()).toEqual([keeperMaterial]);
    expect(
        existsSync(
            join(
                gameFolder,
                "public",
                outfitSurfaces.pineWarden[keeperMaterial].map,
            ),
        ),
    ).toBe(true);

    act(() => {
        runAuthoritativeSystemForTest(made, (now) =>
            unequipProductSlot(now, ada, keeperOutfitSlot),
        );
        made.step();
    });
    expect(drawn.bodyColors.at(-1)).toBeUndefined();
    expect(drawn.surfaces.at(-1)).toBeUndefined();
});
