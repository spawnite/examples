// @vitest-environment node
import { afterEach, beforeEach, expect, it } from "vitest";
import { requireAuthority, writeCommand } from "@spawnite/engine/core";
import {
    addItem,
    inventory,
    InventoryTrait,
    removeItem,
} from "@spawnite/engine/inventory";
import { WeaponId } from "../../src/weapons/arms";
import { useGunPage } from "../../src/weapons/gunStore";
import { startReload } from "../../src/weapons/hand";
import { followItemInHand, readHands } from "../../src/weapons/pageGuns";
import { hammerItem } from "../../src/home/materials";
import { openNight } from "../night/scene";
import { selectGun } from "./inHand";
import { joinKeeper } from "../join";

//  The page draws the hotbar's item in hand where it is a gun, and puts
//  the drawn gun away, its reload stopped, as the hand moves to a tool or
//  to nothing, or as a refit at the bench takes the gun from under it.

//  The gun page is the page's store, which an earlier file in the worker
//  may have left with a gun drawn.
beforeEach(() => useGunPage.setState(useGunPage.getInitialState(), true));
afterEach(() => useGunPage.setState({ drawn: null }));

async function joinNewcomer() {
    const night = await openNight({ second: 300, lanterns: [[80, 80]] });
    const { player, character } = joinKeeper(night.world, { name: "ada" });
    night.step(1 / 60);
    return {
        night,
        player,
        character,
        authority: requireAuthority(night.world),
    };
}

it("draws the gun the hotbar holds in hand, and puts it away with its reload as the hand empties", async () => {
    const { night, player, character } = await joinNewcomer();
    //  The revolver on 1, drawn as the keeper joins.
    expect(followItemInHand(night.world, character)).toBe(true);
    expect(useGunPage.getState().drawn).toBe(WeaponId.Revolver);
    expect(followItemInHand(night.world, character)).toBe(false);
    selectGun(night.world, { player, character }, null);
    night.step(1 / 60);
    followItemInHand(night.world, character);
    selectGun(night.world, { player, character }, WeaponId.Revolver);
    night.step(1 / 60);
    expect(followItemInHand(night.world, character)).toBe(true);
    expect(useGunPage.getState().drawn).toBe(WeaponId.Revolver);
    const hand = readHands(night.world)[WeaponId.Revolver];
    startReload(hand, 0, 48);
    selectGun(night.world, { player, character }, null);
    night.step(1 / 60);
    expect(followItemInHand(night.world, character)).toBe(true);
    expect(useGunPage.getState().drawn).toBeNull();
    expect(hand.reload).toBeNull();
});

it("puts the gun away as a refit takes it from the selected slot, and draws what lands there", async () => {
    const { night, player, character, authority } = await joinNewcomer();
    selectGun(night.world, { player, character }, WeaponId.Revolver);
    night.step(1 / 60);
    followItemInHand(night.world, character);
    removeItem(authority, character, { item: WeaponId.Revolver, count: 1 });
    addItem(authority, character, {
        item: WeaponId.DoubleActionRevolver,
        count: 1,
    });
    night.step(1 / 60);
    expect(followItemInHand(night.world, character)).toBe(true);
    expect(useGunPage.getState().drawn).toBe(WeaponId.DoubleActionRevolver);
});

it("puts the gun away with its reload as the hand takes the hammer", async () => {
    const { night, player, character, authority } = await joinNewcomer();
    selectGun(night.world, { player, character }, WeaponId.Revolver);
    night.step(1 / 60);
    followItemInHand(night.world, character);
    const hand = readHands(night.world)[WeaponId.Revolver];
    startReload(hand, 0, 48);
    //  The hammer on 5, the tools group's third slot.
    const stacks = character.get(InventoryTrait)?.stacks ?? [];
    expect(stacks[4]?.item).toBe(hammerItem);
    writeCommand(authority, player, {
        command: inventory.commands.select,
        payload: { hotbarSlot: 4 },
        entity: character,
    });
    night.step(1 / 60);
    expect(followItemInHand(night.world, character)).toBe(true);
    expect(useGunPage.getState().drawn).toBeNull();
    expect(hand.reload).toBeNull();
});
