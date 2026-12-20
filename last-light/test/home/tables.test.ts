// @vitest-environment node
import { expect } from "vitest";
import {
    InteractChoiceTrait,
    InteractTrait,
    requireAuthority,
    spawn,
    TransformTrait,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { Quaternion, Vector3 } from "three";
import { PieceTrait, readPlacement } from "@spawnite/engine/building";
import { countItem } from "@spawnite/engine/inventory";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import {
    homeFadeAfterSeconds,
    homeFadeSeconds,
    takePiece,
    returnPiece,
} from "../../src/home/fade";
import { homePieces } from "../../src/home/kit";
import { readPieceCentre, type PlacedPiece } from "../../src/home/layout";
import { Facing, HomePiece, Material } from "../../src/home/pieces";
import {
    TableRefusal,
    tableRefusalLines,
    TableTier,
} from "../../src/home/table";
import {
    findTableAt,
    readTableFor,
    TableRead,
    TableShelterTrait,
    tableUser,
} from "../../src/home/tables";
import {
    BenchItem,
    BenchRefusal,
    findCraftRefusal,
} from "../../src/lantern/bench";
import { addCraftOrder, readCraftQueue } from "../../src/lantern/craftQueue";
import { LanternPieceTrait } from "../../src/lantern/save";
import { HomeGoneTrait } from "../../src/home/traits";
import { readLanternLights } from "../../src/night/lanterns";
import { readStartList } from "../../src/night/list";
import { callSiege, endSiege, SiegeStage } from "../../src/night/siege";
import { columnLeaveSeconds } from "../../src/night/firstDusk";
import { spawnTestLantern } from "../group/fixtures";
import {
    at,
    groundY,
    makeSite,
    mustPlace,
    mustStand,
    placeAs,
    setLevel,
    start,
    type Site,
} from "./site";

//  The crafting table on the room: placed for 32 wood at level 2 under a
//  roof of its own home, it makes every recipe but a bandage and the pick
//  there, grows with the lantern, and shuts for its home's night. A table
//  saved with no cover over it still stands, and makes nothing until one
//  is built over it.

/** The table's cell, 2 m from Ada, inside the home's light. */
const tableCell = at(75, 0, 72);

/** Spawns `piece` at `cell` as the building kit places it, linked to
 *  `lantern`: a fixture's cover, with no walls to hold it. */
function spawnCover(
    made: Site,
    piece: HomePiece,
    cell: PlacedPiece["cell"],
    lantern: Entity = made.lantern,
) {
    const placed: PlacedPiece = { piece, cell, quarterTurns: 0 };
    return spawn(requireAuthority(made.world), homePieces[piece], {
        position: readPieceCentre(placed),
        traits: [
            PieceTrait({
                piece,
                x: cell[0],
                y: cell[1],
                z: cell[2],
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: "",
                isStored: false,
                storedBy: "",
            }),
            LanternPieceTrait({ lantern }),
        ],
    });
}

/** A floor block over the table's cell, `levels` half metres up. */
const coverCell = (levels: number) => at(74, levels, 72);

/** Ada's craft refusal at `made` for `item`, by default charcoal revolver
 *  rounds, a level 2 recipe. */
function readCraftAt(made: Site) {
    return (item = BenchItem.RevolverCharcoalRounds) =>
        findCraftRefusal(made.world, made.player, item);
}

/** A table Ada placed under a floor of her home, the floor, and her craft
 *  refusal at it. */
async function placeTable(made: Site) {
    const roof = spawnCover(made, HomePiece.Floor, coverCell(6));
    made.step();
    const table = await mustPlace(made, HomePiece.CraftingTable, tableCell);
    return { table, roof, readCraft: readCraftAt(made) };
}

/** A table standing with no cover over it, as a home saved before the
 *  hammer asked for one restores it, and Ada's craft refusal at it. */
function standBareTable(made: Site, cell = tableCell) {
    const table = mustStand(made, HomePiece.CraftingTable, cell);
    return { table, readCraft: readCraftAt(made) };
}

/** A night rung at the site's lantern, under way. */
function ring(made: Site) {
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
    if (!siege) throw new Error("No siege.");
    return siege;
}

/** Steps the site `seconds` on, a tenth at a time. */
function pass(made: Site, from: number, seconds: number) {
    for (let step = 0.1; step <= seconds + 1e-6; step += 0.1) {
        setUnixSeconds(made.world, from + step);
        made.step();
    }
    return from + seconds;
}

it("is placed from lantern level 2 for 32 wood under its home's roof, and refused at level 1 or uncovered", async ({
    createTestWorld,
}) => {
    const low = makeSite(createTestWorld, { level: 1 });
    const refused = await placeAs(low, HomePiece.CraftingTable, tableCell);
    expect(refused.piece).toBeNull();

    const made = makeSite(createTestWorld, { level: 2 });
    const before = countItem(made.character, Material.Wood);
    const open = await placeAs(made, HomePiece.CraftingTable, tableCell);
    expect(open.piece).toBeNull();
    expect(open.answer).toMatchObject({
        detail: tableRefusalLines[TableRefusal.NoCover],
    });
    expect(countItem(made.character, Material.Wood)).toBe(before);
    spawnCover(made, HomePiece.GableRoof, coverCell(6));
    made.step();
    await mustPlace(made, HomePiece.CraftingTable, tableCell);
    expect(before - countItem(made.character, Material.Wood)).toBe(32);
});

it("makes nothing at a table saved uncovered, and makes its recipes once a roof of its home stands over it", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const { table, readCraft } = standBareTable(made);
    made.step();
    expect(readCraft()).toBe(BenchRefusal.TableNoCover);
    expect(table.get(TableShelterTrait)?.shelter).toBe(TableRefusal.NoCover);

    spawnCover(made, HomePiece.GableRoof, coverCell(6));
    made.step();
    //  Past the place's checks: the bag holds no charcoal for the rounds.
    expect(readCraft()).toBe(BenchRefusal.NotEnough);
    expect(table.get(TableShelterTrait)?.shelter).toBe("");
    //  The page reads the same from the kept shelter.
    expect(
        findTableAt(made.world, made.player, TableRead.Kept)?.refusal,
    ).toBeNull();
});

it("reads each table's own prompt for a member, and none for a visitor", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 4 });
    const { table } = await placeTable(made);
    //  A table saved uncovered beside it, nearer to nobody in particular.
    const { table: bare } = standBareTable(made, at(77, 0, 71));
    made.step();
    expect(readTableFor(made.world, table, made.player)).toEqual({
        tier: TableTier.Two,
        refusal: null,
    });
    expect(readTableFor(made.world, bare, made.player)).toEqual({
        tier: TableTier.Two,
        refusal: TableRefusal.NoCover,
    });
    const visitor = addPlayer(made.world, { name: "Bo" });
    expect(readTableFor(made.world, table, visitor)).toBeNull();
});

it("offers a visitor no press on the table, before its night and after its return", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const { table } = await placeTable(made);
    const tableAt = table.get(TransformTrait)!.position;
    const adaAt = made.character.get(TransformTrait)!.position;
    //  Away from Ada, past the table: Bo, then a crate Bo may open.
    const away = new Vector3(
        tableAt.x - adaAt.x,
        0,
        tableAt.z - adaAt.z,
    ).normalize();
    const beyond = (metres: number, up: number) =>
        new Vector3(
            tableAt.x + away.x * metres,
            groundY + up,
            tableAt.z + away.z * metres,
        );
    const boAt = beyond(1, 0);
    const bo = spawnBareCharacter(made.world, {
        position: { x: boAt.x, y: boAt.y, z: boAt.z },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const visitor = addPlayer(made.world, { name: "Bo", controlled: bo });
    const crate = spawn(requireAuthority(made.world), {
        traits: [
            TransformTrait({
                position: beyond(2.4, 0.5),
                rotation: new Quaternion(),
                scale: new Vector3(1, 1, 1),
            }),
            InteractTrait({ prompt: "Open", radius: 2 }),
        ],
    });
    const readChoice = (player: PlayerEntity) =>
        player.get(InteractChoiceTrait)?.interactable ?? null;
    made.step();
    expect(readChoice(made.player)).toBe(table);
    expect(readChoice(visitor)).toBe(crate);
    //  Taken by a night and returned, it keeps who may press it.
    runAuthoritativeSystemForTest(made, (step) => takePiece(step, table));
    made.step();
    runAuthoritativeSystemForTest(made, (step) => returnPiece(step, table));
    made.step();
    expect(table.get(InteractTrait)?.targets).toEqual([tableUser]);
    expect(readChoice(made.player)).toBe(table);
    expect(readChoice(visitor)).toBe(crate);
});

it("takes another home's roof as no cover", async ({ createTestWorld }) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const neighbour = spawnTestLantern(made.world, {
        position: [400, groundY, 400],
        level: 2,
        emptyAtSeconds: start + 1e6,
        planter: "bo",
    });
    spawnCover(made, HomePiece.Floor, coverCell(6), neighbour);
    made.step();
    const refused = await placeAs(made, HomePiece.CraftingTable, tableCell);
    expect(refused.piece).toBeNull();
    expect(refused.answer).toMatchObject({
        detail: tableRefusalLines[TableRefusal.NoCover],
    });
    const { readCraft } = standBareTable(made);
    made.step();
    expect(readCraft()).toBe(BenchRefusal.TableNoCover);
});

it("refuses the hammer's ghost of an uncovered table as the room does, and allows it under the roof", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const readGhost = () =>
        readPlacement(made.world, {
            player: made.player,
            piece: homePieces[HomePiece.CraftingTable],
            cell: tableCell,
            quarterTurns: 0,
            variant: Facing.Wood,
        });
    made.step();
    expect(readGhost().refusal).toBeTruthy();
    expect(readGhost().detail).toBe(tableRefusalLines[TableRefusal.NoCover]);
    spawnCover(made, HomePiece.GableRoof, coverCell(6));
    made.step();
    expect(readGhost().refusal).toBeFalsy();
});

it("names the roof before the bag where both are missing", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2, materials: {} });
    const refused = await placeAs(made, HomePiece.CraftingTable, tableCell);
    expect(refused.answer).toMatchObject({
        detail: tableRefusalLines[TableRefusal.NoCover],
    });
});

it("places a table under a roof still on its way back from its home's night", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const roof = spawnCover(made, HomePiece.Floor, coverCell(6));
    made.step();
    runAuthoritativeSystemForTest(made, (step) => takePiece(step, roof));
    made.step();
    const table = await mustPlace(made, HomePiece.CraftingTable, tableCell);
    const readCraft = readCraftAt(made);
    expect(readCraft()).toBe(BenchRefusal.TableNotBack);
    runAuthoritativeSystemForTest(made, (step) => returnPiece(step, roof));
    made.step();
    expect(readCraft()).toBe(BenchRefusal.NotEnough);
    expect(table.get(TableShelterTrait)?.shelter).toBe("");
});

it("makes nothing for a player past 3 m of it", async ({ createTestWorld }) => {
    const made = makeSite(createTestWorld, { level: 2 });
    //  5 m east of Ada, under its own roof.
    spawnCover(made, HomePiece.Floor, at(76, 6, 70));
    made.step();
    await mustPlace(made, HomePiece.CraftingTable, at(77, 0, 71));
    made.step();
    expect(
        findCraftRefusal(
            made.world,
            made.player,
            BenchItem.RevolverCharcoalRounds,
        ),
    ).toBe(BenchRefusal.NoBench);
    expect(findTableAt(made.world, made.player, TableRead.Fresh)).toBeNull();
});

it("makes bandages and the pick anywhere, with no table", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    for (const item of [BenchItem.Bandage, BenchItem.Pick])
        expect(findCraftRefusal(made.world, made.player, item)).not.toBe(
            BenchRefusal.NoBench,
        );
    expect(
        findCraftRefusal(
            made.world,
            made.player,
            BenchItem.RevolverCharcoalRounds,
        ),
    ).toBe(BenchRefusal.NoBench);
});

it("shuts from the bell, and opens once the table and its roof have returned", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const { table, roof, readCraft } = await placeTable(made);
    made.step();
    const siege = ring(made);
    made.step();
    expect(readCraft()).toBe(BenchRefusal.HomeGone);
    const now = pass(made, start, homeFadeAfterSeconds + homeFadeSeconds + 0.2);
    expect(table.has(HomeGoneTrait)).toBe(true);
    expect(readCraft()).toBe(BenchRefusal.HomeGone);
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Held),
    );
    made.step();
    expect(readCraft()).toBe(BenchRefusal.TableNotBack);
    pass(made, now, columnLeaveSeconds + 0.5);
    expect(table.has(HomeGoneTrait)).toBe(false);
    expect(roof.has(HomeGoneTrait)).toBe(false);
    expect(readCraft()).toBe(BenchRefusal.NotEnough);
});

it("waits for its roof where the table is back and the roof is not", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const { table, roof, readCraft } = await placeTable(made);
    made.step();
    runAuthoritativeSystemForTest(made, (step) => takePiece(step, roof));
    made.step();
    expect(readCraft()).toBe(BenchRefusal.TableNotBack);
    expect(table.get(TableShelterTrait)?.shelter).toBe(TableRefusal.NotBack);
    runAuthoritativeSystemForTest(made, (step) => returnPiece(step, roof));
    made.step();
    expect(readCraft()).toBe(BenchRefusal.NotEnough);
    expect(table.get(TableShelterTrait)?.shelter).toBe("");
});

it.for([
    [3, TableTier.One],
    [4, TableTier.Two],
    [6, TableTier.Two],
    [7, TableTier.Three],
] as const)(
    "stands at lantern level %i at tier %i",
    async ([level, tier], { createTestWorld }) => {
        const made = makeSite(createTestWorld, { level: 2 });
        await placeTable(made);
        setLevel(made, level);
        expect(
            findTableAt(made.world, made.player, TableRead.Fresh)?.tier,
        ).toBe(tier);
    },
);

it("finishes an order accepted before the bell while the night runs", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    await placeTable(made);
    made.step();
    const paid = runAuthoritativeSystemForTest(made, (step) =>
        addCraftOrder(step, made.player, {
            item: BenchItem.RevolverCharcoalRounds,
            count: 1,
            made: 6,
            cost: {},
        }),
    );
    //  Queued, and paid nothing: a cost with no embers splits to none.
    expect(paid).toEqual({ carried: 0, banked: 0 });
    ring(made);
    pass(made, start, 6);
    expect(readCraftQueue(made.character).orders).toHaveLength(0);
    expect(countItem(made.character, BenchItem.RevolverCharcoalRounds)).toBe(6);
});
