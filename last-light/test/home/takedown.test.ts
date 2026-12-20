// @vitest-environment node
import { expect } from "vitest";
import {
    addTrait,
    box,
    CommandStatus,
    definePrefab,
    destroy,
    DownedTrait,
    findCommandResult,
    readPlayerId,
    Refusal,
    removeTrait,
    requireAuthority,
    sendCommand,
    setTrait,
    spawn,
    teleport,
    TransformTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    building,
    BuildRefusal,
    demolishPiece,
    PieceTrait,
    placePiece,
} from "@spawnite/engine/building";
import {
    addItem,
    countItem,
    InventoryTrait,
    LootTrait,
    removeItem,
    StorageTrait,
} from "@spawnite/engine/inventory";
import {
    addPlayer,
    it,
    readHeldEvents,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { ItemsTakenEvent, TakeSource } from "../../src/gathering/gather";
import { chunkSeconds, ChunkTrait } from "../../src/gathering/chunks";
import { readMaterialStack } from "../../src/gathering/resources";
import { setChestStacks } from "../../src/home/chest";
import { readFootingDepth } from "../../src/home/GroundFoot";
import { homePieces, readHomeColliders } from "../../src/home/kit";
import { KilnInput, setKilnStacks } from "../../src/home/kiln";
import { readPieceCentre, readWallAnchor } from "../../src/home/layout";
import { Facing, HomePiece, Material } from "../../src/home/pieces";
import { TakeDownRefusalLine } from "../../src/home/refusals";
import {
    createGroundProbe,
    listHomePieces,
    readPlacedFromEntity,
} from "../../src/home/rules";
import { homeMetres, linkPieceLantern } from "../../src/home/settle";
import {
    listProbePoints,
    readSupports,
    Support,
} from "../../src/home/structure";
import {
    countHeldByPiece,
    readTakeDown,
    RefundDroppedEvent,
} from "../../src/home/takedown";
import {
    ChestTrait,
    HomeHeldTrait,
    HomeLoadedTrait,
    KilnRecordTrait,
    KilnTrait,
} from "../../src/home/traits";
import { LanternTrait } from "../../src/lantern/lantern";
import { packHome, PackTrigger } from "../../src/lantern/pack";
import { PackedLanternTrait } from "../../src/lantern/packed";
import { readLanternLights } from "../../src/night/lanterns";
import { readStartList } from "../../src/night/list";
import {
    callSiege,
    endSiege,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import { setTestGroup } from "../group/fixtures";
import { openWorldRecord } from "../world/worldRecord";
import {
    at,
    baseLevel,
    blockCell,
    dropGround,
    dropGroundEast,
    groundY,
    makeSite,
    mustPlace,
    mustStand,
    site,
    start,
    type Site,
} from "./site";

/** Sends a player take-down for `piece`, steps once, and returns the answer. */
async function takeDownAs(made: Site, piece: Entity) {
    const sent = sendCommand(made.world, building.commands.remove, {
        piece,
        store: false,
    });
    made.step();
    return sent;
}

/** Collects every `LootTrait` stack currently lying in `made.world`. */
function readLootTotals(made: Site): Map<string, number> {
    const totals = new Map<string, number>();
    for (const entity of made.world.query(LootTrait)) {
        const loot = entity.get(LootTrait);
        if (!loot) continue;
        totals.set(loot.item, (totals.get(loot.item) ?? 0) + loot.count);
    }
    return totals;
}

/** Fills every empty slot of Ada's bag with a non-wood item so wood cannot
 *  fit unless an existing wood stack has room. */
function fillEmptyBagSlots(made: Site) {
    const writer = requireAuthority(made.world);
    const slots = made.character.get(InventoryTrait)?.stacks ?? [];
    for (let index = 0; index < slots.length; index++)
        if (slots[index] === null)
            addItem(writer, made.character, {
                item: "ore",
                count: readMaterialStack("ore"),
            });
}

it("refunds the full wood, blackwood and stair cost to the bag on take-down", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, {
        materials: { [Material.Wood]: 200, [Material.Blackwood]: 160 },
    });
    const wall = await mustPlace(made, HomePiece.Wall, at(76, 0, 72));
    const blackwood = await mustPlace(made, HomePiece.Wall, at(78, 0, 72), {
        facing: Facing.Blackwood,
    });
    //  Place a floor at level 6 on a supporting wall so a ramp can rise to it
    //  from blockCell(0, -1, 0), within Ada's reach.
    const west = readWallAnchor(2, false, 76, 74, baseLevel);
    const supportWall = await mustPlace(made, HomePiece.Wall, west.cell, {
        quarterTurns: west.quarterTurns,
    });
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0, 6));
    const stair = await mustPlace(made, HomePiece.Ramp, blockCell(0, -1, 0), {
        quarterTurns: 0,
    });

    //  Preview reports the exact refund before the click.
    expect(
        readTakeDown(made.world, { player: made.player, entity: wall }),
    ).toEqual({
        canTakeDown: true,
        refund: { [Material.Wood]: 12 },
        refundLine: "+12 Wood",
    });
    expect(
        readTakeDown(made.world, { player: made.player, entity: blackwood }),
    ).toEqual({
        canTakeDown: true,
        refund: { [Material.Blackwood]: 24, [Material.Wood]: 4 },
        refundLine: "+4 Wood, +24 Blackwood",
    });
    expect(
        readTakeDown(made.world, { player: made.player, entity: stair }),
    ).toEqual({
        canTakeDown: true,
        refund: { [Material.Wood]: 16 },
        refundLine: "+16 Wood",
    });

    const woodBefore = countItem(made.character, Material.Wood);
    const blackwoodBefore = countItem(made.character, Material.Blackwood);

    expect(await takeDownAs(made, stair)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(countItem(made.character, Material.Wood)).toBe(woodBefore + 16);

    expect(await takeDownAs(made, wall)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(countItem(made.character, Material.Wood)).toBe(woodBefore + 28);

    expect(await takeDownAs(made, blackwood)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(countItem(made.character, Material.Wood)).toBe(woodBefore + 32);
    expect(countItem(made.character, Material.Blackwood)).toBe(
        blackwoodBefore + 24,
    );

    //  No overflow loot or overflow notice when everything fit in the bag.
    expect(readLootTotals(made).size).toBe(0);
    expect(readHeldEvents(made.world, RefundDroppedEvent)).toEqual([]);
    expect(supportWall.isAlive()).toBe(true);
});

it("shows what a take-down gave back as the bag's gain line, from the piece", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, {
        materials: { [Material.Wood]: 200, [Material.Blackwood]: 160 },
    });
    const blackwood = await mustPlace(made, HomePiece.Wall, at(78, 0, 72), {
        facing: Facing.Blackwood,
    });
    const centre = blackwood.get(TransformTrait)!.position;
    const [x, z] = [centre.x, centre.z];
    expect(await takeDownAs(made, blackwood)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    const gains = readHeldEvents(made.world, ItemsTakenEvent).filter(
        (gain) => gain.source === TakeSource.Refund,
    );
    expect(gains).toEqual([
        expect.objectContaining({
            item: Material.Wood,
            count: 4,
            by: made.character,
            x,
            z,
        }),
        expect.objectContaining({
            item: Material.Blackwood,
            count: 24,
            by: made.character,
            x,
            z,
        }),
    ]);
});

it("drops refund overflow at the player's feet as loot and emits RefundDroppedEvent", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, {
        materials: { [Material.Wood]: 16 },
    });
    //  Place a 16-wood floor, leaving 0 wood in the bag, then fill every slot.
    const floor = await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    expect(countItem(made.character, Material.Wood)).toBe(0);
    fillEmptyBagSlots(made);

    expect(await takeDownAs(made, floor)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(floor.isAlive()).toBe(false);
    expect(countItem(made.character, Material.Wood)).toBe(0);

    //  All 16 wood dropped at the player's feet as loot.
    expect(readLootTotals(made).get(Material.Wood)).toBe(16);
    const [lootEntity] = made.world.query(LootTrait);
    const feet = made.character.get(TransformTrait)?.position;
    const droppedAt = lootEntity.get(TransformTrait)?.position;
    expect(feet).toBeDefined();
    expect(droppedAt).toBeDefined();
    if (feet && droppedAt)
        expect(
            Math.hypot(droppedAt.x - feet.x, droppedAt.z - feet.z),
        ).toBeLessThan(0.5);
    expect(readHeldEvents(made.world, RefundDroppedEvent)).toHaveLength(1);
    //  Nothing reached the bag, so no gain line rises.
    expect(
        readHeldEvents(made.world, ItemsTakenEvent).filter(
            (gain) => gain.source === TakeSource.Refund,
        ),
    ).toEqual([]);
});

it("refuses taking down a piece that holds another piece up and reports the same on readTakeDown", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const floor = await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    const west = readWallAnchor(2, false, 76, 74, baseLevel);
    const wall = await mustPlace(made, HomePiece.Wall, west.cell, {
        quarterTurns: west.quarterTurns,
    });
    const roof = await mustPlace(made, HomePiece.Floor, blockCell(0, 0, 6));
    const torch = await mustPlace(made, HomePiece.Torch, at(77, 6, 75));
    const woodBefore = countItem(made.character, Material.Wood);

    //  Page read refuses before the click with the exact line and held count.
    expect(
        readTakeDown(made.world, { player: made.player, entity: wall }),
    ).toEqual({
        canTakeDown: false,
        refusal: BuildRefusal.Invalid,
        detail: TakeDownRefusalLine.HoldsPieces,
        heldCount: 2,
    });
    expect(await takeDownAs(made, wall)).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.Invalid,
        detail: "Take down what it holds first",
    });

    //  Nothing fell silently and nothing was refunded.
    expect(wall.isAlive()).toBe(true);
    expect(roof.isAlive()).toBe(true);
    expect(torch.isAlive()).toBe(true);
    expect(floor.isAlive()).toBe(true);
    expect(countItem(made.character, Material.Wood)).toBe(woodBefore);

    //  Taking down from top to bottom succeeds and refunds every piece.
    expect(await takeDownAs(made, torch)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(await takeDownAs(made, roof)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(await takeDownAs(made, wall)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(countItem(made.character, Material.Wood)).toBe(
        woodBefore + 4 + 16 + 12,
    );
});

it("allows taking down one wall when another wall still supports the roof above it", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const west = readWallAnchor(2, false, 76, 74, baseLevel);
    const east = readWallAnchor(2, false, 78, 74, baseLevel);
    const westWall = await mustPlace(made, HomePiece.Wall, west.cell, {
        quarterTurns: west.quarterTurns,
    });
    const eastWall = await mustPlace(made, HomePiece.Wall, east.cell, {
        quarterTurns: east.quarterTurns,
    });
    const roof = await mustPlace(made, HomePiece.Floor, blockCell(0, 0, 6));

    //  Removing westWall leaves roof supported by eastWall -> allowed.
    expect(
        readTakeDown(made.world, { player: made.player, entity: westWall }),
    ).toMatchObject({ canTakeDown: true, refundLine: "+12 Wood" });
    expect(await takeDownAs(made, westWall)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(roof.isAlive()).toBe(true);

    //  Now eastWall is the roof's sole support -> refused.
    expect(await takeDownAs(made, eastWall)).toMatchObject({
        status: CommandStatus.Refused,
        detail: "Take down what it holds first",
    });
    expect(eastWall.isAlive()).toBe(true);
    expect(roof.isAlive()).toBe(true);
});

it("refuses taking down the one held gable roof a gable along its ridge rests on", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    //  A wall under the first gable only: the second rests on it along
    //  the ridge, which runs along x at an even turn.
    const west = readWallAnchor(2, false, 76, 74, baseLevel);
    await mustPlace(made, HomePiece.Wall, west.cell, {
        quarterTurns: west.quarterTurns,
    });
    const held = await mustPlace(made, HomePiece.GableRoof, blockCell(0, 0, 6));
    const reached = await mustPlace(
        made,
        HomePiece.GableRoof,
        blockCell(1, 0, 6),
    );
    expect(
        readTakeDown(made.world, { player: made.player, entity: held }),
    ).toMatchObject({
        canTakeDown: false,
        detail: TakeDownRefusalLine.HoldsPieces,
        heldCount: 1,
    });
    expect(await takeDownAs(made, held)).toMatchObject({
        status: CommandStatus.Refused,
        detail: "Take down what it holds first",
    });
    expect(reached.isAlive()).toBe(true);

    //  A wall under the second gable holds it itself.
    const far = readWallAnchor(2, false, 79, 74, baseLevel);
    await mustPlace(made, HomePiece.Wall, far.cell, {
        quarterTurns: far.quarterTurns,
    });
    expect(
        readTakeDown(made.world, { player: made.player, entity: held }),
    ).toMatchObject({ canTakeDown: true });
    expect(await takeDownAs(made, held)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(reached.isAlive()).toBe(true);
});

it("refuses taking down the wall under a ground floor whose footing would reach too deep without it", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const floor = await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    //  A wall a storey down, on a ledge under the floor's west edge, its
    //  top at the floor's level.
    const wall = standSunkWall(made);
    //  On flat ground the floor rests on the ground without the wall.
    expect(
        readTakeDown(made.world, { player: made.player, entity: wall }),
    ).toMatchObject({ canTakeDown: true });
    //  The ground 2.5 m under the floor's east corners: past the deepest
    //  footing, so only the wall holds it.
    dropGroundEast(made, 2.5);
    expect(
        readTakeDown(made.world, { player: made.player, entity: wall }),
    ).toMatchObject({
        canTakeDown: false,
        detail: TakeDownRefusalLine.HoldsPieces,
        heldCount: 1,
    });
    expect(floor.isAlive()).toBe(true);
});

it("lets the wall under a floor a rock holds come down, however far the terrain lies under it", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const floor = await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    const wall = standSunkWall(made);
    //  The terrain 3 m under the whole floor, while the flat box the rays
    //  meet, a rock to the probe, still holds it.
    dropGround(made, 3, () => true);
    expect(
        readTakeDown(made.world, { player: made.player, entity: wall }),
    ).toMatchObject({ canTakeDown: true });
    expect(await takeDownAs(made, wall)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(floor.isAlive()).toBe(true);
});

it("lets the wall under a floor come down where the terrain reaches one side and a rock holds the deep side", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const floor = await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    const wall = standSunkWall(made);
    const placed = readPlacedFromEntity(floor);
    if (!placed) throw new Error("Expected the placed floor.");
    //  A rock of its own under the floor's east side, its top 0.4 m under
    //  the floor's boards' plane: in the probe's reach.
    const [eastX, level, eastZ] = listProbePoints(placed).reduce((a, b) =>
        b[0] > a[0] ? b : a,
    );
    runAuthoritativeSystemForTest(made, (step) => {
        spawn(step, propRockPrefab, { position: [eastX, level - 0.9, eastZ] });
    });
    made.step();
    //  The terrain under the west side, and 3 m under the east side: past
    //  the deepest footing there, where the rock holds the floor.
    dropGroundEast(made, 3);
    expect(
        readTakeDown(made.world, { player: made.player, entity: wall }),
    ).toMatchObject({ canTakeDown: true });
    expect(await takeDownAs(made, wall)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(floor.isAlive()).toBe(true);
    //  The rock holds it, so it draws no footing down through the rock.
    expect(
        readFootingDepth(made.world, floor, readHomeColliders(HomePiece.Floor)),
    ).toBe(0);
});

it("lets a floor beside a ground floor on a deep footing come down, since the ground holds that floor itself", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const deep = await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    const beside = await mustPlace(made, HomePiece.Floor, blockCell(0, -1));
    //  The ground 2.5 m under the first floor's north-east corner alone,
    //  as a floor saved before the footing rule could stand.
    dropGround(made, 2.5, (x, z) => x > 155 && z > 151);
    expect(
        readTakeDown(made.world, { player: made.player, entity: beside }),
    ).toMatchObject({ canTakeDown: true });
    expect(await takeDownAs(made, beside)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(deep.isAlive()).toBe(true);
});

it("keeps room cascades for demolishPiece without refunding to any player bag", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const floor = await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    const west = readWallAnchor(2, false, 76, 74, baseLevel);
    const wall = await mustPlace(made, HomePiece.Wall, west.cell, {
        quarterTurns: west.quarterTurns,
    });
    const roof = await mustPlace(made, HomePiece.Floor, blockCell(0, 0, 6));
    const woodBefore = countItem(made.character, Material.Wood);

    //  Room path demolishes the supporting wall; settleHomes drops the roof.
    runAuthoritativeSystemForTest(made, (step) => demolishPiece(step, wall));
    made.step();
    expect(wall.isAlive()).toBe(false);
    expect(roof.isAlive()).toBe(false);
    expect(floor.isAlive()).toBe(true);
    expect(countItem(made.character, Material.Wood)).toBe(woodBefore);
    expect(readLootTotals(made).size).toBe(0);
});

it("never refunds twice when a home packs", async ({ createTestWorld }) => {
    const made = makeSite(createTestWorld, {
        materials: { [Material.Wood]: 80 },
    });
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    await mustPlace(made, HomePiece.Wall, at(76, 0, 74));
    const woodBeforePack = countItem(made.character, Material.Wood);

    //  Make the lantern dry so ByHand pack runs.
    setTrait(requireAuthority(made.world), made.lantern, LanternTrait, {
        emptyAtSeconds: start - 1,
    });
    const packed = runAuthoritativeSystemForTest(made, (step) =>
        packHome(step, made.lantern, PackTrigger.ByHand),
    );
    expect("packed" in packed).toBe(true);
    if (!("packed" in packed)) return;
    made.step();

    //  Packed lantern holds exactly 16 + 12 = 28 wood; bag and world loot get nothing extra.
    expect(packed.packed.get(PackedLanternTrait)?.stacks).toEqual([
        { item: Material.Wood, count: 28 },
    ]);
    expect(countItem(made.character, Material.Wood)).toBe(woodBeforePack);
    expect(readLootTotals(made).size).toBe(0);
});

it("refuses taking down a chest or kiln that holds anything until emptied", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const chest = await mustPlace(made, HomePiece.Chest, at(75, 0, 72));
    const kiln = await mustPlace(made, HomePiece.Kiln, at(77, 0, 72));
    made.step();

    //  Loaded chest: refused both by readTakeDown and by the room.
    setChestStacks(requireAuthority(made.world), chest, [
        { item: Material.Wood, count: 5 },
    ]);
    made.step();
    expect(
        readTakeDown(made.world, { player: made.player, entity: chest }),
    ).toEqual({
        canTakeDown: false,
        refusal: BuildRefusal.Invalid,
        detail: "Empty it first",
    });
    expect(await takeDownAs(made, chest)).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.Invalid,
        detail: "Empty it first",
    });
    expect(chest.isAlive()).toBe(true);

    //  Once emptied, the chest comes down and refunds 24 wood.
    setChestStacks(requireAuthority(made.world), chest, []);
    made.step();
    const woodBeforeChest = countItem(made.character, Material.Wood);
    expect(
        readTakeDown(made.world, { player: made.player, entity: chest }),
    ).toMatchObject({ canTakeDown: true, refundLine: "+24 Wood" });
    expect(await takeDownAs(made, chest)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(chest.isAlive()).toBe(false);
    expect(countItem(made.character, Material.Wood)).toBe(woodBeforeChest + 24);

    //  Kiln with a queued burn: refused "Empty it first".
    setTrait(requireAuthority(made.world), kiln, KilnTrait, {
        queue: [KilnInput.Wood],
        startedAtSeconds: start,
    });
    setTrait(requireAuthority(made.world), kiln, KilnRecordTrait, {
        queue: [KilnInput.Wood],
        startedAtSeconds: start,
        laneOffsetsSeconds: [],
        heldAtSeconds: 0,
        stacks: [],
    });
    expect(
        readTakeDown(made.world, { player: made.player, entity: kiln }),
    ).toMatchObject({
        canTakeDown: false,
        detail: "Empty it first",
    });
    expect(await takeDownAs(made, kiln)).toMatchObject({
        status: CommandStatus.Refused,
        detail: "Empty it first",
    });
    expect(kiln.isAlive()).toBe(true);

    //  Kiln with an empty queue but finished charcoal in storage: still refused.
    setTrait(requireAuthority(made.world), kiln, KilnTrait, {
        queue: [],
        startedAtSeconds: 0,
    });
    setTrait(requireAuthority(made.world), kiln, KilnRecordTrait, {
        queue: [],
        startedAtSeconds: 0,
        laneOffsetsSeconds: [],
        heldAtSeconds: 0,
        stacks: [],
    });
    setKilnStacks(requireAuthority(made.world), kiln, [
        { item: "charcoal", count: 2 },
    ]);
    made.step();
    expect(await takeDownAs(made, kiln)).toMatchObject({
        status: CommandStatus.Refused,
        detail: "Empty it first",
    });

    //  Once emptied, the kiln comes down and refunds 40 wood.
    setKilnStacks(requireAuthority(made.world), kiln, []);
    made.step();
    const woodBeforeKiln = countItem(made.character, Material.Wood);
    expect(await takeDownAs(made, kiln)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(kiln.isAlive()).toBe(false);
    expect(countItem(made.character, Material.Wood)).toBe(woodBeforeKiln + 40);
});

it("refuses on the room when a chest is filled between the page preview and the remove command", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const chest = await mustPlace(made, HomePiece.Chest, at(75, 0, 72));
    made.step();
    const woodBefore = countItem(made.character, Material.Wood);

    //  Page preview judges the empty chest as removable.
    expect(
        readTakeDown(made.world, { player: made.player, entity: chest }),
    ).toMatchObject({ canTakeDown: true, refundLine: "+24 Wood" });

    //  Before the player's command reaches the room, an item enters the chest.
    setChestStacks(requireAuthority(made.world), chest, [
        { item: Material.Wood, count: 1 },
    ]);

    //  Room runs the same checkAccess judge and refuses without refunding.
    expect(await takeDownAs(made, chest)).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.Invalid,
        detail: "Empty it first",
    });
    expect(chest.isAlive()).toBe(true);
    expect(countItem(made.character, Material.Wood)).toBe(woodBefore);
});

it("refuses taking down a piece during the home's night", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const wall = await mustPlace(made, HomePiece.Wall, at(76, 0, 74));
    const siege = runAuthoritativeSystemForTest(made, (step) => {
        const [lantern] = readLanternLights(step.world);
        return callSiege(step, lantern, {
            night: 1,
            level: lantern.level + 1,
            stake: {},
            staker: "fixture",
            list: readStartList(step.world, lantern, ""),
            isOpen: true,
            firstDusk: false,
        });
    });
    expect(siege).not.toBeNull();
    made.step();

    expect(
        readTakeDown(made.world, { player: made.player, entity: wall }),
    ).toMatchObject({
        canTakeDown: false,
        refusal: BuildRefusal.NotAllowed,
        detail: "Wait for your home's night to end",
    });
    expect(await takeDownAs(made, wall)).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.NotAllowed,
        detail: "Wait for your home's night to end",
    });
    expect(wall.isAlive()).toBe(true);

    //  Ending the siege still holds the edit lock until settlement completes.
    if (siege) {
        runAuthoritativeSystemForTest(made, (step) =>
            endSiege(step, siege, SiegeStage.Held),
        );
        made.step();
        expect(await takeDownAs(made, wall)).toMatchObject({
            status: CommandStatus.Refused,
            reason: BuildRefusal.NotAllowed,
            detail: "Wait for your home's night to end",
        });
        runAuthoritativeSystemForTest(made, (step) =>
            setTrait(step, siege, SiegeTrait, { isSettled: true }),
        );
        made.step();
    }
    expect(await takeDownAs(made, wall)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(wall.isAlive()).toBe(false);
});

it("refuses a stranger and a non-home entity with clear words", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const wall = await mustPlace(made, HomePiece.Wall, at(76, 0, 74));

    //  Non-home entity (the lantern itself): clear line.
    expect(
        readTakeDown(made.world, { player: made.player, entity: made.lantern }),
    ).toEqual({
        canTakeDown: false,
        refusal: BuildRefusal.Invalid,
        detail: "Not a placed piece",
    });

    //  Stranger: refused with member line, piece stays standing.
    const strangerCharacter = spawnBareCharacter(made.world, {
        position: { x: site.x, y: groundY, z: site.z - 6 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const stranger = addPlayer(made.world, {
        name: "Bo",
        controlled: strangerCharacter,
    });
    setTestGroup(made.world, made.lantern, {
        leader: "other",
        members: ["other"],
    });
    expect(
        readTakeDown(made.world, { player: stranger, entity: wall }),
    ).toEqual({
        canTakeDown: false,
        refusal: BuildRefusal.NotAllowed,
        detail: "Only this home's members take it down",
    });
    const commandId = writeCommand(requireAuthority(made.world), stranger, {
        command: building.commands.remove,
        payload: { piece: wall, store: false },
    });
    made.step();
    expect(findCommandResult(made.world, stranger, commandId)).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.NotAllowed,
        detail: "Only this home's members take it down",
    });
    expect(wall.isAlive()).toBe(true);
    expect(wall.get(PieceTrait)?.piece).toBe(HomePiece.Wall);
});

it("persists mixed-material refund overflow chunks across real partial pickup, room restart and expiry", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, {
        materials: { [Material.Wood]: 4, [Material.Blackwood]: 24 },
    });
    const record = openWorldRecord(made.world, null, { game });
    const wall = await mustPlace(made, HomePiece.Wall, at(76, 0, 74), {
        facing: Facing.Blackwood,
    });
    expect(countItem(made.character, Material.Wood)).toBe(0);
    expect(countItem(made.character, Material.Blackwood)).toBe(0);
    fillEmptyBagSlots(made);

    expect(await takeDownAs(made, wall)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(wall.isAlive()).toBe(false);

    //  Mixed overflow dropped as persisted ChunkTrait + LootTrait stacks.
    const chunks = made.world.query(ChunkTrait, LootTrait);
    expect(chunks.length).toBe(2);
    expect(readLootTotals(made).get(Material.Wood)).toBe(4);
    expect(readLootTotals(made).get(Material.Blackwood)).toBe(24);
    const originalGoneAt = chunks[0].get(ChunkTrait)?.goneAtSeconds ?? 0;
    expect(originalGoneAt).toBeGreaterThanOrEqual(start + chunkSeconds - 1);

    //  Make room for exactly 8 Blackwood in the bag (0 room for Wood) while
    //  Ada stands beside the refund chunks at her feet, and step for real
    //  loot pickup.
    const writer = requireAuthority(made.world);
    removeItem(writer, made.character, {
        item: "ore",
        count: readMaterialStack("ore"),
    });
    addItem(writer, made.character, {
        item: Material.Blackwood,
        count: readMaterialStack(Material.Blackwood) - 8,
    });
    made.step(10);

    expect(countItem(made.character, Material.Blackwood)).toBe(
        readMaterialStack(Material.Blackwood),
    );
    expect(countItem(made.character, Material.Wood)).toBe(0);
    expect(readLootTotals(made).get(Material.Wood)).toBe(4);
    expect(readLootTotals(made).get(Material.Blackwood)).toBe(16);

    //  Save and restore into a fresh world 10 seconds later; remaining counts
    //  and original expiry timestamp survive the restart.
    const saved = record.read();
    const restored = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(restored.world, start + 10);
    openWorldRecord(restored.world, saved, { game });

    const restoredTotals = new Map<string, number>();
    let restoredGoneAt = 0;
    for (const entity of restored.world.query(ChunkTrait, LootTrait)) {
        const loot = entity.get(LootTrait);
        if (loot)
            restoredTotals.set(
                loot.item,
                (restoredTotals.get(loot.item) ?? 0) + loot.count,
            );
        restoredGoneAt = Math.max(
            restoredGoneAt,
            entity.get(ChunkTrait)?.goneAtSeconds ?? 0,
        );
    }
    expect(restoredTotals.get(Material.Wood)).toBe(4);
    expect(restoredTotals.get(Material.Blackwood)).toBe(16);
    expect(restoredGoneAt).toBe(originalGoneAt);

    //  Advancing past the original expiry removes the restored refund chunks.
    setUnixSeconds(restored.world, originalGoneAt + 1);
    restored.step();
    expect(restored.world.query(ChunkTrait, LootTrait)).toHaveLength(0);
});

it("addresses RefundDroppedEvent only to the player whose bag overflowed", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, {
        materials: { [Material.Wood]: 16 },
    });
    const bystander = addPlayer(made.world, { name: "Bo" });
    const floor = await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    fillEmptyBagSlots(made);

    expect(await takeDownAs(made, floor)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(
        readHeldEvents(made.world, RefundDroppedEvent, { entity: made.player }),
    ).toHaveLength(1);
    expect(
        readHeldEvents(made.world, RefundDroppedEvent, { entity: bystander }),
    ).toHaveLength(0);
});

it("refuses a member with no character, out of range, or downed without mutating piece or bag", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const wall = await mustPlace(made, HomePiece.Wall, at(76, 0, 74));
    const woodBefore = countItem(made.character, Material.Wood);

    //  Member seat with no controlled character.
    const headless = addPlayer(made.world, { name: "Cam" });
    setTestGroup(made.world, made.lantern, {
        leader: "ada",
        members: ["ada", "cam"],
    });
    expect(
        readTakeDown(made.world, { player: headless, entity: wall }),
    ).toEqual({
        canTakeDown: false,
        refusal: BuildRefusal.NotAllowed,
        detail: TakeDownRefusalLine.NoCharacter,
    });
    const headlessId = writeCommand(requireAuthority(made.world), headless, {
        command: building.commands.remove,
        payload: { piece: wall, store: false },
    });
    made.step();
    expect(findCommandResult(made.world, headless, headlessId)).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.NotAllowed,
        detail: TakeDownRefusalLine.NoCharacter,
    });
    expect(wall.isAlive()).toBe(true);

    //  Downed character: preview and command both refuse with the home's own
    //  downed wording ("You are knocked out"), not the engine default.
    const writer = requireAuthority(made.world);
    addTrait(writer, made.character, DownedTrait);
    expect(
        readTakeDown(made.world, { player: made.player, entity: wall }),
    ).toEqual({
        canTakeDown: false,
        refusal: Refusal.Downed,
        detail: "You are knocked out",
    });
    expect(await takeDownAs(made, wall)).toMatchObject({
        status: CommandStatus.Refused,
        reason: Refusal.Downed,
    });
    removeTrait(writer, made.character, DownedTrait);
    expect(wall.isAlive()).toBe(true);
    expect(countItem(made.character, Material.Wood)).toBe(woodBefore);

    //  Out-of-range character.
    teleport(writer, made.character, {
        position: { x: site.x, y: groundY, z: site.z - 25 },
    });
    expect(
        readTakeDown(made.world, { player: made.player, entity: wall }),
    ).toMatchObject({
        canTakeDown: false,
        refusal: Refusal.OutOfRange,
        detail: "Too far away",
    });
    expect(await takeDownAs(made, wall)).toMatchObject({
        status: CommandStatus.Refused,
        reason: Refusal.OutOfRange,
    });
    expect(wall.isAlive()).toBe(true);
    expect(countItem(made.character, Material.Wood)).toBe(woodBefore);
});

it("prefers live storage on same-step clear, and uses HomeLoadedTrait for closed-station page reads", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const chest = await mustPlace(made, HomePiece.Chest, at(75, 0, 72));
    made.step();
    const writer = requireAuthority(made.world);

    //  Fill chest and step so HomeLoadedTrait is set.
    setChestStacks(writer, chest, [{ item: Material.Wood, count: 2 }]);
    made.step();
    expect(chest.has(HomeLoadedTrait)).toBe(true);

    //  Clear chest in the same step WITHOUT stepping settleChests: live storage
    //  is empty, so take-down succeeds immediately despite stale HomeLoadedTrait.
    setChestStacks(writer, chest, []);
    expect(
        readTakeDown(made.world, { player: made.player, entity: chest }),
    ).toMatchObject({ canTakeDown: true, refundLine: "+24 Wood" });
    expect(await takeDownAs(made, chest)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(chest.isAlive()).toBe(false);

    //  Simulate a client page viewing a closed chest: strip authority-only
    //  ChestTrait and StorageTrait so only PieceTrait + TransformTrait +
    //  HomeLoadedTrait remain, proving toggling HomeLoadedTrait toggles the veto.
    const closedChest = await mustPlace(made, HomePiece.Chest, at(75, 0, 72));
    made.step();
    removeTrait(writer, closedChest, ChestTrait);
    if (closedChest.has(StorageTrait))
        removeTrait(writer, closedChest, StorageTrait);
    expect(closedChest.has(HomeLoadedTrait)).toBe(false);
    expect(
        readTakeDown(made.world, { player: made.player, entity: closedChest }),
    ).toMatchObject({ canTakeDown: true });

    addTrait(writer, closedChest, HomeLoadedTrait);
    expect(
        readTakeDown(made.world, { player: made.player, entity: closedChest }),
    ).toEqual({
        canTakeDown: false,
        refusal: BuildRefusal.Invalid,
        detail: "Empty it first",
    });

    removeTrait(writer, closedChest, HomeLoadedTrait);
    expect(
        readTakeDown(made.world, { player: made.player, entity: closedChest }),
    ).toMatchObject({ canTakeDown: true });
});

it("refuses a piece still returning from a finished sweep with its own line", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const wall = await mustPlace(made, HomePiece.Wall, at(76, 0, 74));
    addTrait(requireAuthority(made.world), wall, HomeHeldTrait);

    expect(
        readTakeDown(made.world, { player: made.player, entity: wall }),
    ).toEqual({
        canTakeDown: false,
        refusal: BuildRefusal.NotAllowed,
        detail: TakeDownRefusalLine.Returning,
    });
    expect(await takeDownAs(made, wall)).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.NotAllowed,
        detail: TakeDownRefusalLine.Returning,
    });
    expect(wall.isAlive()).toBe(true);
});

it("refunds a crafting table's 32 wood and vetoes taking down the floor holding it", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const west = readWallAnchor(2, false, 76, 74, baseLevel);
    const east = readWallAnchor(2, false, 78, 74, baseLevel);
    const south = readWallAnchor(2, true, 74, 76, baseLevel);
    const north = readWallAnchor(2, true, 76, 76, baseLevel);
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0, 0));
    for (const wall of [west, east, south, north]) {
        await mustPlace(made, HomePiece.Wall, wall.cell, {
            quarterTurns: wall.quarterTurns,
        });
    }
    const upperFloor = await mustPlace(
        made,
        HomePiece.Floor,
        blockCell(0, 0, 6),
    );
    //  No roof stands over the upper floor, so the table stands as a save
    //  restores it.
    const table = mustStand(made, HomePiece.CraftingTable, at(77, 6, 75));

    //  The upper floor holds the crafting table up, so taking it down is refused.
    expect(
        readTakeDown(made.world, { player: made.player, entity: upperFloor }),
    ).toEqual({
        canTakeDown: false,
        refusal: BuildRefusal.Invalid,
        detail: TakeDownRefusalLine.HoldsPieces,
        heldCount: 1,
    });
    expect(await takeDownAs(made, upperFloor)).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.Invalid,
        detail: TakeDownRefusalLine.HoldsPieces,
    });
    expect(upperFloor.isAlive()).toBe(true);

    //  Taking down the crafting table refunds all 32 wood.
    const woodBefore = countItem(made.character, Material.Wood);
    expect(
        readTakeDown(made.world, { player: made.player, entity: table }),
    ).toEqual({
        canTakeDown: true,
        refund: { [Material.Wood]: 32 },
        refundLine: "+32 Wood",
    });
    expect(await takeDownAs(made, table)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(table.isAlive()).toBe(false);
    expect(countItem(made.character, Material.Wood)).toBe(woodBefore + 32);

    //  With the table gone, the upper floor is free to come down too.
    expect(
        readTakeDown(made.world, { player: made.player, entity: upperFloor }),
    ).toMatchObject({ canTakeDown: true });
});

it("matches readSupports exactly across every support rule and invalidates its cache on topology changes", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    //  Build a rich multi-rule fixture clear of the 3 m lantern ring: ground
    //  floor, walls on floor, upper floor on wall tops, reaching deck 1 block
    //  east with an alternate outer wall, ramp up to the upper deck, wall on
    //  wall, system-placed legacy low walls + gable end + gable roof, plus
    //  torch, chest, kiln, crafting table and garden bed on the upper decks.
    const west = readWallAnchor(2, false, 76, 74, baseLevel);
    const east = readWallAnchor(2, false, 78, 74, baseLevel);
    const south = readWallAnchor(2, true, 74, 76, baseLevel);
    const north = readWallAnchor(2, true, 76, 76, baseLevel);
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0, 0));
    for (const wall of [west, east, south, north]) {
        await mustPlace(made, HomePiece.Wall, wall.cell, {
            quarterTurns: wall.quarterTurns,
        });
    }
    const upperFloor = await mustPlace(
        made,
        HomePiece.Floor,
        blockCell(0, 0, 6),
    );
    //  Reaching deck 1 block east of the core walls (clear of the 3 m lantern
    //  ring), plus an alternate outer wall at its south edge so removing one
    //  wall keeps alternate support.
    const reachDeck = await mustPlace(
        made,
        HomePiece.Floor,
        blockCell(1, 0, 6),
    );
    const reachSouth = readWallAnchor(2, true, 74, 78, baseLevel);
    await mustPlace(made, HomePiece.Wall, reachSouth.cell, {
        quarterTurns: reachSouth.quarterTurns,
    });
    //  Step past the building command rate-limit window before placing the
    //  second half of the fixture.
    made.step(40);
    //  Ramp leaning against the south edge of the upper floor.
    await mustPlace(made, HomePiece.Ramp, blockCell(0, -1, 0), {
        quarterTurns: 0,
    });
    //  Second-storey wall on wall, legacy low walls (placed by system since
    //  low walls are retired from player placement), gable end and gable roof.
    const upperWest = readWallAnchor(2, false, 76, 74, baseLevel + 6);
    const upperEast = readWallAnchor(2, false, 78, 74, baseLevel + 6);
    const upperSouth = readWallAnchor(2, true, 74, 76, baseLevel + 6);
    const upperNorth = readWallAnchor(2, true, 76, 76, baseLevel + 6);
    await mustPlace(made, HomePiece.Wall, upperWest.cell, {
        quarterTurns: upperWest.quarterTurns,
    });
    runAuthoritativeSystemForTest(made, (step) => {
        for (const anchor of [upperEast, upperSouth]) {
            const placed = placePiece(step, homePieces[HomePiece.LowWall], {
                cell: anchor.cell,
                quarterTurns: anchor.quarterTurns,
                variant: Facing.Wood,
            });
            if ("refusal" in placed) throw new Error(placed.refusal);
            linkPieceLantern(step, placed.entity);
        }
    });
    made.step();
    await mustPlace(made, HomePiece.GableEnd, upperNorth.cell, {
        quarterTurns: upperNorth.quarterTurns,
    });
    await mustPlace(made, HomePiece.GableRoof, blockCell(0, 0, 9), {
        quarterTurns: 1,
    });
    made.step(40);
    //  Isolated low-end-floor stairs (placed by system on a dedicated upper
    //  deck at blockCell(0, 1, 6) with NO ground beneath its low end and NO
    //  floor at its top at level +12): its ONLY support is `stairsDeck` under
    //  its low end, proving `buildSupportGraph` collects same-level stair
    //  supporters.
    let stairsDeck: Entity | null = null;
    let elevatedStairs: Entity | null = null;
    runAuthoritativeSystemForTest(made, (step) => {
        const deck = placePiece(step, homePieces[HomePiece.Floor], {
            cell: blockCell(0, 1, 6),
            quarterTurns: 0,
            variant: Facing.Wood,
        });
        if ("refusal" in deck) throw new Error(deck.refusal);
        linkPieceLantern(step, deck.entity);
        stairsDeck = deck.entity;
        const placed = placePiece(step, homePieces[HomePiece.Ramp], {
            cell: blockCell(0, 1, 6),
            quarterTurns: 0,
            variant: Facing.Wood,
        });
        if ("refusal" in placed) throw new Error(placed.refusal);
        linkPieceLantern(step, placed.entity);
        elevatedStairs = placed.entity;
    });
    made.step();
    expect(stairsDeck).not.toBeNull();
    expect(elevatedStairs).not.toBeNull();
    //  Fixtures on the upper decks: torch, chest, garden bed, kiln and
    //  crafting table.
    await mustPlace(made, HomePiece.Torch, at(77, 6, 75));
    await mustPlace(made, HomePiece.Chest, at(76, 6, 75));
    await mustPlace(made, HomePiece.GardenBed, at(76, 6, 74));
    await mustPlace(made, HomePiece.Kiln, at(78, 6, 74));
    //  Uncovered, so it stands as a save restores it.
    mustStand(made, HomePiece.CraftingTable, at(78, 6, 75));

    const entries = listHomePieces(made.world, site.x, site.z, homeMetres);
    expect(entries.length).toBeGreaterThanOrEqual(21);
    if (stairsDeck) {
        const deckPlaced = readPlacedFromEntity(stairsDeck);
        if (!deckPlaced) throw new Error("Expected placed stairs deck.");
        expect(countHeldByPiece(made.world, stairsDeck, deckPlaced)).toBe(1);
    }
    const probe = createGroundProbe(made.world);
    const allPlaced = entries.map((entry) => entry.placed);
    const baseline = readSupports(allPlaced, probe);

    //  Every single piece's countHeldByPiece must equal readSupports's loss.
    let sawNonZero = false;
    for (let index = 0; index < entries.length; index++) {
        const entry = entries[index];
        const without = allPlaced.filter((_, other) => other !== index);
        const after = readSupports(without, probe);
        let expectedLost = 0;
        let afterIndex = 0;
        for (let other = 0; other < entries.length; other++) {
            if (other === index) continue;
            if (
                after[afterIndex] === Support.None &&
                baseline[other] !== Support.None
            )
                expectedLost++;
            afterIndex++;
        }
        const actual = countHeldByPiece(made.world, entry.entity, entry.placed);
        expect(
            actual,
            `piece ${entry.placed.piece} at ${entry.placed.cell.join(",")}`,
        ).toBe(expectedLost);
        if (actual > 0) sawNonZero = true;
    }
    expect(sawNonZero).toBe(true);

    //  Repeated read hits cache and returns identical count; adding a new
    //  fixture onto an empty ground floor invalidates the cache immediately.
    const placedOf = (entity: Entity) => {
        const placed = readPlacedFromEntity(entity);
        if (!placed) throw new Error("Expected placed home piece.");
        return placed;
    };
    const freeFloor = await mustPlace(
        made,
        HomePiece.Floor,
        blockCell(1, -1, 0),
    );
    expect(countHeldByPiece(made.world, freeFloor, placedOf(freeFloor))).toBe(
        0,
    );
    expect(
        countHeldByPiece(made.world, reachDeck, placedOf(reachDeck)),
    ).toBeGreaterThan(0);
    const addedTorch = await mustPlace(made, HomePiece.Torch, at(78, 0, 72));
    //  Ground floor can also rest on ground, so test cache invalidation on the
    //  elevated reaching deck by adding a new torch on its free corner.
    const countBeforeTorch = countHeldByPiece(
        made.world,
        reachDeck,
        placedOf(reachDeck),
    );
    const upperTorch = await mustPlace(made, HomePiece.Torch, at(79, 6, 74));
    expect(countHeldByPiece(made.world, reachDeck, placedOf(reachDeck))).toBe(
        countBeforeTorch + 1,
    );
    expect(addedTorch.isAlive()).toBe(true);
    expect(upperTorch.isAlive()).toBe(true);
    expect(upperFloor.isAlive()).toBe(true);
});

/** A wall a storey down, on a rock under the west edge of the floor at
 *  `blockCell(0, 0)`, its top at the floor's level. */
function standSunkWall(made: Site) {
    const west = readWallAnchor(2, false, 76, 74, baseLevel - 6);
    const foot = readPieceCentre({ piece: HomePiece.Wall, ...west });
    let wall: Entity | null = null;
    runAuthoritativeSystemForTest(made, (step) => {
        const [x, y, z] = west.cell;
        spawn(step, propRockPrefab, {
            position: [foot[0], foot[1] - 0.5, foot[2]],
        });
        wall = spawn(step, homePieces[HomePiece.Wall], {
            position: foot,
            traits: [
                PieceTrait({
                    piece: HomePiece.Wall,
                    x,
                    y,
                    z,
                    quarterTurns: west.quarterTurns,
                    variant: Facing.Wood,
                    placedBy: readPlayerId(made.player),
                    isStored: false,
                    storedBy: "",
                }),
            ],
        });
        linkPieceLantern(step, wall);
    });
    made.step();
    if (!wall) throw new Error("Expected the sunk wall.");
    return wall as Entity;
}

const propRockPrefab = definePrefab("takeDownTestSupportRock", {
    collider: { shape: box({ size: [4, 1, 4] }) },
});

it("refreshes ground probes when a non-piece solid under a reaching deck disappears or appears without changing home pieces", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const wall = await mustPlace(made, HomePiece.Wall, blockCell(0, 0, 0));
    await mustPlace(made, HomePiece.Floor, blockCell(0, 0, 6));
    const reachDeck = await mustPlace(
        made,
        HomePiece.Floor,
        blockCell(1, 0, 6),
    );
    const wallPlaced = readPlacedFromEntity(wall);
    const deckPos = reachDeck.get(TransformTrait)?.position;
    if (!wallPlaced || !deckPos)
        throw new Error("Expected placed wall and reach deck transform.");

    //  Spawn a fixed non-piece solid (like a rock) right beneath the reaching
    //  deck so the deck rests on it and the wall holds 0 pieces.
    let rock: Entity | null = null;
    runAuthoritativeSystemForTest(made, (step) => {
        rock = spawn(step, propRockPrefab, {
            position: [deckPos.x, deckPos.y - 0.5, deckPos.z],
        });
    });
    made.step();

    //  Warm the support topology cache while the rock holds the reaching deck.
    expect(countHeldByPiece(made.world, wall, wallPlaced)).toBe(0);
    expect(
        readTakeDown(made.world, { player: made.player, entity: wall }),
    ).toMatchObject({
        canTakeDown: true,
    });

    //  Remove ONLY the non-piece rock without touching any home piece or
    //  terrain. The cached topology stays warm, yet fresh ground probing must
    //  immediately see that the wall now holds both upper floors.
    runAuthoritativeSystemForTest(made, (step) => {
        if (rock) destroy(step, rock);
    });
    made.step();

    expect(countHeldByPiece(made.world, wall, wallPlaced)).toBe(2);
    expect(
        readTakeDown(made.world, { player: made.player, entity: wall }),
    ).toMatchObject({
        canTakeDown: false,
        refusal: BuildRefusal.Invalid,
        detail: TakeDownRefusalLine.HoldsPieces,
        heldCount: 2,
    });
    expect(await takeDownAs(made, wall)).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.Invalid,
        detail: TakeDownRefusalLine.HoldsPieces,
    });
    expect(wall.isAlive()).toBe(true);

    //  Re-spawn the rock without changing any home piece: fresh ground probing
    //  must clear the cached veto and let the wall come down cleanly.
    runAuthoritativeSystemForTest(made, (step) => {
        spawn(step, propRockPrefab, {
            position: [deckPos.x, deckPos.y - 0.5, deckPos.z],
        });
    });
    made.step();

    expect(countHeldByPiece(made.world, wall, wallPlaced)).toBe(0);
    expect(
        readTakeDown(made.world, { player: made.player, entity: wall }),
    ).toMatchObject({
        canTakeDown: true,
    });
    expect(await takeDownAs(made, wall)).toMatchObject({
        status: CommandStatus.Accepted,
    });
    expect(wall.isAlive()).toBe(false);
});

it("matches readSupports when exceeding the 48-piece local affected cone and across tall multi-storey 4x4 floors", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    //  Case 1: 51 stacked aligned walls (exceeds maxLocalAffected = 48) with no
    //  alternate support. Removing the ground-level wall must trigger the full
    //  graph fallback and report an exact loss of 50 walls (matching
    //  `readSupports`), vetoing take-down.
    let baseWall: Entity | null = null;
    runAuthoritativeSystemForTest(made, (step) => {
        for (let storey = 0; storey < 51; storey++) {
            const anchor = readWallAnchor(
                2,
                false,
                76,
                74,
                baseLevel + storey * 6,
            );
            const placed = placePiece(step, homePieces[HomePiece.Wall], {
                cell: anchor.cell,
                quarterTurns: anchor.quarterTurns,
                variant: Facing.Wood,
            });
            if ("refusal" in placed) throw new Error(placed.refusal);
            linkPieceLantern(step, placed.entity);
            if (storey === 0) baseWall = placed.entity;
        }
    });
    made.step();
    if (!baseWall) throw new Error("Expected base wall.");
    const basePlaced = readPlacedFromEntity(baseWall);
    if (!basePlaced) throw new Error("Expected placed base wall.");

    const stackEntries = listHomePieces(made.world, site.x, site.z, homeMetres);
    const stackProbe = createGroundProbe(made.world);
    const stackPlaced = stackEntries.map((entry) => entry.placed);
    const stackBefore = readSupports(stackPlaced, stackProbe);
    const baseIndex = stackEntries.findIndex(
        (entry) => entry.entity === baseWall,
    );
    const stackAfter = readSupports(
        stackPlaced.filter((_, i) => i !== baseIndex),
        stackProbe,
    );
    let expectedStackLost = 0;
    let afterIdx = 0;
    for (let i = 0; i < stackEntries.length; i++) {
        if (i === baseIndex) continue;
        if (
            stackAfter[afterIdx] === Support.None &&
            stackBefore[i] !== Support.None
        )
            expectedStackLost++;
        afterIdx++;
    }
    expect(expectedStackLost).toBe(50);
    expect(countHeldByPiece(made.world, baseWall, basePlaced)).toBe(50);
    expect(
        readTakeDown(made.world, { player: made.player, entity: baseWall }),
    ).toMatchObject({
        canTakeDown: false,
        refusal: BuildRefusal.Invalid,
        detail: TakeDownRefusalLine.HoldsPieces,
        heldCount: 50,
    });

    //  Case 2: 3-storey 4x4 block structure with redundant wall columns on
    //  every storey (well over 48 pieces above storey 1). Removing an upper
    //  first-storey interior wall must prove surviving downward wall paths and
    //  match `readSupports` (0 lost).
    let upperWall: Entity | null = null;
    runAuthoritativeSystemForTest(made, (step) => {
        for (const entity of made.world.query(PieceTrait))
            demolishPiece(step, entity);
        for (let storey = 0; storey < 3; storey++) {
            for (let bx = 0; bx < 4; bx++) {
                for (let bz = 0; bz < 4; bz++) {
                    const westAnchor = readWallAnchor(
                        2,
                        false,
                        76 + bx * 2,
                        74 + bz * 2,
                        baseLevel + storey * 6,
                    );
                    const wall = placePiece(step, homePieces[HomePiece.Wall], {
                        cell: westAnchor.cell,
                        quarterTurns: westAnchor.quarterTurns,
                        variant: Facing.Wood,
                    });
                    if ("refusal" in wall) throw new Error(wall.refusal);
                    linkPieceLantern(step, wall.entity);
                    if (bx === 1 && bz === 1 && storey === 1)
                        upperWall = wall.entity;
                }
            }
            for (let bz = 0; bz < 4; bz++) {
                const eastAnchor = readWallAnchor(
                    2,
                    false,
                    76 + 8,
                    74 + bz * 2,
                    baseLevel + storey * 6,
                );
                const wall = placePiece(step, homePieces[HomePiece.Wall], {
                    cell: eastAnchor.cell,
                    quarterTurns: eastAnchor.quarterTurns,
                    variant: Facing.Wood,
                });
                if ("refusal" in wall) throw new Error(wall.refusal);
                linkPieceLantern(step, wall.entity);
            }
            for (let bx = 0; bx < 4; bx++) {
                for (let bz = 0; bz < 4; bz++) {
                    const floor = placePiece(
                        step,
                        homePieces[HomePiece.Floor],
                        {
                            cell: blockCell(bx, bz, (storey + 1) * 6),
                            quarterTurns: 0,
                            variant: Facing.Wood,
                        },
                    );
                    if ("refusal" in floor) throw new Error(floor.refusal);
                    linkPieceLantern(step, floor.entity);
                }
            }
        }
    });
    made.step();
    if (!upperWall) throw new Error("Expected upper interior wall.");
    const upperPlaced = readPlacedFromEntity(upperWall);
    if (!upperPlaced) throw new Error("Expected placed upper wall.");

    const towerEntries = listHomePieces(made.world, site.x, site.z, homeMetres);
    const towerProbe = createGroundProbe(made.world);
    const towerPlaced = towerEntries.map((entry) => entry.placed);
    const towerBefore = readSupports(towerPlaced, towerProbe);
    const upperIndex = towerEntries.findIndex(
        (entry) => entry.entity === upperWall,
    );
    const towerAfter = readSupports(
        towerPlaced.filter((_, i) => i !== upperIndex),
        towerProbe,
    );
    let expectedTowerLost = 0;
    let towerAfterIdx = 0;
    for (let i = 0; i < towerEntries.length; i++) {
        if (i === upperIndex) continue;
        if (
            towerAfter[towerAfterIdx] === Support.None &&
            towerBefore[i] !== Support.None
        )
            expectedTowerLost++;
        towerAfterIdx++;
    }
    expect(expectedTowerLost).toBe(0);
    expect(countHeldByPiece(made.world, upperWall, upperPlaced)).toBe(0);
});
