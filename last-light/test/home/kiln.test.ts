// @vitest-environment node
import { describe, expect, it as plainIt } from "vitest";
import {
    addTrait,
    CommandStatus,
    defineRoom,
    DownedTrait,
    editList,
    readPlayerId,
    readTickIndex,
    readWorldTick,
    requireAuthority,
    sendCommand,
    setTrait,
    writeCommand,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import {
    building,
    BuildRefusal,
    demolishPiece,
} from "@spawnite/engine/building";
import {
    addInventory,
    addItem,
    closeStorage,
    countItem,
    inventory,
    InventoryTrait,
    LootTrait,
    openStorage,
    removeItem,
    StorageSessionTrait,
    StorageTrait,
    transferStack,
    type ItemStack,
} from "@spawnite/engine/inventory";
import {
    addPlayer,
    it,
    readHeldEvents,
    removePlayer,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { Material } from "../../src/gathering/resources";
import { setGroupRecord } from "../../src/group/group";
import { KilnIronTrait } from "../../src/home/traits";
import { readTestGroup } from "../group/fixtures";
import {
    emptyKilnQueue,
    KilnInput,
    kilnInputSlots,
    kilnQueueLength,
    kilnRecipes,
    KilnReturn,
    KilnReturnedEvent,
    KilnTrait,
    readKilnBurnt,
    readKilnFire,
    readKilnSecondsLeft,
    readKilnOutputRoom,
    readKilnStacks,
    restoreKiln,
    setKilnStacks,
    settleKiln,
    type KilnRecord,
} from "../../src/home/kiln";
import {
    DormantHomeTrait,
    HomeGoneTrait,
    KilnRecordTrait,
} from "../../src/home/traits";
import { foldPieces } from "../../src/home/dormant";
import { packHome, PackTrigger } from "../../src/lantern/pack";
import {
    findPackedLantern,
    PackedLanternTrait,
} from "../../src/lantern/packed";
import { HomePiece } from "../../src/home/pieces";
import { HomeRefusal, homeRefusalLines } from "../../src/home/rules";
import {
    at,
    groundY,
    makeSite,
    mustPlace,
    placeAs,
    setLevel,
    site,
    start,
    type Site,
} from "./site";

//  The kilns: wood to charcoal in 15 s from level 2, ore and wood to
//  iron in 60 s from level 4, and heartwood to heart-charcoal
//  in 60 s from level 7, on a queue of 30 read from the clock, so stepping
//  the room often, rarely or never between gives the same output. A small
//  kiln burns one input at a time and a home stands several; the large
//  kiln, from level 7, burns three at once and a home stands one.

const wood = (count: number) => Array<KilnInput>(count).fill(KilnInput.Wood);

plainIt(
    "burns a wood queue at 15 s each and a heartwood one at 60 s each, from the queue's stamp",
    () => {
        const record = { queue: wood(4), startedAtSeconds: 1_000 };
        expect(readKilnBurnt(record, 1_014)).toMatchObject({
            burnt: 0,
            startedAtSeconds: 1_000,
        });
        expect(readKilnBurnt(record, 1_044)).toMatchObject({
            burnt: 2,
            startedAtSeconds: 1_030,
        });
        expect(readKilnBurnt(record, 9_999)).toMatchObject({
            burnt: 4,
            startedAtSeconds: 1_060,
        });
        expect(readKilnSecondsLeft(record, 1_044)).toBe(16);

        const heart = {
            queue: [KilnInput.Heartwood, KilnInput.Heartwood, KilnInput.Wood],
            startedAtSeconds: 0,
        };
        expect(readKilnBurnt(heart, 59).burnt).toBe(0);
        expect(readKilnBurnt(heart, 120)).toMatchObject({
            burnt: 2,
            startedAtSeconds: 120,
        });
        expect(readKilnSecondsLeft(heart, 0)).toBe(135);
    },
);

plainIt(
    "reads the fire for the kiln's panel: what burns now with its share done, and the time until all is burnt",
    () => {
        const record = {
            queue: [...wood(3), KilnInput.Ore, KilnInput.Ore, KilnInput.Wood],
            startedAtSeconds: 1_000,
        };
        expect(readKilnFire(record, 1_020)).toEqual({
            burning: [{ input: KilnInput.Wood, done: 1 / 3, secondsLeft: 10 }],
            secondsLeft: 160,
        });
        //  Burnt inputs the room has not settled yet are in neither.
        expect(readKilnFire(record, 1_200)).toEqual({
            burning: [],
            secondsLeft: 0,
        });
        expect(readKilnFire({ queue: [], startedAtSeconds: 0 }, 50)).toEqual({
            burning: [],
            secondsLeft: 0,
        });
    },
);

plainIt(
    "reads a large kiln's three lanes as three fires, the soonest done first",
    () => {
        const record = {
            queue: [KilnInput.Heartwood, KilnInput.Wood, ...wood(3)],
            startedAtSeconds: 0,
            laneOffsetsSeconds: [5, 5],
            lanes: 3,
        };
        const fire = readKilnFire(record, 10);
        expect(fire.burning).toEqual([
            { input: KilnInput.Wood, done: 1 / 3, secondsLeft: 10 },
            { input: KilnInput.Wood, done: 1 / 3, secondsLeft: 10 },
            { input: KilnInput.Heartwood, done: 1 / 6, secondsLeft: 50 },
        ]);
    },
);

plainIt(
    "burns three inputs at once in a kiln of three lanes, each taking the first lane to come free",
    () => {
        //  Two heartwood and four wood from 0 s: the heartwood burn to
        //  60 s in two lanes while the third burns the wood one by one.
        const record = {
            queue: [KilnInput.Heartwood, KilnInput.Heartwood, ...wood(4)],
            startedAtSeconds: 0,
            laneOffsetsSeconds: [0, 0],
            lanes: 3,
        };
        expect(readKilnBurnt(record, 14).burnt).toBe(0);
        expect(readKilnBurnt(record, 15)).toMatchObject({
            burnt: 1,
            left: [KilnInput.Heartwood, KilnInput.Heartwood, ...wood(3)],
            startedAtSeconds: 0,
            laneOffsetsSeconds: [0, 15],
        });
        expect(readKilnBurnt(record, 60)).toMatchObject({
            burnt: 6,
            left: [],
        });
        expect(readKilnSecondsLeft(record, 0)).toBe(60);
        //  A kiln of one lane burns them end to end.
        expect(
            readKilnSecondsLeft(
                { ...record, laneOffsetsSeconds: [], lanes: 1 },
                0,
            ),
        ).toBe(180);
    },
);

plainIt(
    "counts the room its four slots leave for an output once the queue's outputs are laid",
    () => {
        const full = { item: Material.Charcoal, count: 100 };
        //  Three full slots and an empty one: 100 more charcoal, 70 once a
        //  queue of 30 wood is laid.
        const stacks: (ItemStack | null)[] = [full, full, full, null];
        expect(readKilnOutputRoom(stacks, [], Material.Charcoal)).toBe(100);
        expect(readKilnOutputRoom(stacks, wood(30), Material.Charcoal)).toBe(
            70,
        );
        //  The heart-charcoal needs a slot of its own, which the 30 charcoal
        //  queued take.
        expect(
            readKilnOutputRoom(stacks, wood(30), Material.HeartCharcoal),
        ).toBe(0);
    },
);

/** Places a kiln, the small one unless `piece` says, 2 m from Ada and
 *  opens it to her, with `heartwood`, `ore` and `charcoal` beside her
 *  wood. */
async function openKiln(
    made: Site,
    {
        heartwood = 0,
        ore = 0,
        charcoal = 0,
        piece = HomePiece.Kiln,
        cell = at(75, 0, 72),
    } = {},
) {
    const kiln = await mustPlace(made, piece, cell);
    made.step();
    const writer = requireAuthority(made.world);
    for (const [item, count] of [
        [Material.Heartwood, heartwood],
        [Material.Ore, ore],
        [Material.Charcoal, charcoal],
    ] as const)
        if (count > 0) addItem(writer, made.character, { item, count });
    openStorage(writer, made.character, kiln);
    return kiln;
}

/** Who moves a stack: a character and its player. */
interface Mover {
    character: Entity;
    player: Entity;
}

/** What one move in the window asks: a stack of `item`, whole unless
 *  `count` says, and the kiln's slot it is dropped on, left out for a
 *  Shift-click. */
interface MoveOptions {
    item: string;
    count?: number;
    onto?: number;
    atSeconds?: number;
}

/** Sends `mover`'s transfer as the inventory window does, in the step
 *  `atSeconds` past the site's start, and answers why the room gave some
 *  of it back, or null. */
function transfer(
    made: Site,
    kiln: Entity,
    payload: { holder: Entity; slot: number; target: Entity; count: number },
    { onto = -1, atSeconds }: Pick<MoveOptions, "onto" | "atSeconds">,
    mover: Mover = made,
) {
    //  Past the last move's events, so what is read is this one's.
    made.step(2);
    if (atSeconds !== undefined) setUnixSeconds(made.world, start + atSeconds);
    writeCommand(requireAuthority(made.world), mover.player, {
        command: inventory.commands.transfer,
        payload: { ...payload, targetSlot: onto },
        entity: mover.character,
    });
    made.step();
    return (
        readHeldEvents(made.world, KilnReturnedEvent, { entity: kiln })[0]
            ?.reason ?? null
    );
}

/** Puts a stack of the bag's into `kiln`. */
function put(
    made: Site,
    kiln: Entity,
    { item, count = 0, ...where }: MoveOptions,
    mover: Mover = made,
) {
    const bag = mover.character.get(InventoryTrait)?.stacks ?? [];
    const slot = bag.findIndex((stack) => stack?.item === item);
    expect(slot, `a stack of ${item} in the bag`).toBeGreaterThanOrEqual(0);
    return transfer(
        made,
        kiln,
        { holder: mover.character, slot, target: kiln, count },
        where,
        mover,
    );
}

/** Takes a stack out of `kiln`'s INPUT to the bag. */
function takeInput(
    made: Site,
    kiln: Entity,
    { item, count = 0, ...where }: MoveOptions,
    mover: Mover = made,
) {
    const slot = readInput(kiln).findIndex((stack) => stack?.item === item);
    expect(slot, `a stack of ${item} in INPUT`).toBeGreaterThanOrEqual(0);
    return transfer(
        made,
        kiln,
        { holder: kiln, slot, target: mover.character, count },
        where,
        mover,
    );
}

/** Puts what `batches` of `input` burn into `kiln`. */
function load(
    made: Site,
    kiln: Entity,
    input: KilnInput,
    batches: number,
    atSeconds = 0,
) {
    const need = kilnRecipes[input].cost[input] ?? 0;
    return put(made, kiln, { item: input, count: batches * need, atSeconds });
}

/** `kiln`'s INPUT slots. */
function readInput(kiln: Entity) {
    return (kiln.get(StorageTrait)?.stacks ?? []).slice(0, kilnInputSlots);
}

/** The stacks `kiln`'s INPUT holds, its empty slots left out. */
function listInput(kiln: Entity) {
    return readInput(kiln).filter((stack) => stack !== null);
}

/** Stands the site's clock `seconds` past its start and steps once. */
function stepAt(made: Site, seconds: number) {
    setUnixSeconds(made.world, start + seconds);
    made.step();
}

/** How many of `item` `kiln`'s OUTPUT holds. */
function countHeld(kiln: Entity, item: string) {
    return readKilnStacks(kiln).reduce(
        (sum, stack) => sum + (stack?.item === item ? stack.count : 0),
        0,
    );
}

it("turns each batch of four wood put in into a charcoal 15 s after the one before it", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const kiln = await openKiln(made);
    const before = countItem(made.character, Material.Wood);
    expect(load(made, kiln, KilnInput.Wood, 5)).toBeNull();
    expect(countItem(made.character, Material.Wood)).toBe(before - 20);
    //  The load writes the world record's copy of the queue in its step.
    expect(kiln.get(KilnTrait)).toMatchObject({
        queue: wood(5),
        startedAtSeconds: start,
    });
    expect(kiln.get(KilnRecordTrait)).toMatchObject({
        queue: wood(5),
        startedAtSeconds: start,
    });
    stepAt(made, 74);
    expect(countHeld(kiln, Material.Charcoal)).toBe(4);
    stepAt(made, 75);
    expect(countHeld(kiln, Material.Charcoal)).toBe(5);
    expect(kiln.get(KilnTrait)?.queue).toEqual([]);
});

it("turns eight heartwood into heart-charcoal at 60 s each from level 7, and refuses it below", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 6 });
    const kiln = await openKiln(made, { heartwood: 24 });
    expect(load(made, kiln, KilnInput.Heartwood, 3)).toBe(
        KilnReturn.LevelTooLow,
    );
    setLevel(made, 7);
    expect(load(made, kiln, KilnInput.Heartwood, 3)).toBeNull();
    stepAt(made, 179);
    expect(countHeld(kiln, Material.HeartCharcoal)).toBe(2);
    stepAt(made, 180);
    expect(countHeld(kiln, Material.HeartCharcoal)).toBe(3);
});

it("takes 30 inputs at most and refuses the 31st", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const kiln = await openKiln(made);
    load(made, kiln, KilnInput.Wood, 20);
    //  A second 20 takes the 10 that fit, and the rest comes back.
    const before = countItem(made.character, Material.Wood);
    expect(load(made, kiln, KilnInput.Wood, 20)).toBe(KilnReturn.Full);
    expect(countItem(made.character, Material.Wood)).toBe(before - 40);
    expect(kiln.get(KilnTrait)?.queue).toHaveLength(kilnQueueLength);
    expect(load(made, kiln, KilnInput.Wood, 1)).toBe(KilnReturn.Full);
    //  Once the first is burnt, one more fits.
    expect(load(made, kiln, KilnInput.Wood, 1, 15)).toBeNull();
    expect(kiln.get(KilnTrait)?.queue).toHaveLength(kilnQueueLength);
});

it("restores a record of more than 30 inputs as 30 queued and the rest among its stacks", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const kiln = await openKiln(made);
    const writer = requireAuthority(made.world);
    setTrait(writer, kiln, KilnRecordTrait, {
        stacks: [{ item: Material.Charcoal, count: 2 }],
        queue: wood(kilnQueueLength + 1),
        startedAtSeconds: start,
        laneOffsetsSeconds: [],
        heldAtSeconds: 0,
    });
    restoreKiln(writer, kiln);
    expect(kiln.get(KilnTrait)?.queue).toEqual(wood(kilnQueueLength));
    expect(kiln.get(KilnRecordTrait)?.queue).toEqual(wood(kilnQueueLength));
    expect(countHeld(kiln, Material.Charcoal)).toBe(2);
    expect(countHeld(kiln, Material.Wood)).toBe(4);
});

it("refuses a load its slots have no room to make, and the bag keeps it", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const kiln = await openKiln(made);
    const full = { item: Material.Charcoal, count: 100 };
    setKilnStacks(requireAuthority(made.world), kiln, [full, full, full, full]);
    const before = countItem(made.character, Material.Wood);
    expect(load(made, kiln, KilnInput.Wood, 1)).toBe(KilnReturn.Full);
    expect(countItem(made.character, Material.Wood)).toBe(before);
});

it("refuses a load into a kiln its home's sweep holds, and the bag keeps it", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const kiln = await openKiln(made);
    //  As the sweep marks a home its group left, the window still open.
    addTrait(requireAuthority(made.world), kiln, HomeGoneTrait);
    const before = countItem(made.character, Material.Wood);
    load(made, kiln, KilnInput.Wood, 3);
    expect(countItem(made.character, Material.Wood)).toBe(before);
    expect(kiln.get(KilnRecordTrait)?.queue).toEqual([]);
});

it("refuses a load from a knocked-out member, and the bag keeps it", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const kiln = await openKiln(made);
    addTrait(requireAuthority(made.world), made.character, DownedTrait);
    const before = countItem(made.character, Material.Wood);
    load(made, kiln, KilnInput.Wood, 3);
    expect(countItem(made.character, Material.Wood)).toBe(before);
});

it("gives the same output stepped every second, stepped once, or with nobody in the world", async ({
    createTestWorld,
}) => {
    const outputs: number[] = [];
    for (const mode of ["every second", "once", "nobody"] as const) {
        const made = makeSite(createTestWorld, { level: 2 });
        const kiln = await openKiln(made);
        load(made, kiln, KilnInput.Wood, 10);
        if (mode === "nobody") removePlayer(made.world, made.player);
        if (mode === "every second")
            for (let second = 1; second <= 100; second++) stepAt(made, second);
        else stepAt(made, 100);
        outputs.push(countHeld(kiln, Material.Charcoal));
        made.world.destroy();
    }
    //  Six burnt by 90 s, the seventh at 105 s.
    expect(outputs).toEqual([6, 6, 6]);
});

it("settles a queue to now for packing, and gives back what was still unburnt", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const kiln = await openKiln(made);
    load(made, kiln, KilnInput.Wood, 4);
    const writer = requireAuthority(made.world);
    settleKiln(writer, kiln, start + 31);
    expect(countHeld(kiln, Material.Charcoal)).toBe(2);
    expect(kiln.get(KilnTrait)).toMatchObject({
        queue: wood(2),
        startedAtSeconds: start + 30,
    });
    emptyKilnQueue(writer, kiln, start + 46);
    expect(countHeld(kiln, Material.Charcoal)).toBe(3);
    expect(countHeld(kiln, Material.Wood)).toBe(4);
    expect(kiln.get(KilnTrait)).toMatchObject({
        queue: [],
        startedAtSeconds: 0,
    });
});

it("refuses a player take-down while loaded, and drops charcoal and unburnt wood on room demolish", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const kiln = await openKiln(made);
    load(made, kiln, KilnInput.Wood, 3);
    stepAt(made, 20);
    const removed = sendCommand(made.world, building.commands.remove, {
        piece: kiln,
        store: false,
    });
    made.step();
    expect(await removed).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.Invalid,
        detail: "Empty it first",
    });
    expect(kiln.isAlive()).toBe(true);

    //  Room-path demolition settles the kiln and drops its charcoal and unburnt wood as loot.
    runAuthoritativeSystemForTest(made, (step) => demolishPiece(step, kiln));
    made.step();
    const dropped = new Map<string, number>();
    for (const loot of made.world.query(LootTrait)) {
        const stack = loot.get(LootTrait);
        if (stack)
            dropped.set(
                stack.item,
                (dropped.get(stack.item) ?? 0) + stack.count,
            );
    }
    expect(dropped.get(Material.Charcoal)).toBe(1);
    expect(dropped.get(Material.Wood)).toBe(8);
});

it("lets its home's group alone load it", async ({ createTestWorld }) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const kiln = await openKiln(made);

    const writer = requireAuthority(made.world);
    const stranger = spawnBareCharacter(made.world, {
        position: { x: site.x + 4, y: groundY, z: site.z - 4 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const bo = addPlayer(made.world, { name: "Bo", controlled: stranger });
    addInventory(writer, stranger, 16);
    addItem(writer, stranger, { item: Material.Wood, count: 20 });
    //  Bo keeps no lantern here: the kiln opens nothing to him, and his
    //  load takes none of his wood.
    writeCommand(writer, bo, {
        command: inventory.commands.open,
        payload: { storage: kiln },
        entity: stranger,
    });
    made.step();
    put(
        made,
        kiln,
        { item: Material.Wood },
        { character: stranger, player: bo },
    );
    expect(stranger.get(StorageSessionTrait)?.storage ?? null).toBeNull();
    expect(countItem(stranger, Material.Wood)).toBe(20);
    expect(kiln.get(KilnTrait)?.queue).toEqual([]);
});

it("burns in two small kilns side by side, each its own queue", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const first = await openKiln(made);
    load(made, first, KilnInput.Wood, 2);
    const second = await openKiln(made, { cell: at(76, 0, 72) });
    load(made, second, KilnInput.Wood, 2);
    stepAt(made, 30);
    expect(countHeld(first, Material.Charcoal)).toBe(2);
    expect(countHeld(second, Material.Charcoal)).toBe(2);
});

it("refuses a small kiln below level 2 and the large one below 7, and a home's second large kiln", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    expect(
        (await placeAs(made, HomePiece.Kiln, at(75, 0, 72))).answer,
    ).toMatchObject({
        status: CommandStatus.Refused,
        detail: "Your lantern needs level 2",
    });
    setLevel(made, 6);
    expect(
        (await placeAs(made, HomePiece.LargeKiln, at(77, 0, 74))).answer,
    ).toMatchObject({
        status: CommandStatus.Refused,
        detail: "Your lantern needs level 7",
    });
    setLevel(made, 7);
    await mustPlace(made, HomePiece.LargeKiln, at(77, 0, 74));
    expect(
        (await placeAs(made, HomePiece.LargeKiln, at(76, 0, 70))).answer,
    ).toMatchObject({
        status: CommandStatus.Refused,
        detail: homeRefusalLines[HomeRefusal.LargeKilnBuilt],
    });
    //  Small kilns stand beside it.
    await mustPlace(made, HomePiece.Kiln, at(72, 0, 72));
});

it("burns three inputs at once in the large kiln", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 7 });
    const kiln = await openKiln(made, {
        piece: HomePiece.LargeKiln,
        cell: at(72, 0, 70),
    });
    load(made, kiln, KilnInput.Wood, 4);
    stepAt(made, 14);
    expect(countHeld(kiln, Material.Charcoal)).toBe(0);
    stepAt(made, 15);
    expect(countHeld(kiln, Material.Charcoal)).toBe(3);
    stepAt(made, 30);
    expect(countHeld(kiln, Material.Charcoal)).toBe(4);
});

it("makes an iron of 16 ore and 4 wood in 60 s from level 4, with nobody in the world, and refuses it below", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 3 });
    const kiln = await openKiln(made, { ore: 40 });
    expect(load(made, kiln, KilnInput.Ore, 2)).toBe(KilnReturn.LevelTooLow);
    setLevel(made, 4);
    //  The bag's 40 ore make two, and 8 come back; each takes 4 wood.
    const wood = countItem(made.character, Material.Wood);
    expect(put(made, kiln, { item: Material.Ore, atSeconds: 0 })).toBeNull();
    expect(countItem(made.character, Material.Ore)).toBe(8);
    expect(countItem(made.character, Material.Wood)).toBe(wood - 8);
    removePlayer(made.world, made.player);
    stepAt(made, 59);
    expect(countHeld(kiln, Material.Iron)).toBe(0);
    stepAt(made, 120);
    expect(countHeld(kiln, Material.Iron)).toBe(2);
    expect(countHeld(kiln, Material.Charcoal)).toBe(0);
    editList(
        requireAuthority(made.world),
        kiln,
        StorageTrait.fields.stacks,
    ).copyFrom((kiln.get(StorageTrait)?.stacks ?? []).map(() => null));
    stepAt(made, 121);
    expect(countHeld(kiln, Material.Iron)).toBe(0);
});

it("tells its group's players alone the iron it burns or holds, far from it and once its builder left the group", async ({
    createTestWorld,
}) => {
    const made = makeSite(
        (options) =>
            createTestWorld({
                ...options,
                room: defineRoom({ tickRate: 20 }),
                worlds: true,
            }),
        { level: 4 },
    );
    const writer = requireAuthority(made.world);
    const join = (name: string) =>
        addPlayer(made.world, {
            name,
            controlled: spawnBareCharacter(made.world, {
                position: { x: site.x + 400, y: groundY, z: site.z },
                facing: 0,
                health: { current: 100, maximum: 100 },
            }),
        });
    const bo = join("Bo");
    const stranger = join("Cy");
    const group = readTestGroup(made.lantern);
    setGroupRecord(writer, group, {
        members: [readPlayerId(made.player), readPlayerId(bo)],
    });
    const readIron = (player: Entity) => player.get(KilnIronTrait)?.count ?? 0;
    const kiln = await openKiln(made, { ore: 48 });
    load(made, kiln, KilnInput.Ore, 2);
    //  In the step the ore left the bag.
    expect(readIron(made.player)).toBe(2);
    expect(readIron(bo)).toBe(2);
    expect(readIron(stranger)).toBe(0);
    //  Change membership before an output changes storage and refreshes the readout.
    const tick = readTickIndex(readWorldTick(made.world));
    const untilBoundary = (5 - (tick % 5)) % 5;
    if (untilBoundary > 0) made.step(untilBoundary);
    setGroupRecord(writer, group, {
        members: [readPlayerId(bo)],
        leader: readPlayerId(bo),
    });
    made.step(4);
    expect(readIron(made.player)).toBe(2);
    made.step();
    expect(readIron(made.player)).toBe(0);
    expect(readIron(bo)).toBe(2);
    //  One burnt, one burning. The kiln is still the group's.
    stepAt(made, 60);
    expect(countHeld(kiln, Material.Iron)).toBe(1);
    expect(readIron(bo)).toBe(2);
    //  Taken out: gone in the same step.
    stepAt(made, 121);
    editList(writer, kiln, StorageTrait.fields.stacks).copyFrom(
        (kiln.get(StorageTrait)?.stacks ?? []).map(() => null),
    );
    made.step();
    expect(readIron(bo)).toBe(0);
});

it("counts a load and a take of one step together, and past what 16 bits hold", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 4 });
    const readIron = () => made.player.get(KilnIronTrait)?.count ?? 0;
    const kiln = await openKiln(made, { ore: 48 });
    const setIron = (count: number) =>
        editList(
            requireAuthority(made.world),
            kiln,
            StorageTrait.fields.stacks,
        ).set(
            kilnInputSlots,
            count > 0 ? { item: Material.Iron, count } : null,
        );
    setIron(70_000);
    made.step();
    expect(readIron()).toBe(70_000);
    setIron(3);
    load(made, kiln, KilnInput.Ore, 2);
    expect(readIron()).toBe(5);
    setIron(0);
    load(made, kiln, KilnInput.Ore, 1);
    expect(readIron()).toBe(3);
});

it("gives back an unburnt iron's 16 ore and its 4 wood when emptied", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 4 });
    const kiln = await openKiln(made, { ore: 32 });
    load(made, kiln, KilnInput.Ore, 2);
    emptyKilnQueue(requireAuthority(made.world), kiln, start + 61);
    expect(countHeld(kiln, Material.Iron)).toBe(1);
    expect(countHeld(kiln, Material.Ore)).toBe(16);
    expect(countHeld(kiln, Material.Wood)).toBe(4);
});

it("burns on the wood a level-1 home's kiln held, and takes no more below level 2", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const kiln = await openKiln(made);
    load(made, kiln, KilnInput.Wood, 2);
    setLevel(made, 1);
    expect(load(made, kiln, KilnInput.Wood, 1)).toBe(KilnReturn.LevelTooLow);
    stepAt(made, 30);
    expect(countHeld(kiln, Material.Charcoal)).toBe(2);
});

it("keeps a dropped stack in INPUT until it is burnt, in whole batches, and gives the rest back", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, {
        level: 2,
        materials: { [Material.Wood]: 200 },
    });
    const kiln = await openKiln(made);
    const before = countItem(made.character, Material.Wood);
    //  27 wood is six batches and 3 over.
    expect(
        put(made, kiln, { item: Material.Wood, count: 27, atSeconds: 0 }),
    ).toBeNull();
    expect(countItem(made.character, Material.Wood)).toBe(before - 24);
    expect(kiln.get(KilnTrait)?.queue).toEqual(wood(6));
    expect(listInput(kiln)).toEqual([{ item: Material.Wood, count: 24 }]);
    //  The batch burning counts with the rest until it is charcoal.
    stepAt(made, 14);
    expect(listInput(kiln)).toEqual([{ item: Material.Wood, count: 24 }]);
    stepAt(made, 15);
    expect(listInput(kiln)).toEqual([{ item: Material.Wood, count: 20 }]);
    expect(countHeld(kiln, Material.Charcoal)).toBe(1);
});

it("takes a stack dropped on any of its slots, a charcoal's in OUTPUT among them", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const kiln = await openKiln(made);
    put(made, kiln, {
        item: Material.Wood,
        count: 8,
        onto: 2,
        atSeconds: 0,
    });
    //  It stays in the cell it was dropped on.
    expect(readInput(kiln)[2]).toEqual({ item: Material.Wood, count: 8 });
    put(made, kiln, {
        item: Material.Wood,
        count: 4,
        onto: kilnInputSlots + 1,
    });
    expect(readInput(kiln)[2]).toEqual({ item: Material.Wood, count: 12 });
    expect(readKilnStacks(kiln).every((stack) => stack === null)).toBe(true);
    //  The whole stack onto the charcoal it made swaps the two.
    stepAt(made, 15);
    put(made, kiln, { item: Material.Wood, onto: kilnInputSlots });
    expect(countItem(made.character, Material.Charcoal)).toBe(1);
    expect(kiln.get(KilnTrait)?.queue).toEqual(wood(kilnQueueLength));
    expect(countHeld(kiln, Material.Wood)).toBe(0);
});

it("takes the wood ore needs from the bag, and gives the ore back with a reason where there is none", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, {
        level: 4,
        //  40 build the kiln, and 8 are left for two irons.
        materials: { [Material.Wood]: 48 },
    });
    const kiln = await openKiln(made, { ore: 48 });
    expect(put(made, kiln, { item: Material.Ore })).toBe(KilnReturn.NoWood);
    expect(kiln.get(KilnTrait)?.queue).toEqual([KilnInput.Ore, KilnInput.Ore]);
    expect(countItem(made.character, Material.Wood)).toBe(0);
    expect(countItem(made.character, Material.Ore)).toBe(16);
    expect(listInput(kiln)).toEqual([{ item: Material.Ore, count: 32 }]);
    expect(put(made, kiln, { item: Material.Ore })).toBe(KilnReturn.NoWood);
    expect(countItem(made.character, Material.Ore)).toBe(16);
});

it("gives back less than one batch, and says so", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const kiln = await openKiln(made);
    const before = countItem(made.character, Material.Wood);
    expect(put(made, kiln, { item: Material.Wood, count: 3 })).toBe(
        KilnReturn.TooFew,
    );
    expect(countItem(made.character, Material.Wood)).toBe(before);
    expect(listInput(kiln)).toEqual([]);
    expect(kiln.get(KilnTrait)?.queue).toEqual([]);
});

it("takes no charcoal and no tool in, and the bag keeps them", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 4 });
    const kiln = await openKiln(made, { charcoal: 5 });
    put(made, kiln, { item: Material.Charcoal });
    put(made, kiln, { item: Material.Iron });
    expect(countItem(made.character, Material.Charcoal)).toBe(5);
    expect(countItem(made.character, Material.Iron)).toBe(99);
    expect(
        (kiln.get(StorageTrait)?.stacks ?? []).every((stack) => stack === null),
    ).toBe(true);
});

it("gives a kind back when it is taken out of INPUT, the batch burning losing its time and not its wood", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const kiln = await openKiln(made);
    const before = countItem(made.character, Material.Wood);
    load(made, kiln, KilnInput.Wood, 5);
    stepAt(made, 20);
    takeInput(made, kiln, { item: Material.Wood, atSeconds: 25 });
    expect(countItem(made.character, Material.Wood)).toBe(before - 4);
    expect(kiln.get(KilnTrait)).toMatchObject({
        queue: [],
        startedAtSeconds: 0,
    });
    expect(kiln.get(KilnRecordTrait)?.queue).toEqual([]);
    expect(listInput(kiln)).toEqual([]);
    expect(countHeld(kiln, Material.Charcoal)).toBe(1);
    stepAt(made, 200);
    expect(countHeld(kiln, Material.Charcoal)).toBe(1);
});

it("takes part of a kind out by whole batches, the ones waiting first", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const kiln = await openKiln(made);
    const before = countItem(made.character, Material.Wood);
    load(made, kiln, KilnInput.Wood, 5);
    //  6 of 20 is a batch and a half: two batches come out.
    takeInput(made, kiln, { item: Material.Wood, count: 6, atSeconds: 10 });
    expect(countItem(made.character, Material.Wood)).toBe(before - 12);
    expect(kiln.get(KilnTrait)).toMatchObject({
        queue: wood(3),
        startedAtSeconds: start,
    });
    stepAt(made, 15);
    expect(countHeld(kiln, Material.Charcoal)).toBe(1);
});

it("gives an iron's wood back with its ore, and starts what waited behind it", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 4 });
    const kiln = await openKiln(made, { ore: 32 });
    const before = countItem(made.character, Material.Wood);
    load(made, kiln, KilnInput.Ore, 2);
    load(made, kiln, KilnInput.Wood, 1, 10);
    expect(countItem(made.character, Material.Wood)).toBe(before - 12);
    takeInput(made, kiln, { item: Material.Ore, atSeconds: 30 });
    expect(countItem(made.character, Material.Ore)).toBe(32);
    expect(countItem(made.character, Material.Wood)).toBe(before - 4);
    expect(kiln.get(KilnTrait)).toMatchObject({
        queue: wood(1),
        startedAtSeconds: start + 30,
    });
    expect(listInput(kiln)).toEqual([{ item: Material.Wood, count: 4 }]);
});

it("takes a kind out of the large kiln and leaves its other fires burning", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 7 });
    const kiln = await openKiln(made, {
        heartwood: 16,
        piece: HomePiece.LargeKiln,
        cell: at(72, 0, 70),
    });
    load(made, kiln, KilnInput.Heartwood, 1);
    load(made, kiln, KilnInput.Wood, 4, 5);
    //  Heartwood from 0 s and two wood from 5 s burn; two wood wait.
    takeInput(made, kiln, { item: Material.Wood, atSeconds: 10 });
    expect(kiln.get(KilnTrait)).toMatchObject({
        queue: [KilnInput.Heartwood],
        startedAtSeconds: start,
        laneOffsetsSeconds: [],
    });
    load(made, kiln, KilnInput.Wood, 3, 12);
    takeInput(made, kiln, { item: Material.Heartwood, atSeconds: 20 });
    //  Two wood burn from 12 s, and the third starts in the lane freed.
    expect(kiln.get(KilnTrait)).toMatchObject({
        queue: wood(3),
        startedAtSeconds: start + 12,
        laneOffsetsSeconds: [0, 8],
    });
});

/** Stands Bo beside Ada, a member of her group with `held` in his bag and
 *  `kiln` open. */
function joinBo(
    made: Site,
    kiln: Entity,
    held: readonly (readonly [Material, number])[],
): Mover {
    const writer = requireAuthority(made.world);
    const character = spawnBareCharacter(made.world, {
        position: { x: site.x + 1, y: groundY, z: site.z - 7 },
        facing: 0,
        health: { current: 100, maximum: 100 },
    });
    const player = addPlayer(made.world, {
        name: "Bo",
        controlled: character,
    });
    setGroupRecord(writer, readTestGroup(made.lantern), {
        members: [readPlayerId(made.player), readPlayerId(player)],
    });
    addInventory(writer, character, 16);
    for (const [item, count] of held)
        addItem(writer, character, { item, count });
    expect(openStorage(writer, character, kiln)).toBe(true);
    return { character, player };
}

it("hands what comes back to the member who moved it, with another at the kiln", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 4 });
    const kiln = await openKiln(made, { ore: 16 });
    const adaWood = countItem(made.character, Material.Wood);
    const bo = joinBo(made, kiln, [
        [Material.Ore, 32],
        [Material.Wood, 4],
    ]);
    //  Bo's 4 wood burn 16 of his ore, and Ada's wood stays hers.
    expect(put(made, kiln, { item: Material.Ore }, bo)).toBe(KilnReturn.NoWood);
    expect(countItem(bo.character, Material.Ore)).toBe(16);
    expect(countItem(made.character, Material.Ore)).toBe(16);
    expect(countItem(made.character, Material.Wood)).toBe(adaWood);
    //  Ada takes it out: the ore and its wood are hers now.
    takeInput(made, kiln, { item: Material.Ore });
    expect(countItem(made.character, Material.Ore)).toBe(32);
    expect(countItem(made.character, Material.Wood)).toBe(adaWood + 4);
    expect(countItem(bo.character, Material.Wood)).toBe(0);
});

it("lays what a full bag cannot take back among its OUTPUT, and loads none of it again", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, {
        level: 4,
        //  40 build the kiln, and 8 are left for two irons.
        materials: { [Material.Wood]: 48 },
    });
    const kiln = await openKiln(made, { ore: 32 });
    load(made, kiln, KilnInput.Ore, 2);
    //  A bag full of iron but for one slot, which the ore takes.
    const writer = requireAuthority(made.world);
    addItem(writer, made.character, { item: Material.Iron, count: 1_600 });
    removeItem(writer, made.character, { item: Material.Iron, count: 100 });
    takeInput(made, kiln, { item: Material.Ore });
    expect(countItem(made.character, Material.Ore)).toBe(32);
    expect(countHeld(kiln, Material.Wood)).toBe(8);
    made.step(3);
    expect(countHeld(kiln, Material.Wood)).toBe(8);
    expect(kiln.get(KilnTrait)?.queue).toEqual([]);
});

it("counts wood a record kept in OUTPUT as no load, and takes it once it is dragged to INPUT", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const kiln = await openKiln(made);
    setKilnStacks(requireAuthority(made.world), kiln, [
        { item: Material.Wood, count: 8 },
    ]);
    made.step(2);
    expect(kiln.get(KilnTrait)?.queue).toEqual([]);
    expect(countHeld(kiln, Material.Wood)).toBe(8);
    transfer(
        made,
        kiln,
        { holder: kiln, slot: kilnInputSlots, target: kiln, count: 0 },
        { onto: 0 },
    );
    expect(kiln.get(KilnTrait)?.queue).toEqual(wood(2));
    expect(countHeld(kiln, Material.Wood)).toBe(0);
});

/** Every piece of wood in play: Ada's bag, `kiln`'s slots and what its
 *  queue took, where it still stands. */
function countWood(made: Site, kiln: Entity) {
    const standing = kiln.isAlive() ? countHeld(kiln, Material.Wood) : 0;
    const queued = kiln.isAlive() ? (kiln.get(KilnTrait)?.queue ?? []) : [];
    return (
        countItem(made.character, Material.Wood) + standing + queued.length * 4
    );
}

/** Moves 20 wood between Ada's bag and `kiln`, as the window does, in the
 *  step another system runs. */
function moveWood(
    step: AuthoritativeStep,
    made: Site,
    kiln: Entity,
    way: "in" | "out",
) {
    const from = way === "in" ? made.character : kiln;
    const stacks =
        way === "in"
            ? (made.character.get(InventoryTrait)?.stacks ?? [])
            : readInput(kiln);
    const moved = transferStack(step, from, {
        slot: stacks.findIndex((stack) => stack?.item === Material.Wood),
        target: way === "in" ? kiln : made.character,
        count: 20,
    });
    expect(moved).toBe(20);
}

describe.each(["in", "out"] as const)("a move %s", (way) => {
    it("is counted once where the kiln opens, moves and closes in one step", async ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 2 });
        const kiln = await openKiln(made);
        const writer = requireAuthority(made.world);
        load(made, kiln, KilnInput.Wood, 10);
        const before = countWood(made, kiln);
        for (const closes of [false, true]) {
            closeStorage(writer, made.character);
            made.step(30);
            const bag = made.character.get(InventoryTrait)?.stacks ?? [];
            const isIn = way === "in";
            const slots: readonly (ItemStack | null)[] = isIn
                ? bag
                : readInput(kiln);
            const slot = slots.findIndex(
                (stack) => stack?.item === Material.Wood,
            );
            const entity = made.character;
            writeCommand(writer, made.player, {
                command: inventory.commands.open,
                payload: { storage: kiln },
                entity,
            });
            writeCommand(writer, made.player, {
                command: inventory.commands.transfer,
                payload: {
                    holder: isIn ? made.character : kiln,
                    target: isIn ? kiln : made.character,
                    slot,
                    targetSlot: -1,
                    count: 20,
                },
                entity,
            });
            if (closes)
                writeCommand(writer, made.player, {
                    command: inventory.commands.close,
                    payload: {},
                    entity,
                });
            made.step(2);
            expect(countWood(made, kiln)).toBe(before);
        }
        expect(kiln.get(KilnTrait)?.queue).toHaveLength(way === "in" ? 20 : 0);
    });

    it("is counted once where its home packs in the same step", async ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 2 });
        const kiln = await openKiln(made);
        load(made, kiln, KilnInput.Wood, 10);
        const before = countWood(made, kiln);
        const group = readTestGroup(made.lantern);
        const packed = runAuthoritativeSystemForTest(made, (step) => {
            moveWood(step, made, kiln, way);
            return packHome(step, made.lantern, PackTrigger.Left);
        });
        expect(packed).toHaveProperty("packed");
        const stacks =
            findPackedLantern(made.world, group)?.get(PackedLanternTrait)
                ?.stacks ?? [];
        const carried = stacks.reduce(
            (sum, stack) =>
                sum + (stack.item === Material.Wood ? stack.count : 0),
            0,
        );
        //  The kiln's own 40 wood comes back with what it held.
        expect(countItem(made.character, Material.Wood) + carried - 40).toBe(
            before,
        );
    });

    it("is counted once where its home falls asleep in the same step", async ({
        createTestWorld,
    }) => {
        const made = makeSite(createTestWorld, { level: 2 });
        const kiln = await openKiln(made);
        load(made, kiln, KilnInput.Wood, 10);
        const before = countWood(made, kiln);
        const record = runAuthoritativeSystemForTest(made, (step) => {
            moveWood(step, made, kiln, way);
            return foldPieces(step, made.world, made.lantern, [kiln], start);
        });
        const part = record.get(DormantHomeTrait)?.pieces[0].parts.homeKilns;
        const kept = part?.record as KilnRecord | undefined;
        expect(
            countItem(made.character, Material.Wood) +
                (kept?.queue.length ?? 0) * 4,
        ).toBe(before);
    });
});

it("gives each of two members refused in one step their own stack back, and tells each", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const writer = requireAuthority(made.world);
    const kiln = await openKiln(made);
    const bo = joinBo(made, kiln, [[Material.Wood, 80]]);
    setLevel(made, 1);
    made.step(2);
    const ada: Mover = { character: made.character, player: made.player };
    const before = countItem(ada.character, Material.Wood);
    for (const { character, player } of [ada, bo]) {
        const bag = character.get(InventoryTrait)?.stacks ?? [];
        writeCommand(writer, player, {
            command: inventory.commands.transfer,
            payload: {
                holder: character,
                slot: bag.findIndex((stack) => stack?.item === Material.Wood),
                target: kiln,
                targetSlot: -1,
                count: 0,
            },
            entity: character,
        });
    }
    made.step();
    expect(countItem(ada.character, Material.Wood)).toBe(before);
    expect(countItem(bo.character, Material.Wood)).toBe(80);
    expect(
        readHeldEvents(made.world, KilnReturnedEvent, { entity: kiln }),
    ).toEqual([
        { input: KilnInput.Wood, reason: KilnReturn.LevelTooLow },
        { input: KilnInput.Wood, reason: KilnReturn.LevelTooLow },
    ]);
});

it("counts no member who moved on to another kiln in the step toward the first kiln's load", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const writer = requireAuthority(made.world);
    const kiln = await openKiln(made);
    const other = await mustPlace(made, HomePiece.Kiln, at(75, 0, 70));
    const bo = joinBo(made, kiln, [[Material.Wood, 40]]);
    made.step(2);
    const before = countItem(made.character, Material.Wood);
    //  In one step Ada drops her wood on the first kiln, past what its
    //  queue holds, and Bo, noted there, opens the other and drops his 40
    //  in it.
    const slotOf = (character: Entity) =>
        (character.get(InventoryTrait)?.stacks ?? []).findIndex(
            (stack) => stack?.item === Material.Wood,
        );
    writeCommand(writer, made.player, {
        command: inventory.commands.transfer,
        payload: {
            holder: made.character,
            slot: slotOf(made.character),
            target: kiln,
            targetSlot: -1,
            count: 0,
        },
        entity: made.character,
    });
    writeCommand(writer, bo.player, {
        command: inventory.commands.open,
        payload: { storage: other },
        entity: bo.character,
    });
    writeCommand(writer, bo.player, {
        command: inventory.commands.transfer,
        payload: {
            holder: bo.character,
            slot: slotOf(bo.character),
            target: other,
            targetSlot: -1,
            count: 0,
        },
        entity: bo.character,
    });
    made.step();
    //  What the first kiln did not take comes back to Ada, none of it to
    //  OUTPUT, and Bo's 40 all went in the other.
    const queued = kiln.get(KilnTrait)?.queue.length ?? 0;
    expect(queued).toBeGreaterThan(0);
    expect(countItem(made.character, Material.Wood)).toBe(before - queued * 4);
    expect(readKilnStacks(kiln)).not.toContainEqual(
        expect.objectContaining({ item: Material.Wood }),
    );
    expect(countItem(bo.character, Material.Wood)).toBe(0);
    expect(other.get(KilnTrait)?.queue).toHaveLength(10);
});

it("keeps a queue its INPUT does not show yet, and shows it once a member opens the kiln", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const kiln = await openKiln(made);
    const writer = requireAuthority(made.world);
    closeStorage(writer, made.character);
    made.step();
    setTrait(writer, kiln, KilnTrait, {
        queue: wood(2),
        startedAtSeconds: start,
        laneOffsetsSeconds: [],
    });
    made.step(2);
    expect(kiln.get(KilnTrait)?.queue).toEqual(wood(2));
    openStorage(writer, made.character, kiln);
    made.step(2);
    expect(kiln.get(KilnTrait)?.queue).toEqual(wood(2));
    expect(listInput(kiln)).toEqual([{ item: Material.Wood, count: 8 }]);
});
