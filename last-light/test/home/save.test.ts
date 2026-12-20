// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    addTrait,
    createHeadlessGame,
    defineGame,
    defineSave,
    defineTrait,
    HealthTrait,
    InteractTrait,
    requireAuthority,
    spawn,
    stepSeconds,
    TransformTrait,
    type Entity,
    type HeadlessGame,
    type SpawnOptions,
} from "@spawnite/engine/core";
import {
    buildingSaves,
    findPieceAt,
    PieceSlot,
    PieceTrait,
} from "@spawnite/engine/building";
import {
    readEachSaveRecords,
    setUnixSeconds,
    writeEachSaveRecords,
    type StoredEachRecord,
} from "@spawnite/engine/testing";
import { Material } from "../../src/gathering/kinds";
import { game } from "../../src/game";
import { DoorTrait, doorPrompts } from "../../src/home/doors";
import { homePieces } from "../../src/home/kit";
import { readPieceCentre, type PlacedPiece } from "../../src/home/layout";
import { Facing, HomePiece, readPieceFacing } from "../../src/home/pieces";
import { holdKiln, readKilnStacks } from "../../src/home/kiln";
import { homeSaves } from "../../src/home/save";
import { TableShelterTrait, tableUser } from "../../src/home/tables";
import {
    ChestTrait,
    chestSlots,
    HomeGoneTrait,
    KilnInput,
    KilnRecordTrait,
    KilnTrait,
    TableRecordTrait,
} from "../../src/home/traits";
import { BenchItem } from "../../src/lantern/benchItem";
import {
    InventoryTrait,
    StorageTrait,
    transferStack,
    type ItemStack,
} from "@spawnite/engine/inventory";
import { LanternTrait } from "../../src/lantern/lantern";
import {} from "../../src/lantern/lanterns.plugin";
import {
    LanternPieceTrait,
    lanternSave,
    listLanternPieces,
} from "../../src/lantern/save";
import { spawnTestLantern } from "../group/fixtures";
import { openWorldRecord } from "../world/worldRecord";

//  A home in the world's own record: one session reads the world's
//  record, and the next world loads it, as a restart does. The session is
//  a room's that holds its world, which keeps the world's record apart.
//  The case makes a game of the example's plugins that lists the home's
//  saves and the lantern's, as the game lists them.

const worldGame = defineGame({
    name: "home-world",
    start: "valley",
    plugins: game.plugins,
    worlds: true,
    worldSaves: {
        lanterns: lanternSave,
        ...buildingSaves,
        ...homeSaves,
    },
});

const start = 1_800_000_000;
const byText = (first = "", second = "") => first.localeCompare(second);
const games: HeadlessGame[] = [];
afterEach(() => {
    for (const each of games.splice(0)) each.world.destroy();
});

/** A world of the game with `world` loaded as its record, and a read of
 *  its record as a checkpoint takes it. */
async function openWorld(world: unknown = null, onGame = worldGame) {
    const room = await createHeadlessGame({
        scene: () => undefined,
        game: onGame,
    });
    games.push(room);
    setUnixSeconds(room.world, start);
    const record = openWorldRecord(room.world, world, { game: onGame });
    return { ...room, leave: () => record.read() };
}

/** Spawns `placed` as the building kit places it, linked to `lantern`,
 *  with `traits` of its own. */
function spawnPiece(
    world: HeadlessGame["world"],
    lantern: Entity,
    placed: PlacedPiece,
    variant: string,
    traits: NonNullable<SpawnOptions["traits"]> = [],
) {
    const [x, y, z] = placed.cell;
    return spawn(requireAuthority(world), homePieces[placed.piece], {
        position: readPieceCentre(placed),
        traits: [
            PieceTrait({
                piece: placed.piece,
                x,
                y,
                z,
                quarterTurns: placed.quarterTurns,
                variant,
                placedBy: "ada",
                isStored: false,
                storedBy: "",
            }),
            LanternPieceTrait({ lantern }),
            ...traits,
        ],
    });
}

it("brings a home back in the next room: its pieces, their lantern, an open door and a chest's stacks", async () => {
    const first = await openWorld();
    const lantern = spawnTestLantern(first.world, {
        position: [150, 0, 150],
        level: 12,
        emptyAtSeconds: start + 86_400,
        planter: "ada",
        isPrefab: true,
    });
    spawnPiece(
        first.world,
        lantern,
        {
            piece: HomePiece.Floor,
            cell: [76, 0, 74],
            quarterTurns: 0,
        },
        "",
    );
    spawnPiece(
        first.world,
        lantern,
        { piece: HomePiece.Wall, cell: [78, 0, 74], quarterTurns: 0 },
        Facing.Blackwood,
    );
    spawnPiece(
        first.world,
        lantern,
        { piece: HomePiece.Door, cell: [76, 0, 74], quarterTurns: 2 },
        "",
        [
            DoorTrait({ isOpen: true, leaf: 3 }),
            InteractTrait({ prompt: doorPrompts.open, radius: 2 }),
        ],
    );
    spawnPiece(
        first.world,
        lantern,
        { piece: HomePiece.Chest, cell: [77, 0, 75], quarterTurns: 0 },
        "",
        [
            ChestTrait({
                stacks: [
                    { item: Material.Wood, count: 5 },
                    null,
                    { item: "ore", count: 2 },
                ],
            }),
        ],
    );
    const saved = first.leave();

    const next = await openWorld(saved);
    //  The links come back as the load ends, on the world's first step.
    stepSeconds(next, 0.1);
    const [restored] = next.world.query(LanternTrait);
    expect(restored).toBeDefined();
    const pieces = listLanternPieces(next.world, restored);
    const byName = (name: HomePiece) =>
        pieces.find((piece) => piece.get(PieceTrait)?.piece === name);
    expect(
        pieces.map((piece) => piece.get(PieceTrait)?.piece).sort(byText),
    ).toEqual(
        [HomePiece.Chest, HomePiece.Door, HomePiece.Floor, HomePiece.Wall].sort(
            byText,
        ),
    );
    const wall = byName(HomePiece.Wall)!;
    expect(wall.get(PieceTrait)).toMatchObject({
        x: 78,
        y: 0,
        z: 74,
        variant: Facing.Blackwood,
        placedBy: "ada",
    });
    const at = wall.get(TransformTrait)?.position;
    expect([at?.x, at?.y, at?.z]).toEqual(
        readPieceCentre({
            piece: HomePiece.Wall,
            cell: [78, 0, 74],
            quarterTurns: 0,
        }),
    );
    const door = byName(HomePiece.Door)!;
    expect(door.get(DoorTrait)?.isOpen).toBe(true);
    expect(door.get(InteractTrait)?.prompt).toBe(doorPrompts.open);
    expect(door.get(PieceTrait)?.quarterTurns).toBe(2);
    expect(
        byName(HomePiece.Chest)?.get(StorageTrait)?.stacks.slice(0, 3),
    ).toEqual([
        { item: Material.Wood, count: 5 },
        null,
        { item: "ore", count: 2 },
    ]);
});

it("brings a crafting table back in the next room, linked to its lantern, pressed only by its group, and covered again", async () => {
    const first = await openWorld();
    const lantern = spawnTestLantern(first.world, {
        position: [150, 0, 150],
        level: 4,
        emptyAtSeconds: start + 86_400,
        planter: "ada",
        isPrefab: true,
    });
    spawnPiece(
        first.world,
        lantern,
        { piece: HomePiece.CraftingTable, cell: [77, 0, 75], quarterTurns: 2 },
        "",
    );
    //  A floor block 3 m over it, its cover.
    spawnPiece(
        first.world,
        lantern,
        { piece: HomePiece.Floor, cell: [76, 6, 75], quarterTurns: 0 },
        "",
    );
    const saved = first.leave();

    const next = await openWorld(saved);
    stepSeconds(next, 0.1);
    const [restored] = next.world.query(LanternTrait);
    const table = listLanternPieces(next.world, restored).find(
        (piece) => piece.get(PieceTrait)?.piece === HomePiece.CraftingTable,
    );
    expect(table?.get(PieceTrait)).toMatchObject({
        x: 77,
        y: 0,
        z: 75,
        quarterTurns: 2,
    });
    expect(table?.get(InteractTrait)?.targets).toEqual([tableUser]);
    //  Read again from the pieces, never saved.
    expect(table?.get(TableShelterTrait)?.shelter).toBe("");
});

//  Stone left the economy: a record kept
//  before then loads with its stone facing read as the plain one, and its
//  stone as nothing.
it("loads a stone-faced wall that stands and reads as the plain one, and drops a chest's stone", async () => {
    const first = await openWorld();
    const lantern = spawnTestLantern(first.world, {
        position: [150, 0, 150],
        level: 12,
        emptyAtSeconds: start + 86_400,
        planter: "ada",
        isPrefab: true,
    });
    spawnPiece(
        first.world,
        lantern,
        { piece: HomePiece.Wall, cell: [78, 0, 74], quarterTurns: 0 },
        "stone",
    );
    spawnPiece(
        first.world,
        lantern,
        { piece: HomePiece.Chest, cell: [77, 0, 75], quarterTurns: 0 },
        "",
        [
            ChestTrait({
                stacks: [
                    { item: "stone", count: 7 },
                    { item: "timber", count: 5 },
                ],
            }),
        ],
    );
    const next = await openWorld(first.leave());
    stepSeconds(next, 0.1);
    const [restored] = next.world.query(LanternTrait);
    const pieces = listLanternPieces(next.world, restored);
    const byName = (name: HomePiece) =>
        pieces.find((piece) => piece.get(PieceTrait)?.piece === name);
    const wall = byName(HomePiece.Wall);
    expect(wall?.isAlive()).toBe(true);
    expect(readPieceFacing(wall?.get(PieceTrait)?.variant ?? "")).toBe(
        Facing.Wood,
    );
    expect(
        byName(HomePiece.Chest)?.get(StorageTrait)?.stacks.slice(0, 2),
    ).toEqual([null, { item: Material.Wood, count: 5 }]);
});

it("drops a saved spike row as it loads, linked to its lantern or not, and keeps its home's other pieces", async () => {
    const first = await openWorld();
    const lantern = spawnTestLantern(first.world, {
        position: [150, 0, 150],
        level: 12,
        emptyAtSeconds: start + 86_400,
        planter: "ada",
        isPrefab: true,
    });
    for (const x of [76, 80, 84])
        spawnPiece(
            first.world,
            lantern,
            { piece: HomePiece.Torch, cell: [x, 0, 74], quarterTurns: 0 },
            "",
        );
    const saved = first.leave() as { each?: unknown };
    const records = Object.fromEntries(
        Object.entries(readEachSaveRecords(saved.each)).filter(
            (entry): entry is [string, StoredEachRecord] => entry[1] !== null,
        ),
    );
    //  The torches at x 80 and 84 become spike rows, as a record kept one
    //  before the piece left: its prefab and its piece by the names they
    //  saved. The one at 84 has no link to a lantern.
    let rows = 0;
    for (const record of Object.values(records))
        for (const part of Object.values(record.parts))
            if (part?.piece === HomePiece.Torch && part.x !== 76) {
                part.piece = "homeSpikeRow";
                record.prefab = "homeSpikeRow";
                if (part.x === 84) delete record.parts["game.lanternPieces"];
                rows++;
            }
    expect(rows).toBe(2);
    const next = await openWorld({
        ...saved,
        each: writeEachSaveRecords(worldGame, { saves: {}, records }),
    });
    //  Before any step: no room reads a cell or a count it still holds.
    const named = (pieces: Iterable<Entity>) =>
        Array.from(pieces, (piece) => piece.get(PieceTrait)?.piece);
    expect(named(next.world.query(PieceTrait))).toEqual([HomePiece.Torch]);
    for (const x of [80, 84])
        expect(findPieceAt(next.world, [x, 0, 74], PieceSlot.Inside)).toBe(
            null,
        );
    expect(findPieceAt(next.world, [76, 0, 74], PieceSlot.Inside)).not.toBe(
        null,
    );
    const kept = readEachSaveRecords((next.leave() as { each?: unknown }).each);
    expect(
        Object.values(kept).filter(
            (record) => record?.prefab === "homeSpikeRow",
        ),
    ).toEqual([]);
    stepSeconds(next, 0.1);
    const [restored] = next.world.query(LanternTrait);
    expect(named(listLanternPieces(next.world, restored))).toEqual([
        HomePiece.Torch,
    ]);
});

it("drops a saved spike row as it loads in a world that kept no lantern", async () => {
    const first = await openWorld();
    const lantern = spawnTestLantern(first.world, {
        position: [150, 0, 150],
        level: 12,
        emptyAtSeconds: start + 86_400,
        planter: "ada",
        isPrefab: true,
    });
    for (const x of [76, 80])
        spawnPiece(
            first.world,
            lantern,
            { piece: HomePiece.Torch, cell: [x, 0, 74], quarterTurns: 0 },
            "",
        );
    const saved = first.leave() as { each?: unknown };
    //  The lantern's record goes, and the torch at 80 becomes a spike row
    //  with no link to a lantern, as a record kept one before it left.
    const records: Record<string, StoredEachRecord> = {};
    for (const [id, record] of Object.entries(
        readEachSaveRecords(saved.each),
    )) {
        if (!record || record.parts["game.lanterns"]) continue;
        delete record.parts["game.lanternPieces"];
        for (const part of Object.values(record.parts))
            if (part?.piece === HomePiece.Torch && part.x === 80) {
                part.piece = "homeSpikeRow";
                record.prefab = "homeSpikeRow";
            }
        records[id] = record;
    }
    const next = await openWorld({
        ...saved,
        each: writeEachSaveRecords(worldGame, { saves: {}, records }),
    });
    //  Before any step, and in the next checkpoint.
    expect(
        Array.from(
            next.world.query(PieceTrait),
            (piece) => piece.get(PieceTrait)?.piece,
        ),
    ).toEqual([HomePiece.Torch]);
    expect(findPieceAt(next.world, [80, 0, 74], PieceSlot.Inside)).toBe(null);
    const kept = readEachSaveRecords((next.leave() as { each?: unknown }).each);
    expect(
        Object.values(kept).filter(
            (record) => record?.prefab === "homeSpikeRow",
        ),
    ).toEqual([]);
});

it("keeps the stacks a player moves into a chest's storage across a restart, under the chest's own record", async () => {
    const first = await openWorld();
    const lantern = spawnTestLantern(first.world, {
        position: [150, 0, 150],
        level: 2,
        emptyAtSeconds: start + 86_400,
        planter: "ada",
        isPrefab: true,
    });
    const chest = spawnPiece(
        first.world,
        lantern,
        { piece: HomePiece.Chest, cell: [77, 0, 75], quarterTurns: 0 },
        "",
    );
    stepSeconds(first, 0.1);
    expect(chest.get(StorageTrait)?.stacks).toHaveLength(chestSlots);
    const holder = spawn(requireAuthority(first.world), {
        traits: [
            InventoryTrait({
                stacks: [
                    { item: Material.Wood, count: 7 },
                    { item: "ore", count: 3 },
                ],
            }),
        ],
    });
    const authority = requireAuthority(first.world);
    transferStack(authority, holder, { slot: 0, target: chest });
    transferStack(authority, holder, {
        slot: 1,
        target: chest,
        targetSlot: 4,
    });
    stepSeconds(first, 0.1);
    const saved = first.leave();

    const next = await openWorld(saved);
    stepSeconds(next, 0.1);
    const [restored] = next.world.query(ChestTrait);
    const expected = [
        { item: Material.Wood, count: 7 },
        null,
        null,
        null,
        { item: "ore", count: 3 },
    ];
    expect(restored?.get(StorageTrait)?.stacks.slice(0, 5)).toEqual(expected);
    //  The record keeps the chest's own shape, `{ stacks }`.
    expect(restored?.get(ChestTrait)?.stacks.slice(0, 5)).toEqual(expected);
});

/** A world with `saved` loaded as its record, or, with none, a kiln of 10
 *  wood begun at `start`, linked to a lantern of Ada's, stepped once. */
async function openKilnWorld(
    saved: unknown = null,
): Promise<Awaited<ReturnType<typeof openWorld>> & { kiln?: Entity }> {
    const world = await openWorld(saved);
    if (saved !== null)
        return { ...world, kiln: world.world.query(KilnTrait)[0] };
    const lantern = spawnTestLantern(world.world, {
        position: [150, 0, 150],
        level: 2,
        emptyAtSeconds: start + 86_400,
        planter: "ada",
        isPrefab: true,
    });
    const kiln = spawnPiece(
        world.world,
        lantern,
        { piece: HomePiece.Kiln, cell: [77, 0, 75], quarterTurns: 0 },
        "",
        [
            KilnTrait({
                queue: Array<KilnInput>(10).fill(KilnInput.Wood),
                startedAtSeconds: start,
            }),
            //  A load writes the record's copy with the queue, as the first
            //  case of `test/home/kiln.test.ts` proves.
            KilnRecordTrait({
                stacks: [],
                queue: Array<KilnInput>(10).fill(KilnInput.Wood),
                startedAtSeconds: start,
                laneOffsetsSeconds: [],
                heldAtSeconds: 0,
            }),
        ],
    );
    stepSeconds(world, 0.1);
    return { ...world, kiln };
}

/** The charcoal `kiln`'s storage holds. */
const countCharcoal = (kiln: Entity | undefined) =>
    (kiln?.get(StorageTrait)?.stacks ?? []).reduce(
        (sum, stack) => sum + (stack?.item === "charcoal" ? stack.count : 0),
        0,
    );

it("burns a kiln's queue on across a restart and a closed room as if the room had never stopped", async () => {
    //  No restart: the room runs from the start to 100 s.
    const steady = await openKilnWorld();
    setUnixSeconds(steady.world, start + 100);
    stepSeconds(steady, 0.1);
    expect(countCharcoal(steady.kiln)).toBe(6);

    //  A restart at 40 s, two burnt, and the next room opens at 100 s.
    const first = await openKilnWorld();
    setUnixSeconds(first.world, start + 40);
    stepSeconds(first, 0.1);
    expect(countCharcoal(first.kiln)).toBe(2);
    const saved = first.leave();
    const next = await openKilnWorld(saved);
    setUnixSeconds(next.world, start + 100);
    stepSeconds(next, 0.1);
    expect(countCharcoal(next.kiln)).toBe(6);
    expect(next.kiln?.get(KilnTrait)).toMatchObject({
        startedAtSeconds: start + 90,
    });
    expect(next.kiln?.get(KilnTrait)?.queue).toHaveLength(4);

    //  The room closed a day: every input is burnt when the next opens.
    const closed = await openKilnWorld(saved);
    setUnixSeconds(closed.world, start + 86_400);
    stepSeconds(closed, 0.1);
    expect(countCharcoal(closed.kiln)).toBe(10);
    expect(closed.kiln?.get(KilnTrait)?.queue).toEqual([]);
});

/** A piece's health as the home's retired `homePieceHealth` save kept it. */
const PieceHealthV1Trait = defineTrait(
    "homePieceHealthV1ForTest",
    { current: 0, maximum: 0 },
    { types: { current: "float32", maximum: "float32" } },
);

/** The game as it was with the home's retired `homePieceHealth` save,
 *  which kept each piece's health. */
const healthGame = defineGame({
    name: "home-world-with-health",
    start: "valley",
    plugins: game.plugins,
    worlds: true,
    worldSaves: {
        lanterns: lanternSave,
        ...buildingSaves,
        ...homeSaves,
        homePieceHealth: defineSave({
            scopes: ["world"],
            each: PieceHealthV1Trait,
            version: 1,
        }),
    },
});

it("loads a wall from a record that kept its health under the retired save, standing with no health", async () => {
    const first = await openWorld(null, healthGame);
    const lantern = spawnTestLantern(first.world, {
        position: [150, 0, 150],
        level: 12,
        emptyAtSeconds: start + 86_400,
        planter: "ada",
        isPrefab: true,
    });
    spawnPiece(
        first.world,
        lantern,
        { piece: HomePiece.Wall, cell: [78, 0, 74], quarterTurns: 0 },
        Facing.Blackwood,
        [PieceHealthV1Trait({ current: 40, maximum: 400 })],
    );
    const saved = first.leave() as { each?: unknown };
    const parts = Object.values(readEachSaveRecords(saved.each)).flatMap(
        (record) => (record ? Object.keys(record.parts) : []),
    );
    expect(parts).toContain("game.homePieceHealth");
    const next = await openWorld(saved);
    stepSeconds(next, 0.1);
    const [restored] = next.world.query(LanternTrait);
    const [wall] = listLanternPieces(next.world, restored);
    expect(wall.get(PieceTrait)).toMatchObject({
        piece: HomePiece.Wall,
        variant: Facing.Blackwood,
    });
    expect(wall.has(HealthTrait)).toBe(false);
    stepSeconds(next, 1);
    expect(wall.isAlive()).toBe(true);
});

/** A kiln's record as version 1 kept it, before the large kiln's lanes. */
const KilnRecordV1Trait = defineTrait(
    "homeKilnRecordV1ForTest",
    () => ({
        stacks: [] as (ItemStack | null)[],
        queue: [] as KilnInput[],
        startedAtSeconds: 0,
        heldAtSeconds: 0,
    }),
    { types: { startedAtSeconds: "float64", heldAtSeconds: "float64" } },
);

it("loads a kiln record stored at version 1 with a mixed queue through the world's record, and burns it one input at a time", async () => {
    const saved = (await openKilnWorld()).leave() as { each?: unknown };
    const records = Object.fromEntries(
        Object.entries(readEachSaveRecords(saved.each)).filter(
            (entry): entry is [string, StoredEachRecord] => entry[1] !== null,
        ),
    );
    let kilns = 0;
    for (const record of Object.values(records)) {
        const part = record.parts["game.homeKilns"];
        if (!part) continue;
        delete part.laneOffsetsSeconds;
        part.queue = ["timber", "heartwood", "timber"];
        part.startedAtSeconds = start;
        kilns++;
    }
    expect(kilns).toBe(1);
    const stored = {
        ...saved,
        each: writeEachSaveRecords(worldGame, {
            saves: {
                "game.homeKilns": { version: 1, trait: KilnRecordV1Trait },
            },
            records,
        }),
    };
    /** The stored world opened `seconds` after the queue began. */
    const openAt = async (seconds: number) => {
        const room = await openKilnWorld(stored);
        setUnixSeconds(room.world, start + seconds);
        stepSeconds(room, 0.1);
        return room;
    };
    //  The wood's 15 s burnt, the heartwood's 60 s under way: three
    //  lanes at once would have burnt all three.
    const midway = await openAt(70);
    expect(midway.kiln?.get(KilnRecordTrait)?.laneOffsetsSeconds).toEqual([]);
    expect(countCharcoal(midway.kiln)).toBe(1);
    expect(midway.kiln?.get(KilnTrait)?.queue).toEqual([
        KilnInput.Heartwood,
        KilnInput.Wood,
    ]);
    const done = await openAt(100);
    expect(countCharcoal(done.kiln)).toBe(2);
    expect(
        done.kiln
            ?.get(StorageTrait)
            ?.stacks.filter((stack) => stack?.item === "heart-charcoal"),
    ).toEqual([{ item: "heart-charcoal", count: 1 }]);
    expect(done.kiln?.get(KilnTrait)?.queue).toEqual([]);
});

it("loads a version-2 kiln's returned raw input in new units once", async () => {
    const saved = (await openKilnWorld()).leave() as { each?: unknown };
    const records = Object.fromEntries(
        Object.entries(readEachSaveRecords(saved.each)).filter(
            (entry): entry is [string, StoredEachRecord] => entry[1] !== null,
        ),
    );
    let kilns = 0;
    for (const record of Object.values(records)) {
        const part = record.parts["game.homeKilns"];
        if (!part) continue;
        part.stacks = [{ item: Material.Ore, count: 10 }];
        part.queue = [];
        kilns++;
    }
    expect(kilns).toBe(1);
    const stored = {
        ...saved,
        each: writeEachSaveRecords(worldGame, {
            saves: {
                "game.homeKilns": { version: 2, trait: KilnRecordTrait },
            },
            records,
        }),
    };
    const next = await openKilnWorld(stored);
    stepSeconds(next, 0.1);
    const stacks = [{ item: Material.Ore, count: 80 }];
    expect(next.kiln && readKilnStacks(next.kiln).slice(0, 1)).toEqual(stacks);
    expect(next.kiln?.get(KilnRecordTrait)?.stacks.slice(0, 1)).toEqual(stacks);
    const again = await openKilnWorld(next.leave());
    stepSeconds(again, 0.1);
    expect(again.kiln && readKilnStacks(again.kiln).slice(0, 1)).toEqual(
        stacks,
    );
});

it("gives a kiln a sweep held at a restart the time it was held", async () => {
    //  Two burnt by 40 s, when a night's sweep takes the kiln; the room
    //  stops at 70 s with the kiln still gone, and the next opens at 100 s
    //  with no sweep standing.
    const first = await openKilnWorld();
    setUnixSeconds(first.world, start + 40);
    stepSeconds(first, 0.1);
    expect(countCharcoal(first.kiln)).toBe(2);
    const authority = requireAuthority(first.world);
    if (!first.kiln) throw new Error("No kiln.");
    addTrait(authority, first.kiln, HomeGoneTrait);
    holdKiln(authority, first.kiln, start + 40);
    setUnixSeconds(first.world, start + 70);
    stepSeconds(first, 0.1);
    expect(countCharcoal(first.kiln)).toBe(2);
    const next = await openKilnWorld(first.leave());
    setUnixSeconds(next.world, start + 100);
    stepSeconds(next, 0.1);
    //  Held 60 s, so its third wood is 10 s in, not burnt.
    expect(countCharcoal(next.kiln)).toBe(2);
    expect(next.kiln?.get(KilnTrait)?.startedAtSeconds).toBeCloseTo(start + 90);
    expect(next.kiln?.get(KilnRecordTrait)?.heldAtSeconds).toBe(0);
});

it("keeps a crafting table's record through a build that knows no such save, as a rolled-back room loads it", async () => {
    //  A world saved by a build that lists no homeTables save, as one
    //  rolled back to before tables kept their work: the plugins stay
    //  this build's, so what differs is the save's own path.
    const { homeTables: _dropped, ...olderSaves } = homeSaves;
    const olderGame = defineGame({
        name: "home-world",
        start: "valley",
        plugins: game.plugins,
        worlds: true,
        worldSaves: { lanterns: lanternSave, ...buildingSaves, ...olderSaves },
    });
    const first = await openWorld();
    const lantern = spawnTestLantern(first.world, {
        position: [150, 0, 150],
        level: 2,
        emptyAtSeconds: start + 86_400,
        planter: "ada",
        isPrefab: true,
    });
    const ready = { item: BenchItem.Bandage, count: 2 };
    spawnPiece(
        first.world,
        lantern,
        { piece: HomePiece.CraftingTable, cell: [77, 0, 75], quarterTurns: 0 },
        "",
        [
            TableRecordTrait({
                stacks: [ready],
                orders: [],
                nextId: 1,
                heldAtSeconds: 0,
            }),
        ],
    );
    const readStacks = (room: Awaited<ReturnType<typeof openWorld>>) =>
        room.world
            .query(TableRecordTrait)
            .map((table) => table.get(TableRecordTrait)?.stacks);
    //  The older build stands the table with nothing on it.
    const older = await openWorld(first.leave(), olderGame);
    stepSeconds(older, 0.1);
    expect(readStacks(older)).toEqual([[null, null, null, null, null]]);
    //  Its save keeps the part it did not read, so this build lays it again.
    const back = await openWorld(older.leave());
    stepSeconds(back, 0.1);
    expect(readStacks(back)).toEqual([[ready, null, null, null, null]]);
});
