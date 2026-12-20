// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    addOrSetTrait,
    box,
    CommandRefusal,
    CommandStatus,
    cosine,
    DamagedEvent,
    DownedTrait,
    findCharacter,
    findCommandResult,
    HealthTrait,
    isCharacterClearAt,
    measureLength,
    quaternionToYaw,
    readGameSeconds,
    readPlayerId,
    readUnixSeconds,
    Refusal,
    requireAuthority,
    RespawnTrait,
    setRespawnPoint,
    setTrait,
    sine,
    spawn,
    StuckTrait,
    TargetableTrait,
    teleport,
    TransformTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import { Vector3 } from "three";
import { CastingTrait } from "@spawnite/engine/abilities";
import {
    addItem,
    countItem,
    removeItem,
    StorageSessionTrait,
} from "@spawnite/engine/inventory";
import {
    addPlayer,
    pressInteract,
    readHeldEvents,
    readWritableWorld,
    setCreatorClaim,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { deep } from "../../src/deep/deep.plugin";
import {
    characterClearanceMetres,
    homeEdgeOffsetMetres,
    HomeStandKind,
    isHomeRespawnPointKept,
    listHomeEdgeSpots,
    resolveHomeStand,
    resolveHomeStandDestination,
} from "../../src/deep/homeRing";
import { readLanternLights } from "../../src/lantern/lantern";
import { knockoutSeconds, readPineStand } from "../../src/deep/knockout";
import {
    freeRespawnCooldownSeconds,
    FreeRespawnTrait,
    isFreeRespawnReady,
    readRespawnMode,
    RespawnMode,
    RespawnRefusal,
} from "../../src/deep/respawn";
import { WardDeathTrait } from "../../src/deep/wardDeath";
import {
    Material,
    readMaterialStack,
    Tool,
} from "../../src/gathering/resources";
import { readRespawnRowLabel } from "../../src/hud/RespawnConfirm";
import { BenchItem } from "../../src/lantern/benchItem";
import { CraftQueueTrait, readCraftQueue } from "../../src/lantern/craftQueue";
import {
    commonBite,
    createClawTraits,
    throwerBrand,
} from "../../src/night/claw";
import { dawnSeconds } from "../../src/night/clock";
import { readGroundHeight } from "../../src/night/ground";
import {
    outsideRespawnHealth,
    outsideRespawnSeconds,
} from "../../src/night/table";
import { OpenRefusal, OpenRefusedEvent } from "../../src/inventory/openRefused";
import { readPostSpot } from "../../src/pine/bell";
import { findPineSiege } from "../../src/pine/event";
import { isInPineDark } from "../../src/pine/rules";
import { gameValley } from "../../src/lantern/valley";
import { PineFallTrait } from "../../src/pine/fight";
import { isCargoBagOpener, readCargoBags } from "../../src/pvp/cargo";
import { CargoBagTrait } from "../../src/pvp/traits";
import { isInPvpZone, isPastHomeLine } from "../../src/pvp/zone";
import { spawnTestLantern } from "../group/fixtures";
import { readFirstDusks } from "../../src/night/firstDusk";
import { openNight } from "../night/scene";
import { writeStart } from "../night/startNight";
import { openWardNight } from "../night/wardNight";
import { pastLine, wedgeMiddleDegrees } from "../pastLine";
import { runPlayAction } from "../pine/playAction";
import { openDeep, spawnPoint, start, type DeepScene } from "./scene";

//  The cases stand characters at and past a level-1 home's light, placed
//  for 12 m, so the light stays 12 m here: the respawn is what they test,
//  not the light's size.
vi.mock("../../src/lantern/land", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/lantern/land")>()),
    firstLightRadius: 12,
}));

/** Metres on the ground from `character`'s feet to `x`, `z`. */
function readAway(character: Entity, x: number, z: number) {
    const feet = character.get(TransformTrait)?.position;
    if (!feet) throw new Error("The character has no place.");
    return measureLength(feet.x - x, feet.z - z);
}

/** Whether `character` stands on the strips at the edge of the light of
 *  the lantern at `x`, `z`, facing it. */
function isAtHomeEdge(
    deepScene: DeepScene,
    character: Entity,
    x: number,
    z: number,
) {
    const light = readLanternLights(deepScene.world).find(
        ({ position }) => measureLength(position.x - x, position.z - z) < 0.01,
    );
    const transform = character.get(TransformTrait);
    if (!light || !transform) return false;
    const away = readAway(character, x, z);
    const yaw = quaternionToYaw(transform.rotation);
    const inward =
        (-sine(yaw) * (x - transform.position.x) +
            -cosine(yaw) * (z - transform.position.z)) /
        away;
    return (
        Math.abs(away - light.radius) <= homeEdgeOffsetMetres + 0.05 &&
        inward > 0.95
    );
}

/** Total count of `item` across `character`'s bag and every cargo bag in the world. */
function countTotalItem(deepScene: DeepScene, character: Entity, item: string) {
    let total = countItem(character, item);
    for (const bag of readCargoBags(deepScene.world))
        for (const stack of bag.get(CargoBagTrait)?.stacks ?? [])
            if (stack?.item === item) total += stack.count;
    return total;
}

/** Spawns a solid pillar collider at `x`, `z` to block candidate spots. */
function spawnBlocker(
    deepScene: DeepScene,
    x: number,
    z: number,
    width = 1.2,
    height = 12,
) {
    const groundY = readGroundHeight(deepScene.world, x, z);
    return spawn(requireAuthority(deepScene.world), {
        position: [x, groundY + 1, z],
        collider: {
            shape: box({ size: [width, height, width] }),
        },
    });
}

/** Fills every general bag slot of `character` with full stacks of `item`
 *  until no more of `item` can fit (locked heal slots remain reserved). */
function fillEmptyBagSlots(
    deepScene: DeepScene,
    character: Entity,
    item: Material,
) {
    const writer = requireAuthority(deepScene.world);
    const stack = readMaterialStack(item);
    for (let attempt = 0; attempt < 60; attempt++) {
        const before = countItem(character, item);
        addItem(writer, character, { item, count: stack });
        if (countItem(character, item) === before) break;
    }
    const checkBefore = countItem(character, item);
    addItem(writer, character, { item, count: 1 });
    expect(countItem(character, item)).toBe(checkBefore);
}

describe("the Respawn command", () => {
    it("gives one free valley respawn every 4 hours, standing at the edge of the home's light facing the lantern and keeping full bag and craft queue", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 25, 5);
        deepScene.plant(10, 10, readPlayerId(player));
        deepScene.step(0.1);

        //  Fill the bag completely with cargo and non-cargo, and queue a craft order.
        const writer = requireAuthority(deepScene.world);
        addItem(writer, character, { item: Material.Wood, count: 120 });
        addItem(writer, character, { item: Material.Sulfur, count: 15 });
        addItem(writer, character, { item: Material.Ore, count: 8 });
        fillEmptyBagSlots(deepScene, character, Material.Wood);
        const woodBefore = countItem(character, Material.Wood);
        removeItem(writer, character, { item: Material.Wood, count: 6 });
        addOrSetTrait(writer, character, CraftQueueTrait, {
            orders: [
                {
                    id: 1,
                    item: BenchItem.Bandage,
                    count: 2,
                    made: 1,
                    cost: { [Material.Wood]: 3 },
                    carried: 0,
                    traded: null,
                    slot: -1,
                    startedAtSeconds: start,
                },
            ],
            nextId: 2,
            isWaiting: false,
        });
        expect(readCraftQueue(character).orders).toHaveLength(1);
        expect(isFreeRespawnReady(deepScene.world, player)).toBe(true);
        expect(readRespawnMode(deepScene.world, player, character)).toBe(
            RespawnMode.Free,
        );
        expect(readRespawnRowLabel(RespawnMode.Free)).toBe(
            "Respawn: keep everything",
        );

        //  Damage character below full health before free respawn to prove restoration.
        setTrait(writer, character, HealthTrait, { current: 35 });
        expect(character.get(HealthTrait)?.current).toBe(35);

        const result = deepScene.ask(player, "respawn");
        expect(result).toMatchObject({ status: CommandStatus.Accepted });
        expect(character.has(DownedTrait)).toBe(false);
        expect(character.get(HealthTrait)?.current).toBe(
            character.get(HealthTrait)?.maximum,
        );
        expect(character.has(StuckTrait)).toBe(false);

        //  Stands at the edge of the home's light, facing the lantern.
        expect(isAtHomeEdge(deepScene, character, 10, 10)).toBe(true);

        //  Kept everything: no cargo bag dropped, craft queue intact, tools kept.
        expect(readCargoBags(deepScene.world)).toHaveLength(0);
        expect(countItem(character, Material.Wood)).toBe(woodBefore - 6);
        expect(countItem(character, Material.Sulfur)).toBe(15);
        expect(countItem(character, Material.Ore)).toBe(8);
        expect(countItem(character, Tool.Axe)).toBe(1);
        expect(readCraftQueue(character).orders).toHaveLength(1);

        //  The 4-hour clock is now stamped on the player's record.
        expect(isFreeRespawnReady(deepScene.world, player)).toBe(false);
        expect(player.get(FreeRespawnTrait)?.nextFreeAtSeconds).toBeGreaterThan(
            start + freeRespawnCooldownSeconds - 1,
        );
        expect(readRespawnMode(deepScene.world, player, character)).toBe(
            RespawnMode.ValleyDrop,
        );
        expect(readRespawnRowLabel(RespawnMode.ValleyDrop)).toBe(
            "Respawn: your cargo drops here",
        );
    });

    it("drops an owner-only bag on a second valley respawn within 4 hours, cancels cargo and non-cargo crafts with no dupes or losses, and restores free after 4 hours", async () => {
        const deepScene = await openDeep();
        const ada = deepScene.join("ada", 25, 5);
        const cy = deepScene.join("cy", 25.5, 5.5);
        spawnTestLantern(readWritableWorld(deepScene.world), {
            position: [10, 0, 10],
            emptyAtSeconds: start + 86_400,
            planter: readPlayerId(ada.player),
            members: [readPlayerId(ada.player), readPlayerId(cy.player)],
        });
        deepScene.step(0.1);

        //  Spend the first free valley respawn.
        expect(deepScene.ask(ada.player, "respawn")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        //  Wait past rate limit (2 s) and walk back out to (25, 5).
        deepScene.step(3);
        deepScene.moveTo(ada.character, 25, 5);

        //  Fill bag completely and queue a craft order with wood so refund + cargo both drop.
        const writer = requireAuthority(deepScene.world);
        addItem(writer, ada.character, { item: Material.Wood, count: 60 });
        addItem(writer, ada.character, { item: Material.Sulfur, count: 9 });
        fillEmptyBagSlots(deepScene, ada.character, Material.Ore);
        const totalWoodBefore = countItem(ada.character, Material.Wood);
        const totalOreBefore = countItem(ada.character, Material.Ore);
        removeItem(writer, ada.character, { item: Material.Wood, count: 12 });
        addOrSetTrait(writer, ada.character, CraftQueueTrait, {
            orders: [
                {
                    id: 1,
                    item: BenchItem.Bandage,
                    count: 4,
                    made: 1,
                    cost: { [Material.Wood]: 3 },
                    carried: 0,
                    traded: null,
                    slot: -1,
                    startedAtSeconds: start + 3,
                },
            ],
            nextId: 2,
            isWaiting: false,
        });

        //  Second respawn within 4 hours drops an owner-only bag and stands Ada at home.
        expect(deepScene.ask(ada.player, "respawn")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(ada.character.has(DownedTrait)).toBe(false);
        expect(isAtHomeEdge(deepScene, ada.character, 10, 10)).toBe(true);
        expect(readCraftQueue(ada.character).orders).toHaveLength(0);

        const bags = readCargoBags(deepScene.world);
        expect(bags).toHaveLength(1);
        const [bag] = bags;
        expect(bag.get(CargoBagTrait)?.ownerOnly).toBe(true);
        const bagAt = bag.get(TransformTrait)!.position;
        expect(measureLength(bagAt.x - 25, bagAt.z - 5)).toBeLessThan(1.5);

        //  Zero items duped or lost: all wood (including refunded craft order) and sulfur moved to bag, ore and tools stayed.
        expect(countItem(ada.character, Material.Wood)).toBe(0);
        expect(countItem(ada.character, Material.Sulfur)).toBe(0);
        expect(countTotalItem(deepScene, ada.character, Material.Wood)).toBe(
            totalWoodBefore,
        );
        expect(countTotalItem(deepScene, ada.character, Material.Sulfur)).toBe(
            9,
        );
        expect(countItem(ada.character, Material.Ore)).toBe(totalOreBefore);
        expect(countItem(ada.character, Tool.Axe)).toBe(1);

        //  Groupmate Cy cannot open Ada's owner-only bag, and receives OwnerOnly refusal.
        expect(
            isCargoBagOpener(deepScene.world, bag, readPlayerId(cy.player)),
        ).toBe(false);
        expect(
            isCargoBagOpener(deepScene.world, bag, readPlayerId(ada.player)),
        ).toBe(true);
        pressInteract(deepScene.world, cy.character, bag, { clicked: true });
        deepScene.step(1 / 60);
        expect(cy.character.has(StorageSessionTrait)).toBe(false);
        expect(
            readHeldEvents(deepScene.world, OpenRefusedEvent, { entity: bag }),
        ).toEqual([{ reason: OpenRefusal.OwnerOnly }]);

        //  A non-free valley respawn also cancels a non-cargo-cost craft order (zero cargo held).
        deepScene.step(3);
        deepScene.moveTo(ada.character, 20, 5);
        removeItem(writer, ada.character, { item: Material.Ore, count: 4 });
        addOrSetTrait(writer, ada.character, CraftQueueTrait, {
            orders: [
                {
                    id: 2,
                    item: BenchItem.Bandage,
                    count: 2,
                    made: 1,
                    cost: { [Material.Ore]: 2 },
                    carried: 0,
                    traded: null,
                    slot: -1,
                    startedAtSeconds: start + 6,
                },
            ],
            nextId: 3,
            isWaiting: false,
        });
        expect(deepScene.ask(ada.player, "respawn")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(readCraftQueue(ada.character).orders).toHaveLength(0);
        expect(countItem(ada.character, Material.Ore)).toBe(totalOreBefore);

        //  Full bag + queued equipment refit: traded equipment never overflows
        //  into a 10-minute dropped bag. With cargo in the bag, clearing cargo
        //  gives the traded tool back into the bag immediately while overflow
        //  wood goes to the dropped bag. With a 100% full non-cargo bag, the
        //  traded tool is retained and returns as soon as a bag slot opens.
        deepScene.step(3);
        deepScene.moveTo(ada.character, 21, 5);
        //  Trade away Ada's Axe, then pack every slot with Ore so zero slots remain.
        removeItem(writer, ada.character, { item: Tool.Axe, count: 1 });
        expect(countItem(ada.character, Tool.Axe)).toBe(0);
        fillEmptyBagSlots(deepScene, ada.character, Material.Ore);
        const fullNonCargoOre = countItem(ada.character, Material.Ore);
        addOrSetTrait(writer, ada.character, CraftQueueTrait, {
            orders: [
                {
                    id: 3,
                    item: BenchItem.Bandage,
                    count: 2,
                    made: 1,
                    cost: { [Material.Wood]: 10 },
                    carried: 0,
                    traded: Tool.Axe,
                    slot: -1,
                    startedAtSeconds: start + 9,
                },
            ],
            nextId: 4,
            isWaiting: false,
        });
        expect(deepScene.ask(ada.player, "respawn")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(readCraftQueue(ada.character).orders).toHaveLength(0);
        //  The dropped bag holds the overflow wood, never the traded Axe.
        const refitBags = readCargoBags(deepScene.world);
        const bagAxeCount = refitBags.reduce(
            (sum, entity) =>
                sum +
                (entity.get(CargoBagTrait)?.stacks ?? []).reduce(
                    (bagSum, stack) =>
                        bagSum + (stack?.item === Tool.Axe ? stack.count : 0),
                    0,
                ),
            0,
        );
        expect(bagAxeCount).toBe(0);
        expect(countTotalItem(deepScene, ada.character, Material.Wood)).toBe(
            totalWoodBefore + 20,
        );
        //  Once a bag slot opens, the retained Axe returns automatically.
        removeItem(writer, ada.character, {
            item: Material.Ore,
            count: readMaterialStack(Material.Ore),
        });
        expect(countItem(ada.character, Material.Ore)).toBeLessThan(
            fullNonCargoOre,
        );
        deepScene.step(1.2);
        expect(countItem(ada.character, Tool.Axe)).toBe(1);

        //  After 4 real hours, free valley respawn is ready again.
        deepScene.jumpUnix(freeRespawnCooldownSeconds + 1);
        expect(isFreeRespawnReady(deepScene.world, ada.player)).toBe(true);
        deepScene.step(3);
        addItem(writer, ada.character, { item: Material.Wood, count: 25 });
        deepScene.moveTo(ada.character, 22, 0);
        expect(deepScene.ask(ada.player, "respawn")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(countItem(ada.character, Material.Wood)).toBe(25);
        //  The old bag expired hours ago and the free respawn dropped none.
        expect(readCargoBags(deepScene.world)).toHaveLength(0);
    });

    it("drops a group-openable bag in the Deep and an open-to-all bag in the PvP zone without spending the free respawn", async () => {
        const deepScene = await openDeep({ map: "forest-edge" });
        const ada = deepScene.join("ada", 0, 0);
        const cy = deepScene.join("cy", 5, 0);
        const bo = deepScene.join("bo", 10, 0);
        spawnTestLantern(readWritableWorld(deepScene.world), {
            position: [10, readGroundHeight(deepScene.world, 10, 10), 10],
            emptyAtSeconds: start + 86_400,
            planter: readPlayerId(ada.player),
            members: [readPlayerId(ada.player), readPlayerId(cy.player)],
        });
        deepScene.step(0.1);

        //  1. Deep (outside PvP wedge).
        const deepSpot = pastLine(wedgeMiddleDegrees + 180, 40);
        expect(isPastHomeLine(deepSpot)).toBe(true);
        expect(isInPvpZone(deepSpot)).toBe(false);
        const writer = requireAuthority(deepScene.world);
        addItem(writer, ada.character, { item: Material.Sulfur, count: 6 });
        teleport(writer, ada.character, {
            position: {
                x: deepSpot.x,
                y:
                    readGroundHeight(deepScene.world, deepSpot.x, deepSpot.z) +
                    0.2,
                z: deepSpot.z,
            },
            keepVelocity: false,
        });
        deepScene.step(0.1);
        expect(
            readRespawnMode(deepScene.world, ada.player, ada.character),
        ).toBe(RespawnMode.DeepDrop);
        expect(deepScene.ask(ada.player, "respawn")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(ada.character.has(DownedTrait)).toBe(false);
        expect(isAtHomeEdge(deepScene, ada.character, 10, 10)).toBe(true);
        //  Free respawn was NOT spent.
        expect(isFreeRespawnReady(deepScene.world, ada.player)).toBe(true);
        const [deepBag] = readCargoBags(deepScene.world);
        expect(deepBag.get(CargoBagTrait)?.ownerOnly).toBe(false);
        expect(
            isCargoBagOpener(deepScene.world, deepBag, readPlayerId(cy.player)),
        ).toBe(true);
        expect(
            isCargoBagOpener(deepScene.world, deepBag, readPlayerId(bo.player)),
        ).toBe(false);

        //  2. PvP zone: confirming DeepDrop after stepping into PvP is refused `changed`,
        //     while confirming PvpDrop drops a bag open to any rival stranger and keeps free clock unspent.
        deepScene.step(3);
        const pvpSpot = pastLine(wedgeMiddleDegrees, 40);
        expect(isInPvpZone(pvpSpot)).toBe(true);
        addItem(writer, ada.character, { item: Material.Ember, count: 4 });
        teleport(writer, ada.character, {
            position: {
                x: pvpSpot.x,
                y:
                    readGroundHeight(deepScene.world, pvpSpot.x, pvpSpot.z) +
                    0.2,
                z: pvpSpot.z,
            },
            keepVelocity: false,
        });
        deepScene.step(0.1);
        expect(
            readRespawnMode(deepScene.world, ada.player, ada.character),
        ).toBe(RespawnMode.PvpDrop);
        const staleDeepConfirm = writeCommand(writer, ada.player, {
            command: deep.commands.respawn,
            payload: { mode: RespawnMode.DeepDrop },
        });
        deepScene.step(0.1);
        expect(
            findCommandResult(deepScene.world, ada.player, staleDeepConfirm),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: RespawnRefusal.Changed,
        });
        expect(countItem(ada.character, Material.Ember)).toBe(4);
        deepScene.step(3);
        expect(deepScene.ask(ada.player, "respawn")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(ada.character.has(DownedTrait)).toBe(false);
        expect(isFreeRespawnReady(deepScene.world, ada.player)).toBe(true);
        const pvpBag = readCargoBags(deepScene.world).find(
            (bag) => bag !== deepBag,
        );
        expect(pvpBag).toBeDefined();
        expect(pvpBag!.get(CargoBagTrait)?.ownerOnly).toBe(false);
        expect(
            isCargoBagOpener(deepScene.world, pvpBag!, readPlayerId(bo.player)),
        ).toBe(true);

        //  PvP respawn preserves the pre-existing refund-before-takeCargo order:
        //  with a full bag holding wood and a queued ore order, refunding runs
        //  against the full bag so overflow ore drops in the PvP bag rather than
        //  claiming slots cleared by wood.
        deepScene.step(3);
        teleport(writer, ada.character, {
            position: {
                x: pvpSpot.x,
                y:
                    readGroundHeight(deepScene.world, pvpSpot.x, pvpSpot.z) +
                    0.2,
                z: pvpSpot.z,
            },
            keepVelocity: false,
        });
        deepScene.step(0.1);
        addItem(writer, ada.character, { item: Material.Wood, count: 10 });
        fillEmptyBagSlots(deepScene, ada.character, Material.Ore);
        addOrSetTrait(writer, ada.character, CraftQueueTrait, {
            orders: [
                {
                    id: 10,
                    item: BenchItem.Bandage,
                    count: 1,
                    made: 1,
                    cost: { [Material.Ore]: 2 },
                    carried: 0,
                    traded: null,
                    slot: -1,
                    startedAtSeconds: start + 10,
                },
            ],
            nextId: 11,
            isWaiting: false,
        });
        const bagsBeforePvpRefund = readCargoBags(deepScene.world).length;
        expect(deepScene.ask(ada.player, "respawn")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        const pvpRefundBags = readCargoBags(deepScene.world);
        expect(pvpRefundBags.length).toBe(bagsBeforePvpRefund + 1);
        const latestPvpBag = pvpRefundBags[pvpRefundBags.length - 1];
        expect(
            (latestPvpBag.get(CargoBagTrait)?.stacks ?? []).some(
                (stack) => stack?.item === Material.Ore && stack.count === 2,
            ),
        ).toBe(true);
        expect(isFreeRespawnReady(deepScene.world, ada.player)).toBe(true);
    }, 60_000);

    it("stands at the home's edge clear of colliders and of each other, past a post walled in on four sides, and beside the Pine with every spot blocked", async () => {
        const deepScene = await openDeep();
        const ada = deepScene.join("ada", 25, 5);
        const cy = deepScene.join("cy", 22, 8);
        spawnTestLantern(readWritableWorld(deepScene.world), {
            position: [10, 0, 10],
            emptyAtSeconds: start + 86_400,
            planter: readPlayerId(ada.player),
            members: [readPlayerId(ada.player), readPlayerId(cy.player)],
        });
        deepScene.step(0.1);
        const [light] = readLanternLights(deepScene.world);
        const outside = light.radius + homeEdgeOffsetMetres;

        //  Block half the strip past the edge; two respawns at once stand
        //  clear of the blocks and of each other.
        for (let angle = 0; angle < Math.PI; angle += Math.PI / 12)
            spawnBlocker(
                deepScene,
                10 + Math.cos(angle) * outside,
                10 + Math.sin(angle) * outside,
                1.4,
            );
        deepScene.step(0.1);
        const writer = requireAuthority(deepScene.world);
        const respawnBoth = (mode: RespawnMode) => {
            const adaId = writeCommand(writer, ada.player, {
                command: deep.commands.respawn,
                payload: { mode },
            });
            const cyId = writeCommand(writer, cy.player, {
                command: deep.commands.respawn,
                payload: { mode },
            });
            deepScene.step(0.1);
            for (const [who, id] of [
                [ada, adaId],
                [cy, cyId],
            ] as const) {
                expect(
                    findCommandResult(deepScene.world, who.player, id),
                ).toMatchObject({ status: CommandStatus.Accepted });
                expect(who.character.has(DownedTrait)).toBe(false);
                expect(who.character.has(StuckTrait)).toBe(false);
                expect(isAtHomeEdge(deepScene, who.character, 10, 10)).toBe(
                    true,
                );
                const at = who.character.get(TransformTrait)!.position;
                expect(
                    isCharacterClearAt(deepScene.world, who.character, at),
                ).toBe(true);
            }
            const adaAt = ada.character.get(TransformTrait)!.position;
            const cyAt = cy.character.get(TransformTrait)!.position;
            expect(
                measureLength(adaAt.x - cyAt.x, adaAt.z - cyAt.z),
            ).toBeGreaterThanOrEqual(characterClearanceMetres);
        };
        respawnBoth(RespawnMode.Free);
        deepScene.step(3);
        deepScene.moveTo(ada.character, 25, 5);
        deepScene.moveTo(cy.character, 22, 8);
        respawnBoth(RespawnMode.ValleyDrop);

        //  A downed player's reserved spot, and a downed body lying on the
        //  first pick, are each avoided by the next pick of the same seed.
        const home = { position: { x: 40, z: 40 }, radius: 12 };
        const pick = () =>
            resolveHomeStandDestination({
                world: deepScene.world,
                home,
                pine: readPineStand(deepScene.world),
                player: ada.player,
                character: ada.character,
                seed: 777,
            });
        const pinned = pick();
        deepScene.knockOut(cy.character);
        setRespawnPoint(writer, cy.player, pinned);
        const shifted = pick();
        expect(
            measureLength(
                shifted.position.x - pinned.position.x,
                shifted.position.z - pinned.position.z,
            ),
        ).toBeGreaterThanOrEqual(characterClearanceMetres);
        setRespawnPoint(writer, cy.player, null);
        teleport(writer, cy.character, {
            position: pinned.position,
            keepVelocity: false,
        });
        const aroundBody = pick();
        expect(
            measureLength(
                aroundBody.position.x - pinned.position.x,
                aroundBody.position.z - pinned.position.z,
            ),
        ).toBeGreaterThanOrEqual(characterClearanceMetres);
        //  Different seeds spread over the edge.
        const spread = new Set(
            [101, 202, 303, 404].map((seed) => {
                const { position } = resolveHomeStandDestination({
                    world: deepScene.world,
                    home: { position: { x: 30, z: -30 }, radius: 12 },
                    pine: readPineStand(deepScene.world),
                    player: ada.player,
                    character: ada.character,
                    seed,
                });
                return `${position.x.toFixed(1)},${position.z.toFixed(1)}`;
            }),
        );
        expect(spread.size).toBeGreaterThan(1);

        //  Every spot on both strips blocked, the land inside them clear:
        //  beside the Pine, never on a ring nearer the post.
        const ringed = { position: { x: -40, z: 40 }, radius: 12 };
        for (const spot of listHomeEdgeSpots(ringed, 555))
            spawnBlocker(deepScene, spot.x, spot.z);
        deepScene.step(0.1);
        expect(
            resolveHomeStand({
                world: deepScene.world,
                home: ringed,
                pine: readPineStand(deepScene.world),
                player: ada.player,
                character: ada.character,
                seed: 555,
            }).kind,
        ).toBe(HomeStandKind.Pine);

        //  The real post, walled in on four sides with no door: a knockout
        //  stands the keeper at the edge, outside the walls, clear.
        const walledHome = await openDeep({ map: "forest-edge" });
        const walled = walledHome.join("walled", 25, 5);
        const postY = readGroundHeight(walledHome.world, -10, 10);
        spawnTestLantern(readWritableWorld(walledHome.world), {
            position: [-10, postY, 10],
            isPrefab: true,
            leader: readPlayerId(walled.player),
            emptyAtSeconds: start + 86_400,
        });
        for (const [x, z, sizeX, sizeZ] of [
            [-10, 12, 4.4, 0.2],
            [-10, 8, 4.4, 0.2],
            [-12, 10, 0.2, 4.4],
            [-8, 10, 0.2, 4.4],
        ] as const)
            spawn(requireAuthority(walledHome.world), {
                position: [
                    x,
                    readGroundHeight(walledHome.world, x, z) + 1.25,
                    z,
                ],
                collider: { shape: box({ size: [sizeX, 2.5, sizeZ] }) },
            });
        walledHome.step(0.1);
        walledHome.knockOut(walled.character);
        expect(walledHome.ask(walled.player, "giveUp")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        const stood = walled.character.get(TransformTrait)!.position;
        expect(walled.character.has(DownedTrait)).toBe(false);
        expect(isAtHomeEdge(walledHome, walled.character, -10, 10)).toBe(true);
        expect(
            Math.max(Math.abs(stood.x + 10), Math.abs(stood.z - 10)),
        ).toBeGreaterThan(2.2);
        expect(
            isCharacterClearAt(walledHome.world, walled.character, stood),
        ).toBe(true);

        //  Every spot round the home blocked, by a block taller than the
        //  ground's rise under it: the keeper stands clear beside the Pine.
        const [walledLight] = readLanternLights(walledHome.world);
        const across = (walledLight.radius + homeEdgeOffsetMetres + 1) * 2;
        spawn(requireAuthority(walledHome.world), {
            position: [-10, postY, 10],
            collider: { shape: box({ size: [across, 40, across] }) },
        });
        walledHome.step(3);
        const pine = readPineStand(walledHome.world);
        expect(
            resolveHomeStand({
                world: walledHome.world,
                home: walledLight,
                pine,
                player: walled.player,
                character: walled.character,
                seed: 9,
            }).kind,
        ).toBe(HomeStandKind.Pine);
        walledHome.moveTo(walled.character, 25, 5);
        walledHome.jumpUnix(freeRespawnCooldownSeconds + 1);
        expect(walledHome.ask(walled.player, "respawn")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        const lastResort = walled.character.get(TransformTrait)!.position;
        expect(readAway(walled.character, pine.x, pine.z)).toBeLessThan(8);
        expect(walled.character.has(StuckTrait)).toBe(false);
        expect(
            isCharacterClearAt(walledHome.world, walled.character, lastResort),
        ).toBe(true);
    }, 60_000);

    it("stands a player inside the light's edge while a home bell's dark stands past it, at noon", async () => {
        const night = await openNight({ second: dawnSeconds + 300 });
        const [home] = readLanternLights(night.world);
        const pick = () =>
            resolveHomeStand({
                world: night.world,
                home,
                pine: readPineStand(night.world),
                player: null,
                character: null,
                seed: 5,
            });
        const readStandAway = () => {
            const { position } = pick().point;
            return measureLength(
                position.x - home.position.x,
                position.z - home.position.z,
            );
        };
        expect(pick().kind).toBe(HomeStandKind.Edge);
        expect(readStandAway()).toBeGreaterThan(home.radius);
        const ada = addPlayer(night.world, {
            name: "ada",
            account: "ada",
            controlled: spawnBareCharacter(night.world, {
                position: new Vector3(2, 0, 0),
                facing: 0,
                health: HealthTrait.schema,
            }),
        });
        night.step(1 / 60);
        writeStart(night.world, ada);
        night.step(1 / 60);
        expect(readFirstDusks(night.world)).toHaveLength(1);
        expect(pick().kind).toBe(HomeStandKind.Edge);
        expect(readStandAway()).toBeLessThan(home.radius);
    }, 60_000);

    it("stands at the Pine with a dark home and at the spawn with no group", async () => {
        const deepScene = await openDeep({ map: "forest-edge" });
        const solo = deepScene.join("solo", 25, 5);
        expect(deepScene.ask(solo.player, "respawn")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(
            readAway(solo.character, spawnPoint[0], spawnPoint[2]),
        ).toBeLessThan(3);

        const dark = deepScene.join("dark", 25, 10);
        deepScene.plant(10, 10, readPlayerId(dark.player), { isLit: false });
        deepScene.step(0.1);
        expect(deepScene.ask(dark.player, "respawn")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        const pine = readPineStand(deepScene.world);
        expect(readAway(dark.character, pine.x, pine.z)).toBeLessThan(5);
    }, 60_000);

    it("refuses double presses, mode mismatch, same-tick lethal hits and already-downed characters without duping cargo", async () => {
        const deepScene = await openDeep();
        const { player, character } = deepScene.join("ada", 25, 5);
        deepScene.plant(10, 10, readPlayerId(player));
        const writer = requireAuthority(deepScene.world);
        addItem(writer, character, { item: Material.Wood, count: 40 });
        deepScene.step(0.1);

        //  Mode mismatch: claiming ValleyDrop while Free is refused `changed`.
        const wrongMode = writeCommand(writer, player, {
            command: deep.commands.respawn,
            payload: { mode: RespawnMode.ValleyDrop },
        });
        deepScene.step(0.1);
        expect(
            findCommandResult(deepScene.world, player, wrongMode),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: RespawnRefusal.Changed,
        });
        expect(isFreeRespawnReady(deepScene.world, player)).toBe(true);

        //  In-step lethal ability blow + Free respawn on the same authoritative
        //  step: `abilities.systems.cast` lands the killing blow before
        //  `respawnOrders` runs, so death wins, respawn is refused `downed`,
        //  and the 4-hour free clock stays unspent.
        deepScene.step(3);
        setTrait(writer, character, HealthTrait, { current: 5 });
        const characterAt = character.get(TransformTrait)!.position;
        //  Spawn caster due south (+Z) with zero yaw (forward -Z)
        //  so it faces directly at `character` inside `commonBite`'s 60° arc.
        spawn(writer, {
            position: [characterAt.x, characterAt.y, characterAt.z + 0.8],
            rotation: [0, 0, 0],
            traits: [
                TargetableTrait,
                ...createClawTraits(commonBite),
                HealthTrait({ current: 10, maximum: 10 }),
                CastingTrait({
                    ability: commonBite.name,
                    target: character,
                    releaseAtSeconds: readGameSeconds(deepScene.world),
                    castSeconds: commonBite.settings.castSeconds,
                }),
            ],
        });
        expect(character.get(HealthTrait)?.current).toBe(5);
        const sameTick = writeCommand(writer, player, {
            command: deep.commands.respawn,
            payload: { mode: RespawnMode.Free },
        });
        deepScene.step(1 / 60);
        expect(
            findCommandResult(deepScene.world, player, sameTick),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: Refusal.Downed,
        });
        expect(character.has(DownedTrait)).toBe(true);
        expect(isFreeRespawnReady(deepScene.world, player)).toBe(true);

        //  Flying projectile (thrower's brand): `weapons.systems.flyProjectiles`
        //  stays after `behaviours.systems.reapDead`, so a lethal brand leaves
        //  zero health without `DownedTrait` on its impact tick. A Respawn
        //  queued before the reap tick still sees zero health and refuses
        //  `downed`, leaving the 4-hour free clock unspent; a non-lethal brand
        //  still permits Respawn.
        expect(deepScene.ask(player, "giveUp")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        deepScene.step(3);
        deepScene.moveTo(character, 25, 5);
        const aimAt = character.get(TransformTrait)!.position;
        setTrait(writer, character, HealthTrait, { current: 5 });
        spawn(writer, {
            position: [aimAt.x, aimAt.y, aimAt.z + 0.85],
            rotation: [0, 0, 0],
            traits: [
                TargetableTrait,
                ...createClawTraits(throwerBrand),
                HealthTrait({ current: 10, maximum: 10 }),
                CastingTrait({
                    ability: throwerBrand.name,
                    target: character,
                    isAimKept: true,
                    aimedAt: new Vector3(aimAt.x, aimAt.y + 0.9, aimAt.z),
                    releaseAtSeconds: readGameSeconds(deepScene.world),
                    castSeconds: throwerBrand.settings.castSeconds,
                }),
            ],
        });
        //  Tick 1 releases the brand into flight; tick 2 lands the lethal hit
        //  after `reapDead`, leaving health at 0 without `DownedTrait` yet.
        deepScene.step(1 / 60);
        expect(character.get(HealthTrait)?.current).toBe(5);
        expect(character.has(DownedTrait)).toBe(false);
        deepScene.step(1 / 60);
        expect(character.get(HealthTrait)?.current).toBe(0);
        expect(character.has(DownedTrait)).toBe(false);
        //  Queueing Free respawn before the reap tick still refuses `downed`
        //  and leaves the free clock unspent.
        const brandLethal = writeCommand(writer, player, {
            command: deep.commands.respawn,
            payload: { mode: RespawnMode.Free },
        });
        deepScene.step(1 / 60);
        expect(
            findCommandResult(deepScene.world, player, brandLethal),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: Refusal.Downed,
        });
        expect(character.has(DownedTrait)).toBe(true);
        expect(isFreeRespawnReady(deepScene.world, player)).toBe(true);

        //  Non-lethal flying brand leaves positive health and still permits
        //  Free respawn to stand the character at home at full health.
        expect(deepScene.ask(player, "giveUp")).toMatchObject({
            status: CommandStatus.Accepted,
        });
        deepScene.step(3);
        deepScene.moveTo(character, 25, 5);
        const healthyAt = character.get(TransformTrait)!.position;
        spawn(writer, {
            position: [healthyAt.x, healthyAt.y, healthyAt.z + 0.85],
            rotation: [0, 0, 0],
            traits: [
                TargetableTrait,
                ...createClawTraits(throwerBrand),
                HealthTrait({ current: 10, maximum: 10 }),
                CastingTrait({
                    ability: throwerBrand.name,
                    target: character,
                    isAimKept: true,
                    aimedAt: new Vector3(
                        healthyAt.x,
                        healthyAt.y + 0.9,
                        healthyAt.z,
                    ),
                    releaseAtSeconds: readGameSeconds(deepScene.world),
                    castSeconds: throwerBrand.settings.castSeconds,
                }),
            ],
        });
        deepScene.step(1 / 60);
        expect(character.get(HealthTrait)?.current).toBe(100);
        const hitsBefore = readHeldEvents(deepScene.world, DamagedEvent, {
            entity: character,
        }).length;
        deepScene.step(1 / 60);
        expect(
            readHeldEvents(deepScene.world, DamagedEvent, { entity: character })
                .length,
        ).toBeGreaterThan(hitsBefore);
        expect(character.get(HealthTrait)?.current).toBeGreaterThan(0);
        expect(character.get(HealthTrait)?.current).toBeLessThan(100);
        const brandNonLethal = writeCommand(writer, player, {
            command: deep.commands.respawn,
            payload: { mode: RespawnMode.Free },
        });
        deepScene.step(1 / 60);
        expect(
            findCommandResult(deepScene.world, player, brandNonLethal),
        ).toMatchObject({ status: CommandStatus.Accepted });
        expect(character.has(DownedTrait)).toBe(false);
        expect(character.get(HealthTrait)?.current).toBe(
            character.get(HealthTrait)?.maximum,
        );
        expect(isAtHomeEdge(deepScene, character, 10, 10)).toBe(true);
        expect(isFreeRespawnReady(deepScene.world, player)).toBe(false);

        //  Bring character back out and test double press on cargo drop.
        addItem(writer, character, { item: Material.Wood, count: 40 });
        deepScene.step(3);
        deepScene.moveTo(character, 25, 5);
        deepScene.moveTo(character, 25, 5);

        const first = writeCommand(writer, player, {
            command: deep.commands.respawn,
            payload: { mode: RespawnMode.ValleyDrop },
        });
        const second = writeCommand(writer, player, {
            command: deep.commands.respawn,
            payload: { mode: RespawnMode.ValleyDrop },
        });
        deepScene.step(0.1);

        expect(findCommandResult(deepScene.world, player, first)).toMatchObject(
            { status: CommandStatus.Accepted },
        );
        expect(
            findCommandResult(deepScene.world, player, second),
        ).toMatchObject({
            status: CommandStatus.Refused,
            reason: CommandRefusal.TooFast,
        });
        //  1 earlier bag from the lethal hit + 1 new bag from the valley drop = 2 total, never 3.
        expect(readCargoBags(deepScene.world)).toHaveLength(2);
        expect(countTotalItem(deepScene, character, Material.Wood)).toBe(80);

        //  Already downed is refused `downed`.
        deepScene.step(3);
        deepScene.knockOut(character);
        expect(character.has(DownedTrait)).toBe(true);
        expect(deepScene.ask(player, "respawn")).toMatchObject({
            status: CommandStatus.Refused,
            reason: Refusal.Downed,
        });
    });

    it("follows the home night's knockout rules during a home night without spending the free respawn", async () => {
        const { night, players } = await openWardNight(2);
        const [ada] = players;
        const character = findCharacter(night.world, ada)!;
        for (let attempt = 0; attempt < 60; attempt++) {
            if (
                readRespawnMode(night.world, ada, character) ===
                RespawnMode.HomeNight
            )
                break;
            night.step(0.5);
        }
        expect(readRespawnMode(night.world, ada, character)).toBe(
            RespawnMode.HomeNight,
        );
        expect(readRespawnRowLabel(RespawnMode.HomeNight)).toBe(
            "Respawn: your cargo drops here",
        );

        const id = writeCommand(requireAuthority(night.world), ada, {
            command: deep.commands.respawn,
            payload: { mode: RespawnMode.HomeNight },
        });
        night.step(0.1);
        expect(findCommandResult(night.world, ada, id)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(character.has(DownedTrait)).toBe(true);
        expect(isFreeRespawnReady(night.world, ada)).toBe(true);
    }, 60_000);

    it("follows the Pine fight's fall rules during the Pine fight without spending the free respawn", async () => {
        const night = await openNight({
            second: dawnSeconds + 60,
            lanterns: [],
            pine: true,
            map: "forest-edge",
        });
        const spot = readPostSpot(night.world);
        const character = spawnBareCharacter(night.world, {
            position: new Vector3(spot.x + 120, spot.y, spot.z),
            facing: 0,
            health: HealthTrait.schema,
        });
        const writer = requireAuthority(night.world);
        setTrait(writer, character, RespawnTrait, { seconds: knockoutSeconds });
        const ada = addPlayer(night.world, {
            name: "ada",
            account: "ada",
            controlled: character,
        });
        setCreatorClaim(night.world, ada, true);
        addItem(writer, character, { item: Material.Sulfur, count: 10 });
        addItem(writer, character, { item: Material.Wood, count: 12 });
        removeItem(writer, character, { item: Material.Wood, count: 6 });
        addOrSetTrait(writer, character, CraftQueueTrait, {
            orders: [
                {
                    id: 1,
                    item: BenchItem.Bandage,
                    count: 2,
                    made: 1,
                    cost: { [Material.Wood]: 3 },
                    carried: 0,
                    traded: null,
                    slot: -1,
                    startedAtSeconds: start,
                },
            ],
            nextId: 2,
            isWaiting: false,
        });
        night.step(0.5);
        //  A home 80 m from the trunk: its inside strip toward the Pine
        //  crosses the fight's dark, and is given up while the fight runs.
        const homeAt = { x: gameValley.pine.x + 80, z: gameValley.pine.z };
        spawnTestLantern(readWritableWorld(night.world), {
            position: [
                homeAt.x,
                readGroundHeight(night.world, homeAt.x, homeAt.z),
                homeAt.z,
            ],
            emptyAtSeconds: readUnixSeconds(night.world) + 86_400,
        });
        night.step(0.1);
        const [nearPine] = readLanternLights(night.world);
        const towardPine = {
            x: homeAt.x - nearPine.radius + homeEdgeOffsetMetres,
            z: homeAt.z,
        };
        expect(isInPineDark(towardPine.x, towardPine.z)).toBe(true);
        const isKept = () =>
            isHomeRespawnPointKept(
                {
                    world: night.world,
                    home: nearPine,
                    pine: readPineStand(night.world),
                    player: null,
                    character: null,
                },
                towardPine,
            );
        expect(isKept()).toBe(true);

        await runPlayAction(night, "Place: the Pine's plaza");
        await runPlayAction(night, "Night: ring the Pine's bell now");
        await runPlayAction(night, "Night: the Pine's first wave now");
        expect(findPineSiege(night.world)).toBeDefined();
        expect(isKept()).toBe(false);
        expect(readRespawnMode(night.world, ada, character)).toBe(
            RespawnMode.PineFight,
        );
        expect(readRespawnRowLabel(RespawnMode.PineFight)).toBe(
            "Respawn: keep everything",
        );

        const id = writeCommand(writer, ada, {
            command: deep.commands.respawn,
            payload: { mode: RespawnMode.PineFight },
        });
        night.step(0.1);
        expect(findCommandResult(night.world, ada, id)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        //  Falls under Pine rules: held 10 s on WardDeathTrait, keeps cargo and craft queue, free clock untouched.
        expect(character.has(DownedTrait)).toBe(true);
        expect(character.has(PineFallTrait)).toBe(true);
        expect(character.has(WardDeathTrait)).toBe(true);
        expect(readCargoBags(night.world)).toHaveLength(0);
        expect(countItem(character, Material.Sulfur)).toBe(10);
        expect(readCraftQueue(character).orders).toHaveLength(1);
        expect(isFreeRespawnReady(night.world, ada)).toBe(true);

        //  Stands up after 10 s at outsideRespawnHealth (50).
        night.step(outsideRespawnSeconds + 0.5);
        expect(character.has(DownedTrait)).toBe(false);
        expect(character.get(HealthTrait)?.current).toBe(outsideRespawnHealth);
        expect(countItem(character, Material.Sulfur)).toBe(10);
    }, 60_000);
});
