// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, vi } from "vitest";
import { WorldProvider, type Entity } from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import {
    equipProduct,
    ProductOwnership,
    unequipProductSlot,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    createDevtoolsActionContext,
    it,
    runAuthoritativeSystemForTest,
    setOwnedProductsForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { playtestActions } from "../../src/devtools/playtestActions";
import { outfitBodyColors } from "../../src/outfits/outfits";
import { useOutfitLook } from "../../src/outfits/useOutfitLook";
import { gunFinishSlot, products } from "../../src/products";
import {
    GunFinish,
    setLocalGunFinish,
    setOthersGunFinish,
    useGunFinish,
} from "../../src/weapons/gunFinish";

//  Each keeper's guns wear the finish its own player equipped, redrawn on
//  every page as soon as the player switches, takes it off or stops
//  owning it, and apart from the outfit, which fills a slot of its own.

const local = vi.hoisted(() => ({ character: null as unknown }));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return { ...engine, useCharacter: () => local.character };
});

afterEach(() => {
    setLocalGunFinish(null);
    setOthersGunFinish(null);
});

/** The world as a page's provider hands it to the views. */
const inWorld =
    (world: World) =>
    ({ children }: PropsWithChildren) => (
        <WorldProvider world={world}>{children}</WorldProvider>
    );

/** Runs the Play tools action named `name` on this page. */
async function press(world: World, name: string) {
    const action = playtestActions.find(
        (each) => `${each.group}: ${each.name}` === name,
    );
    if (!action) throw new Error(`No action is named ${name}.`);
    await action.run(createDevtoolsActionContext(world, { send: vi.fn() }));
}

it("redraws each keeper's guns in its own player's finish as it switches, comes off or is lost, and leaves the other keeper and the outfit as they were", async ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins: [characters()], products });
    const { world } = made;
    const stand = (x: number) =>
        spawnBareCharacter(world, {
            position: { x, y: 0, z: 0 },
            facing: 0,
            health: { current: 100, maximum: 100 },
        });
    const adaKeeper = stand(0);
    const benKeeper = stand(10);
    const everything = {
        emberLine: ProductOwnership.Bought,
        bone: ProductOwnership.Bought,
        trapper: ProductOwnership.Bought,
    };
    const ada = addPlayer(world, {
        name: "Ada",
        controlled: adaKeeper,
        owned: everything,
    });
    const ben = addPlayer(world, {
        name: "Ben",
        controlled: benKeeper,
        owned: everything,
    });
    made.step();
    //  The page is Ada's.
    local.character = adaKeeper;
    /** Runs `change` in the room as a step does, then steps. */
    const inRoom = (
        change: Parameters<typeof runAuthoritativeSystemForTest>[1],
    ) =>
        act(() => {
            runAuthoritativeSystemForTest(made, change);
            made.step();
        });
    inRoom((now) => {
        equipProduct(now, ada, "emberLine");
        equipProduct(now, ada, "trapper");
        equipProduct(now, ben, "bone");
    });
    const { result } = renderHook(
        () => ({
            ada: useGunFinish(adaKeeper as Entity),
            ben: useGunFinish(benKeeper as Entity),
            adaCoat: useOutfitLook(adaKeeper as Entity).bodyColors,
        }),
        { wrapper: inWorld(world) },
    );
    const trapper = outfitBodyColors.trapper;
    expect(result.current).toEqual({
        ada: GunFinish.EmberLine,
        ben: GunFinish.Bone,
        adaCoat: trapper,
    });

    inRoom((now) => equipProduct(now, ada, "bone"));
    expect(result.current).toEqual({
        ada: GunFinish.Bone,
        ben: GunFinish.Bone,
        adaCoat: trapper,
    });

    inRoom((now) => unequipProductSlot(now, ben, gunFinishSlot));
    expect(result.current).toEqual({
        ada: GunFinish.Bone,
        ben: GunFinish.Plain,
        adaCoat: trapper,
    });

    //  A refund of Ada's Bone, while Ben wears his own again: the
    //  platform's newer answer holds the rest of hers, and his stays on.
    inRoom((now) => equipProduct(now, ben, "bone"));
    expect(result.current.ben).toBe(GunFinish.Bone);
    act(() => {
        setOwnedProductsForTest(world, ada, {
            emberLine: ProductOwnership.Bought,
            trapper: ProductOwnership.Bought,
        });
        made.step();
    });
    expect(result.current).toEqual({
        ada: GunFinish.Plain,
        ben: GunFinish.Bone,
        adaCoat: trapper,
    });

    inRoom((now) => equipProduct(now, ada, "emberLine"));
    expect(result.current.ada).toBe(GunFinish.EmberLine);
    expect(result.current.ben).toBe(GunFinish.Bone);

    //  The Play tools pick over what each wears on this page, and "as
    //  worn" gives each back the equipped finish.
    await act(() => press(world, "Looks: guns plain"));
    expect(result.current.ada).toBe(GunFinish.Plain);
    expect(result.current.ben).toBe(GunFinish.Bone);
    await act(() => press(world, "Looks: other keepers' guns Ember Line"));
    expect(result.current.ben).toBe(GunFinish.EmberLine);
    expect(result.current.ada).toBe(GunFinish.Plain);
    await act(() => press(world, "Looks: guns as worn"));
    expect(result.current.ada).toBe(GunFinish.EmberLine);
    expect(result.current.ben).toBe(GunFinish.EmberLine);
    await act(() => press(world, "Looks: other keepers' guns as worn"));
    expect(result.current).toEqual({
        ada: GunFinish.EmberLine,
        ben: GunFinish.Bone,
        adaCoat: trapper,
    });
});
