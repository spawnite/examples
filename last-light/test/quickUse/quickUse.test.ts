// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    CommandStatus,
    dealDamage,
    dealHealing,
    findCommandResult,
    HealthTrait,
    ItemInHandTrait,
    readMoveSpeed,
    readTrait,
    Refusal,
    requireAuthority,
    setTrait,
    writeCommand,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    HotbarTrait,
    removeItem,
} from "@spawnite/engine/inventory";
import {
    HealItem,
    healMoveSpeed,
    HealRefusal,
    readHealInUse,
} from "../../src/deep/heals";
import { WeaponId } from "../../src/weapons/arms";
import { selectGun } from "../weapons/inHand";
import { openDeep, type DeepScene } from "../deep/scene";
import { QuickItem, readQuickItemInHand } from "../../src/quickUse/quickHand";
import { quickUse } from "../../src/quickUse/quickUse.plugin";

//  Quick use on the room: the item taken in hand with the weapon away, the
//  use that runs while its player holds it, and each way out of it.
//  test/deep/healing.test.ts holds what a finished heal gives.

type Order =
    | { command: "take" | "use"; item: QuickItem }
    | { command: "putAway" | "stopUse" };

/** Ada at 50 of 100 health with two bandages and a tonic, her revolver
 *  drawn, and her page's quick use orders. */
async function openQuick() {
    const scene = await openDeep();
    const { player, character } = scene.join("ada", 0, 0);
    const authority = requireAuthority(scene.world);
    addItem(authority, character, { item: HealItem.Bandage, count: 2 });
    addItem(authority, character, { item: HealItem.Tonic, count: 1 });
    dealDamage(authority, character, { amount: 50 });
    return { scene, player, character, ask: makeAsk(scene, player, character) };
}

const makeAsk =
    (scene: DeepScene, player: PlayerEntity, character: Entity) =>
    (order: Order) => {
        const authority = requireAuthority(scene.world);
        const id =
            order.command === "take" || order.command === "use"
                ? writeCommand(authority, player, {
                      command: quickUse.commands[order.command],
                      payload: { item: order.item },
                      entity: character,
                  })
                : writeCommand(authority, player, {
                      command: quickUse.commands[order.command],
                      payload: {},
                      entity: character,
                  });
        scene.step(0.1);
        return findCommandResult(scene.world, player, id);
    };

const readDrawn = (character: Entity) =>
    character.get(ItemInHandTrait)?.right ?? null;

const readHealth = (character: Entity) =>
    character.get(HealthTrait)?.current ?? Number.NaN;

describe("an item taken in hand", () => {
    it("puts the weapon away, uses nothing, and draws the weapon again as it is put away", async () => {
        const { scene, character, ask } = await openQuick();
        expect(readDrawn(character)).toBe(WeaponId.Revolver);
        expect(ask({ command: "take", item: HealItem.Bandage })?.status).toBe(
            CommandStatus.Accepted,
        );
        expect(readQuickItemInHand(character)).toBe(HealItem.Bandage);
        expect(readDrawn(character)).toBeNull();
        scene.step(3);
        expect(readHealInUse(character)).toBeNull();
        expect(countItem(character, HealItem.Bandage)).toBe(2);
        ask({ command: "putAway" });
        expect(readQuickItemInHand(character)).toBeNull();
        expect(readDrawn(character)).toBe(WeaponId.Revolver);
    }, 20_000);

    it("changes to another taken over it, and still draws the weapon it first put away", async () => {
        const { character, ask } = await openQuick();
        ask({ command: "take", item: HealItem.Bandage });
        ask({ command: "take", item: HealItem.Tonic });
        expect(readQuickItemInHand(character)).toBe(HealItem.Tonic);
        expect(readDrawn(character)).toBeNull();
        ask({ command: "putAway" });
        expect(readDrawn(character)).toBe(WeaponId.Revolver);
    }, 20_000);

    it("is put away by a weapon or a tool taken in hand", async () => {
        const { scene, player, character, ask } = await openQuick();
        ask({ command: "take", item: HealItem.Bandage });
        selectGun(scene.world, { player, character }, WeaponId.Revolver);
        scene.step(0.1);
        expect(readQuickItemInHand(character)).toBeNull();
        expect(readDrawn(character)).toBe(WeaponId.Revolver);
    }, 20_000);

    it("is put away where the last of it left the bag", async () => {
        const { scene, character, ask } = await openQuick();
        ask({ command: "take", item: HealItem.Tonic });
        removeItem(requireAuthority(scene.world), character, {
            item: HealItem.Tonic,
            count: 1,
        });
        scene.step(0.1);
        expect(readQuickItemInHand(character)).toBeNull();
        expect(readDrawn(character)).toBe(WeaponId.Revolver);
    }, 20_000);

    it("draws nothing again after a down", async () => {
        const { scene, character, ask } = await openQuick();
        ask({ command: "take", item: HealItem.Bandage });
        scene.knockOut(character);
        expect(readQuickItemInHand(character)).toBeNull();
        expect(readTrait(character, HotbarTrait)?.selectedHotbarSlot).toBe(
            null,
        );
    }, 20_000);

    it("is taken at full health, and refused with none in the bag, no flare at hand, or down", async () => {
        const { scene, character, ask } = await openQuick();
        const authority = requireAuthority(scene.world);
        dealHealing(authority, character, { amount: 50 });
        expect(ask({ command: "take", item: HealItem.Tonic })?.status).toBe(
            CommandStatus.Accepted,
        );
        removeItem(authority, character, { item: HealItem.Bandage, count: 2 });
        expect(ask({ command: "take", item: HealItem.Bandage })).toMatchObject({
            reason: HealRefusal.NoItem,
        });
        expect(ask({ command: "take", item: QuickItem.Flare })).toMatchObject({
            reason: "no-flares",
        });
        scene.knockOut(character);
        expect(ask({ command: "take", item: HealItem.Tonic })).toMatchObject({
            reason: Refusal.Downed,
        });
    }, 20_000);
});

describe("a held use", () => {
    it("runs at the jog and heals at its end, then draws the weapon and waits for a new press", async () => {
        const { scene, character, ask } = await openQuick();
        const jog = readMoveSpeed(character);
        expect(healMoveSpeed).toBe(jog);
        ask({ command: "take", item: HealItem.Bandage });
        ask({ command: "use", item: HealItem.Bandage });
        expect(readHealInUse(character)).toBe(HealItem.Bandage);
        expect(readMoveSpeed(character)).toBeCloseTo(jog, 3);
        scene.step(2.5);
        expect(readHealInUse(character)).toBeNull();
        expect(countItem(character, HealItem.Bandage)).toBe(1);
        expect(readQuickItemInHand(character)).toBeNull();
        expect(readDrawn(character)).toBe(WeaponId.Revolver);
        //  Past the shared cooldown, the button still held uses no second.
        scene.step(8);
        expect(countItem(character, HealItem.Bandage)).toBe(1);
    }, 20_000);

    it("ends with the button let go, spending nothing, the item still in hand", async () => {
        const { scene, character, ask } = await openQuick();
        ask({ command: "take", item: HealItem.Bandage });
        ask({ command: "use", item: HealItem.Bandage });
        scene.step(1.5);
        ask({ command: "stopUse" });
        expect(readHealInUse(character)).toBeNull();
        expect(readQuickItemInHand(character)).toBe(HealItem.Bandage);
        expect(readDrawn(character)).toBeNull();
        scene.step(4);
        expect(countItem(character, HealItem.Bandage)).toBe(2);
        expect(readHealth(character)).toBe(50);
        //  A new press starts the whole use over, with no cooldown.
        expect(ask({ command: "use", item: HealItem.Bandage })?.status).toBe(
            CommandStatus.Accepted,
        );
        scene.step(2);
        expect(readHealInUse(character)).toBe(HealItem.Bandage);
    }, 20_000);

    it("is refused with the weapon or another item in hand, which stays there", async () => {
        const { character, ask } = await openQuick();
        expect(ask({ command: "use", item: HealItem.Tonic })).toMatchObject({
            reason: Refusal.NotHeld,
        });
        expect(readHealInUse(character)).toBeNull();
        expect(readDrawn(character)).toBe(WeaponId.Revolver);
        ask({ command: "take", item: HealItem.Bandage });
        expect(ask({ command: "use", item: HealItem.Tonic })).toMatchObject({
            reason: Refusal.NotHeld,
        });
        expect(readHealInUse(character)).toBeNull();
        expect(readQuickItemInHand(character)).toBe(HealItem.Bandage);
    }, 20_000);

    it("is refused for the hand ahead of the item's own rules", async () => {
        const { scene, character, ask } = await openQuick();
        setTrait(requireAuthority(scene.world), character, HealthTrait, {
            current: 100,
        });
        expect(ask({ command: "use", item: HealItem.Bandage })).toMatchObject({
            reason: Refusal.NotHeld,
        });
        expect(ask({ command: "use", item: QuickItem.Flare })).toMatchObject({
            reason: Refusal.NotHeld,
        });
    }, 20_000);

    it("ends unspent as another item is taken in hand, or as the item is put away", async () => {
        const { scene, character, ask } = await openQuick();
        ask({ command: "take", item: HealItem.Bandage });
        ask({ command: "use", item: HealItem.Bandage });
        ask({ command: "take", item: HealItem.Tonic });
        expect(readHealInUse(character)).toBeNull();
        expect(readQuickItemInHand(character)).toBe(HealItem.Tonic);
        ask({ command: "use", item: HealItem.Tonic });
        ask({ command: "putAway" });
        expect(readHealInUse(character)).toBeNull();
        scene.step(4);
        expect(countItem(character, HealItem.Bandage)).toBe(2);
        expect(countItem(character, HealItem.Tonic)).toBe(1);
        expect(readDrawn(character)).toBe(WeaponId.Revolver);
    }, 20_000);
});
