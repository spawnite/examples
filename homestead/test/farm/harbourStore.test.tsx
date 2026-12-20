// @vitest-environment node
import { expect } from "vitest";
import { requireAuthority, setTrait } from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { readLarderBreadRoom, readLarderGoods } from "../../src/farm/cart";
import { FarmItem } from "../../src/farm/items";
import {
    findLarder,
    LarderKind,
    larderRules,
    readLarderRules,
    storeRules,
} from "../../src/farm/larder";
import { Upgrade, UpgradesTrait } from "../../src/farm/upgrades";
import { harbourPlaces } from "../../src/maps/harbourPlaces";
import {
    give,
    it,
    openSavedHarbour,
    press,
    readRecord,
    standAt,
} from "./farmyard";
import {
    openBuiltQuay,
    readStore,
    requireStore,
    stockStore,
} from "./harbourYard";

//  The harbour's store at the quay's north warehouse: shelves a press
//  fills with what the square's stall buys, which the harbour's villagers
//  sell and ship from.

it("stands no store until the quay is built, then one on the lane at the warehouse", async ({
    scene,
}) => {
    const shut = await openSavedHarbour(scene, null);
    expect(findLarder(shut.farm.world, LarderKind.Store)).toBeUndefined();
    await shut.farm.unmount();
    const yard = await openBuiltQuay(scene);
    expect(requireStore(yard)).toBeDefined();
});

it("fills from the bag with every good the stall buys, the dearest first, no good past its share, and takes nothing it does not sell", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene);
    give(yard, {
        [FarmItem.BreadPudding]: 30,
        [FarmItem.Bread]: 30,
        [FarmItem.Milk]: 30,
        [FarmItem.Wood]: 5,
    });
    await standAt(yard, harbourPlaces.storeSide);
    press(yard, requireStore(yard));
    expect(readStore(yard)).toEqual({
        [FarmItem.BreadPudding]: storeRules.goodRoom,
        [FarmItem.Bread]: storeRules.goodRoom,
        [FarmItem.Milk]: storeRules.room - 2 * storeRules.goodRoom,
    });
    expect(countItem(yard.character, FarmItem.Wood)).toBe(5);
});

it("keeps the store's goods through a reload", async ({ scene }) => {
    const yard = await openBuiltQuay(scene);
    stockStore(yard, { [FarmItem.Corn]: 7 });
    const record = readRecord(yard.session);
    await yard.farm.unmount();
    const loaded = await openSavedHarbour(scene, record);
    expect(readStore(loaded)).toEqual({ [FarmItem.Corn]: 7 });
});

it("is no larder Tobin's cart fills: on the harbour the cart reads the village's kept larder, at the room the cooper's larder bought", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene);
    stockStore(yard, { [FarmItem.Bread]: 10 });
    const { world } = yard.farm;
    expect(readLarderGoods(world)).toEqual({});
    expect(readLarderBreadRoom(world)).toBe(larderRules.goodRoom);
    setTrait(requireAuthority(world), world, UpgradesTrait, {
        steps: { [Upgrade.Larder]: 1 },
    });
    expect(readLarderBreadRoom(world)).toBe(readLarderRules(world).goodRoom);
    expect(readLarderRules(world).goodRoom).toBeGreaterThan(
        larderRules.goodRoom,
    );
});
