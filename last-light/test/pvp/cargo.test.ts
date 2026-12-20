// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    CommandStatus,
    dealDamage,
    dealHealing,
    DownedTrait,
    removeTrait,
    findCommandResult,
    readPlayerId,
    Refusal,
    requireAuthority,
    findCharacter,
    spawn,
    TransformTrait,
    writeCommand,
    type AnyCommandHandle,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    inventory,
    InventoryRefusal,
    InventoryTrait,
    LootTrait,
    removeItem,
    StorageSessionTrait,
    StorageTrait,
} from "@spawnite/engine/inventory";
import {
    pressInteract,
    readHeldEvents,
    readWritableWorld,
    setHeldWorld,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import { deep } from "../../src/deep/deep.plugin";
import {
    Material,
    readMaterialStack,
    Tool,
} from "../../src/gathering/resources";
import {} from "../../src/lantern/lantern";
import {
    isCargoBagOpener,
    readCargoBags,
    spawnCargoBag,
} from "../../src/pvp/cargo";
import { OpenRefusal, OpenRefusedEvent } from "../../src/inventory/openRefused";
import { isInPvpZone } from "../../src/pvp/zone";
import {
    cargoBagSeconds,
    CargoBagTrait,
    DroppedBagTrait,
} from "../../src/pvp/traits";
import { openDeep, start, type DeepScene } from "../deep/scene";
import { pastLine, wedgeMiddleDegrees } from "../pastLine";
import { spawnTestLantern } from "../group/fixtures";

//  The cargo bag on the knockout's meadow: what a knockout drops, where,
//  for how long, and who may take it.

/** Takes `character`'s whole health, as a shade's last blow does. */
function knockOut(deepScene: DeepScene, character: Entity) {
    dealDamage(requireAuthority(deepScene.world), character, { amount: 100 });
    deepScene.step(0.1);
}

/** Puts `count` of `item` in `character`'s bag. */
function give(
    deepScene: DeepScene,
    character: Entity,
    item: string,
    count: number,
) {
    addItem(requireAuthority(deepScene.world), character, { item, count });
}

/** `player`'s press on `bag`, as the window's open sends it, then the take
 *  of its slot `slot`, or of all of it where `slot` is left out, as the
 *  window's Shift-click and Take all send them: a step each, and the open's
 *  refusal, or the take's result. */
function take(
    deepScene: DeepScene,
    player: PlayerEntity,
    bag: Entity,
    slot?: number,
) {
    const writer = requireAuthority(deepScene.world);
    const character = findCharacter(deepScene.world, player);
    if (!character) throw new Error("The player has no character.");
    const send = (
        command: AnyCommandHandle,
        payload: Record<string, unknown>,
    ) => {
        const id = writeCommand(writer, player, {
            command: command as typeof inventory.commands.open,
            payload: payload as never,
            entity: character,
        });
        deepScene.step(0.1);
        return findCommandResult(deepScene.world, player, id);
    };
    const opened = send(inventory.commands.open, { storage: bag });
    if (opened && "reason" in opened) return opened;
    return slot === undefined
        ? send(inventory.commands.transferAll, {
              holder: bag,
              target: character,
              tags: [],
          })
        : send(inventory.commands.transfer, {
              holder: bag,
              slot,
              target: character,
              targetSlot: -1,
              count: 0,
          });
}

/** The one cargo bag the world holds. */
function readOneBag(deepScene: DeepScene) {
    const bags = readCargoBags(deepScene.world);
    expect(bags).toHaveLength(1);
    return bags[0];
}

/** What `bag` holds of each item, its stacks summed. */
function readHeld(bag: Entity) {
    const held: Record<string, number> = {};
    for (const stack of bag.get(CargoBagTrait)?.stacks ?? [])
        if (stack) held[stack.item] = (held[stack.item] ?? 0) + stack.count;
    return held;
}

/** A lantern at `x`, `z` whose group is `group`. */
function plantShared(
    deepScene: DeepScene,
    x: number,
    z: number,
    group: string[],
) {
    return spawnTestLantern(deepScene.world, {
        position: [x, 0, z],
        emptyAtSeconds: start + 86_400,
        planter: group[0],
        members: group,
    });
}

describe("the cargo bag", () => {
    it("drops the wood, ember and sulfur a knocked-out player carries, and leaves their ore, in a bag where they fell, for ten minutes", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 20, 4);
        give(deepScene, character, Material.Ore, 5);
        //  Two stacks of wood, past the 400 a slot holds.
        give(deepScene, character, Material.Wood, 480);
        give(deepScene, character, Material.Ember, 3);
        give(deepScene, character, Material.Sulfur, 7);
        give(deepScene, character, Material.Blackwood, 4);
        give(deepScene, character, Material.Charcoal, 2);
        give(deepScene, character, Material.HeartCharcoal, 1);
        knockOut(deepScene, character);

        const bag = readOneBag(deepScene);
        expect(readHeld(bag)).toEqual({
            [Material.Wood]: 480,
            [Material.Ember]: 3,
            [Material.Sulfur]: 7,
        });
        const record = bag.get(CargoBagTrait);
        expect(record?.owner).toBe(readPlayerId(player));
        expect(record?.ownerName).toBe("ada");
        //  The design's ten minutes, from the knockout's step.
        expect(cargoBagSeconds).toBe(600);
        expect(record?.expiresAtSeconds).toBeGreaterThan(start + 600);
        expect(record?.expiresAtSeconds).toBeLessThan(start + 602);
        const at = bag.get(TransformTrait)?.position;
        const feet = character.get(TransformTrait)?.position;
        expect(at?.x).toBeCloseTo(feet?.x ?? NaN, 3);
        expect(at?.z).toBeCloseTo(feet?.z ?? NaN, 3);
        //  The cargo left the player; the tools and what is no cargo stay.
        for (const material of [Material.Wood, Material.Ember, Material.Sulfur])
            expect(countItem(character, material)).toBe(0);
        expect(countItem(character, Material.Ore)).toBe(5);
        expect(countItem(character, Material.Blackwood)).toBe(4);
        expect(countItem(character, Material.Charcoal)).toBe(2);
        expect(countItem(character, Material.HeartCharcoal)).toBe(1);
        expect(countItem(character, Tool.Axe)).toBe(1);
    });

    it("drops a record's resin as the embers it became, on the step after it is in the bag", async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 20, 0);
        addItem(requireAuthority(deepScene.world), character, {
            item: "resin",
            count: 17,
        });
        knockOut(deepScene, character);
        expect(readHeld(readOneBag(deepScene))).toEqual({
            [Material.Ember]: 11,
        });
        expect(countItem(character, Material.Ember)).toBe(0);
    });

    it("drops no bag for a player who carries no cargo", async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 20, 0);
        give(deepScene, character, Material.Blackwood, 4);
        knockOut(deepScene, character);
        expect(readCargoBags(deepScene.world)).toHaveLength(0);
    });

    it("keeps the bag until its ten minutes end, then takes it away", async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 20, 0);
        give(deepScene, character, Material.Sulfur, 10);
        knockOut(deepScene, character);
        const bag = readOneBag(deepScene);
        const expiresAt = bag.get(CargoBagTrait)?.expiresAtSeconds ?? 0;
        const writable = readWritableWorld(deepScene.world);
        setUnixSeconds(writable, expiresAt - 1);
        deepScene.step(0.5);
        expect(readCargoBags(deepScene.world)).toHaveLength(1);
        setUnixSeconds(writable, expiresAt + 0.1);
        deepScene.step(0.1);
        expect(readCargoBags(deepScene.world)).toHaveLength(0);
        //  Its stacks go with it: the storage drops none as loot, which
        //  would land at the feet of its owner lying there.
        deepScene.step(0.1);
        expect(deepScene.world.query(LootTrait)).toHaveLength(0);
        expect(countItem(character, Material.Sulfur)).toBe(0);
    });

    it("refuses a take from a bag whose ten minutes ended before the step that takes it away", async () => {
        const deepScene = await openDeep();
        const ada = deepScene.join("ada", 20, 0);
        const cy = deepScene.join("cy", 21, 0);
        plantShared(deepScene, -20, 20, [
            readPlayerId(ada.player),
            readPlayerId(cy.player),
        ]);
        give(deepScene, ada.character, Material.Sulfur, 10);
        knockOut(deepScene, ada.character);
        const bag = readOneBag(deepScene);
        const expiresAt = bag.get(CargoBagTrait)?.expiresAtSeconds ?? 0;
        //  The take lands on the step the ten minutes end, before the bag
        //  is taken away.
        setUnixSeconds(readWritableWorld(deepScene.world), expiresAt);
        expect(take(deepScene, cy.player, bag, 0)).toMatchObject({
            reason: InventoryRefusal.NotOpen,
        });
        expect(countItem(cy.character, Material.Sulfur)).toBe(0);
    });

    it("lets the owner's group take the bag, and refuses a stranger in a PvE world", async () => {
        const deepScene = await openDeep();
        const ada = deepScene.join("ada", 20, 0);
        const cy = deepScene.join("cy", 30, 0);
        const bo = deepScene.join("bo", 40, 0);
        //  Ada and Cy share a lantern; Bo keeps one of his own.
        plantShared(deepScene, -20, 20, [
            readPlayerId(ada.player),
            readPlayerId(cy.player),
        ]);
        plantShared(deepScene, -40, 20, [readPlayerId(bo.player)]);
        give(deepScene, ada.character, Material.Wood, 10);
        give(deepScene, ada.character, Material.Sulfur, 6);
        knockOut(deepScene, ada.character);
        const bag = readOneBag(deepScene);
        //  The meadow's middle lies inside the forest edge's line, where
        //  player damage is off.
        expect(isInPvpZone({ x: 20, z: 0 })).toBe(false);

        //  Out of reach first.
        expect(take(deepScene, cy.player, bag, 0)).toMatchObject({
            reason: Refusal.OutOfRange,
        });
        deepScene.moveTo(bo.character, 21, 0);
        expect(take(deepScene, bo.player, bag)).toMatchObject({
            reason: InventoryRefusal.NotOpen,
        });
        expect(countItem(bo.character, Material.Wood)).toBe(0);

        deepScene.moveTo(cy.character, 20, 1);
        expect(take(deepScene, cy.player, bag, 0)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(countItem(cy.character, Material.Wood)).toBe(10);
        expect(readHeld(bag)).toEqual({ [Material.Sulfur]: 6 });
        expect(take(deepScene, cy.player, bag, 0)).toMatchObject({
            reason: InventoryRefusal.EmptySlot,
        });
    });

    it("lets a stranger open a bag in the wedge, and only the owner's group one outside it, in a PvE world", async () => {
        const deepScene = await openDeep();
        const writer = requireAuthority(deepScene.world);
        const bagAt = ({ x, z }: { x: number; z: number }) =>
            spawnCargoBag(writer, {
                position: { x, y: 0, z },
                owner: "ada",
                ownerName: "Ada",
                expiresAtSeconds: start + cargoBagSeconds,
                stacks: [{ item: Material.Sulfur, count: 4 }],
            });
        const inWedge = bagAt(pastLine(wedgeMiddleDegrees, 30));
        const outsideWedge = bagAt(pastLine(270, 30));
        expect(isCargoBagOpener(deepScene.world, inWedge, "bo")).toBe(true);
        expect(isCargoBagOpener(deepScene.world, outsideWedge, "bo")).toBe(
            false,
        );
        expect(isCargoBagOpener(deepScene.world, outsideWedge, "ada")).toBe(
            true,
        );
    });

    it("keeps a bag outside the zone to its owner's group in a world made in PvP mode", async () => {
        const deepScene = await openDeep();
        setHeldWorld(readWritableWorld(deepScene.world), {
            settings: { mode: "pvp" },
        });
        const { x, z } = pastLine(270, 30);
        const bag = spawnCargoBag(requireAuthority(deepScene.world), {
            position: { x, y: 0, z },
            owner: "ada",
            ownerName: "Ada",
            expiresAtSeconds: start + cargoBagSeconds,
            stacks: [{ item: Material.Sulfur, count: 4 }],
        });
        expect(isCargoBagOpener(deepScene.world, bag, "bo")).toBe(false);
        expect(isCargoBagOpener(deepScene.world, bag, "ada")).toBe(true);
    });

    it("lets the owner take her own cargo back once she stands, and takes the emptied bag away", async () => {
        const deepScene = await openDeep();
        const ada = deepScene.join("ada", 20, 0);
        const cy = deepScene.join("cy", 21, 0);
        give(deepScene, ada.character, Material.Sulfur, 10);
        give(deepScene, ada.character, Material.Ember, 2);
        knockOut(deepScene, ada.character);
        const bag = readOneBag(deepScene);
        //  Lying down, she reaches into nothing.
        expect(take(deepScene, ada.player, bag)).toMatchObject({
            reason: Refusal.Downed,
        });
        //  A stranger's touch gets her up where she fell.
        deepScene.moveTo(cy.character, 20.5, 0);
        const revive = writeCommand(
            requireAuthority(deepScene.world),
            cy.player,
            { command: deep.commands.revive, payload: {} },
        );
        deepScene.step(0.1);
        expect(
            findCommandResult(deepScene.world, cy.player, revive),
        ).toMatchObject({ status: CommandStatus.Accepted });
        expect(take(deepScene, ada.player, bag)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(countItem(ada.character, Material.Sulfur)).toBe(10);
        expect(countItem(ada.character, Material.Ember)).toBe(2);
        expect(bag.isAlive()).toBe(false);
        expect(readCargoBags(deepScene.world)).toHaveLength(0);
    });

    it("takes what a full bag has room for and leaves the rest in the cargo bag", async () => {
        const deepScene = await openDeep();
        const ada = deepScene.join("ada", 20, 0);
        const cy = deepScene.join("cy", 21, 0);
        plantShared(deepScene, -20, 20, [
            readPlayerId(ada.player),
            readPlayerId(cy.player),
        ]);
        give(deepScene, ada.character, Material.Wood, 30);
        give(deepScene, ada.character, Material.Sulfur, 8);
        knockOut(deepScene, ada.character);
        const bag = readOneBag(deepScene);
        //  Cy's bag full of blackwood, every slot at its 800.
        const slots = cy.character.get(InventoryTrait)?.stacks.length ?? 0;
        give(
            deepScene,
            cy.character,
            Material.Blackwood,
            slots * readMaterialStack(Material.Blackwood),
        );
        expect(take(deepScene, cy.player, bag)).toMatchObject({
            reason: InventoryRefusal.Full,
        });
        expect(readHeld(bag)).toEqual({
            [Material.Wood]: 30,
            [Material.Sulfur]: 8,
        });
        //  One slot freed takes one stack; the other stays for later.
        removeItem(requireAuthority(deepScene.world), cy.character, {
            item: Material.Blackwood,
            count: readMaterialStack(Material.Blackwood),
        });
        expect(take(deepScene, cy.player, bag)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(countItem(cy.character, Material.Wood)).toBe(30);
        expect(readHeld(bag)).toEqual({ [Material.Sulfur]: 8 });
        expect(bag.isAlive()).toBe(true);
    });
});

describe("the bag a knockout dropped", () => {
    it("marks the downed character with its own knockout's bag, and forgets it as the character stands", async () => {
        const deepScene = await openDeep();
        const { character } = deepScene.join("ada", 0, 0);
        const bo = deepScene.join("bo", 1, 0);
        give(deepScene, character, Material.Sulfur, 5);
        knockOut(deepScene, character);
        const [bag] = readCargoBags(deepScene.world);
        expect(character.get(DroppedBagTrait)?.bag).toBe(bag);
        deepScene.ask(bo.player, "revive");
        expect(character.has(DroppedBagTrait)).toBe(false);
        //  A second fall a moment later, empty-handed, beside the first bag.
        deepScene.step(1);
        knockOut(deepScene, character);
        expect(readCargoBags(deepScene.world)).toHaveLength(1);
        expect(character.has(DroppedBagTrait)).toBe(false);
    });
});

it("clears the first knockout's bag on a second, empty-handed fall with no pass of the drop between", async () => {
    const deepScene = await openDeep();
    const { character } = deepScene.join("ada", 0, 0);
    give(deepScene, character, Material.Sulfur, 5);
    knockOut(deepScene, character);
    expect(character.get(DroppedBagTrait)?.bag).toBeDefined();
    //  Up and down again between two steps, as a revive late in one step
    //  and a blow early in the next land, so no pass of the drop sees the
    //  character standing.
    const writer = requireAuthority(deepScene.world);
    removeTrait(writer, character, DownedTrait);
    dealHealing(writer, character, { amount: 50 });
    dealDamage(writer, character, { amount: 100 });
    deepScene.step(0.1);
    expect(character.has(DownedTrait)).toBe(true);
    expect(readCargoBags(deepScene.world)).toHaveLength(1);
    expect(character.has(DroppedBagTrait)).toBe(false);
});

it("opens a cargo bag in the inventory window on an opener's E, take-only, and on no stranger's", async () => {
    const deepScene = await openDeep();
    const ada = deepScene.join("ada", 20, 0);
    const cy = deepScene.join("cy", 21, 0);
    const bo = deepScene.join("bo", 40, 0);
    plantShared(deepScene, -20, 20, [
        readPlayerId(ada.player),
        readPlayerId(cy.player),
    ]);
    give(deepScene, ada.character, Material.Sulfur, 10);
    knockOut(deepScene, ada.character);
    const bag = readOneBag(deepScene);
    expect(bag.get(StorageTrait)?.takeOnly).toBe(true);
    deepScene.moveTo(bo.character, 20.5, 1);
    pressInteract(deepScene.world, cy.character, bag, { clicked: true });
    pressInteract(deepScene.world, bo.character, bag, { clicked: true });
    deepScene.step(1 / 60);
    expect(cy.character.get(StorageSessionTrait)?.storage).toBe(bag);
    expect(bo.character.has(StorageSessionTrait)).toBe(false);
    //  The room tells Bo alone why.
    expect(
        readHeldEvents(deepScene.world, OpenRefusedEvent, { entity: bag }),
    ).toEqual([{ reason: OpenRefusal.NotOpener }]);
});

it("gives a cargo bag a checkpoint brought back with its storage its opener rule before its first tick's commands", async () => {
    const deepScene = await openDeep();
    const ada = deepScene.join("ada", 20, 0);
    const bo = deepScene.join("bo", 20.5, 1);
    plantShared(deepScene, -20, 20, [readPlayerId(ada.player)]);
    plantShared(deepScene, -40, 20, [readPlayerId(bo.player)]);
    const sulfur = { item: Material.Sulfur, count: 3 };
    //  As a checkpoint brings a bag back: its storage stands, and its rule,
    //  a function no checkpoint keeps, was never given on this world.
    const bag = spawn(requireAuthority(deepScene.world), {
        position: [20, 0, 0],
        traits: [
            CargoBagTrait({
                owner: readPlayerId(ada.player),
                ownerName: "ada",
                expiresAtSeconds: start + cargoBagSeconds,
                stacks: [sulfur],
                ownerOnly: false,
            }),
            StorageTrait({ stacks: [sulfur], slots: 1, takeOnly: true }),
        ],
    });
    //  Bo's open, taken in the continued world's first step.
    writeCommand(requireAuthority(deepScene.world), bo.player, {
        command: inventory.commands.open,
        payload: { storage: bag },
        entity: bo.character,
    });
    deepScene.step(1 / 60);
    expect(bo.character.get(StorageSessionTrait)?.storage ?? null).toBeNull();
});

it("keeps an owner-only cargo bag open to its owner alone, refusing groupmates and strangers", async () => {
    const deepScene = await openDeep();
    const ada = deepScene.join("ada", 20, 0);
    const cy = deepScene.join("cy", 21, 0);
    const bo = deepScene.join("bo", 20.5, 1);
    plantShared(deepScene, -20, 20, [
        readPlayerId(ada.player),
        readPlayerId(cy.player),
    ]);
    const bag = spawnCargoBag(requireAuthority(deepScene.world), {
        position: { x: 20, y: 0, z: 0 },
        owner: readPlayerId(ada.player),
        ownerName: "ada",
        expiresAtSeconds: start + cargoBagSeconds,
        stacks: [{ item: Material.Wood, count: 15 }],
        ownerOnly: true,
    });
    deepScene.step(0.1);

    expect(
        isCargoBagOpener(deepScene.world, bag, readPlayerId(ada.player)),
    ).toBe(true);
    expect(
        isCargoBagOpener(deepScene.world, bag, readPlayerId(cy.player)),
    ).toBe(false);
    expect(
        isCargoBagOpener(deepScene.world, bag, readPlayerId(bo.player)),
    ).toBe(false);

    pressInteract(deepScene.world, cy.character, bag, { clicked: true });
    pressInteract(deepScene.world, bo.character, bag, { clicked: true });
    deepScene.step(1 / 60);
    expect(cy.character.has(StorageSessionTrait)).toBe(false);
    expect(bo.character.has(StorageSessionTrait)).toBe(false);
    expect(
        readHeldEvents(deepScene.world, OpenRefusedEvent, { entity: bag }),
    ).toEqual([
        { reason: OpenRefusal.OwnerOnly },
        { reason: OpenRefusal.OwnerOnly },
    ]);

    expect(take(deepScene, ada.player, bag)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(countItem(ada.character, Material.Wood)).toBe(15);
    expect(bag.isAlive()).toBe(false);
});
