// @vitest-environment node
import { expect } from "vitest";
import {
    box,
    CommandStatus,
    findCharacter,
    readPlayerId,
    readTickRate,
    readUnixSeconds,
    requireAuthority,
    sendCommand,
    spawn,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    findItem,
    inventory,
    InventoryTrait,
    readItem,
    removeItem,
} from "@spawnite/engine/inventory";
import {
    addPlayer,
    it,
    setUnixSeconds,
    spawnBareCharacter,
    type CreateTestWorld,
    type WritableWorld,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import {
    benchCosts,
    Material,
    materials,
    Tool,
    ToolItem,
    topRefitEmber,
    type Materials,
} from "../../src/gathering/resources";
import { addToPurse, readPurse } from "../../src/gathering/purse";
import {
    BenchItem,
    BenchRefusal,
    benchUnlocks,
    ladderMarks,
    largeChestMark,
    listUnlocked,
    readBenchUnlock,
    readCraftLevel,
} from "../../src/lantern/bench";
import { type LanternLevel } from "../../src/lantern/lantern";
import { lanterns } from "../../src/lantern/lanterns.plugin";
import { setTestGroup, spawnTestLantern } from "../group/fixtures";
import { spawnCoveredTable, takeTableReady } from "./coveredTable";
import {
    GunFamily,
    readRoundItem,
    RoundKind,
    weaponData,
    WeaponId,
} from "../../src/weapons/arms";
import {
    MagazineTrait,
    readGunInHand,
    readSelectedKind,
    selectKind,
} from "../../src/weapons/rules";

const { plugins } = game;
const start = 1_800_000_000;

/** Moves the clock past any queued craft's time and steps once, then
 *  takes what the table made, so each accepted craft lands in the bag. */
function finishCrafts(world: WritableWorld, step: () => void) {
    setUnixSeconds(world, readUnixSeconds(world) + 31);
    step();
    takeTableReady(world, step);
}

it("makes no bow, arrows, scoped rifle, door, window or blackwood facing, which the hammer builds or nothing makes", () => {
    const items: string[] = Object.values(BenchItem);
    for (const item of [
        "bow",
        "timber-arrow",
        "blackwood-bow",
        "scoped-rifle",
        "door",
        "window",
        "blackwood-facing",
    ])
        expect(items).not.toContain(item);
});

it.each([
    [BenchItem.SingleShotRifle, WeaponId.SingleShotRifle],
    [BenchItem.DoubleAction, WeaponId.DoubleActionRevolver],
    [BenchItem.RifledSingleShot, WeaponId.RifledSingleShot],
    [BenchItem.MagazineRefit, WeaponId.Rifle],
    [BenchItem.BlackwoodRevolver, WeaponId.BlackwoodRevolver],
    [BenchItem.HeartwoodRifle, WeaponId.HeartwoodRifle],
    [BenchItem.HeartwoodRevolver, WeaponId.HeartwoodRevolver],
])("names the %s row for the gun it makes, %s", (item, gun) => {
    const { displayName } = readBenchUnlock(item);
    expect(displayName).toBe(weaponData[gun].displayName);
    //  The item the bench grants, as the craft queue adds it.
    expect(displayName).toBe(readItem(item).displayName);
});

it("unlocks the bench rows at each ladder level", () => {
    const at = (level: number) =>
        benchUnlocks
            .filter((unlock) => unlock.level === level)
            .map((unlock) => unlock.displayName);
    expect(at(1)).toEqual(["Pick", "Bandage"]);
    expect(at(2)).toEqual([
        "Charcoal revolver rounds",
        "Charcoal rifle rounds",
    ]);
    expect(at(3)).toEqual(["Rifle"]);
    expect(at(4)).toEqual([
        "Blackwood axe",
        "Blackwood pick",
        "Double-action revolver",
        "Straight-pull rifle",
    ]);
    expect(at(5)).toEqual(["Tonic"]);
    expect(at(6)).toEqual(["Blackwood rifle", "Blackwood revolver"]);
    expect(at(7)).toEqual([
        "Heartwood axe",
        "Heartwood pick",
        "Heart-charcoal revolver rounds",
        "Heart-charcoal rifle rounds",
    ]);
    expect(at(8)).toEqual(["Heartwood revolver"]);
    expect(at(9)).toEqual(["Heartwood rifle"]);
    expect(at(10)).toEqual([]);
    expect(at(11)).toEqual([]);
    expect(at(12)).toEqual(["The finished claim"]);
    expect(listUnlocked(2).map((unlock) => unlock.item)).toEqual([
        "pick",
        "bandage",
        "revolver-charcoal-rounds",
        "rifle-charcoal-rounds",
    ]);
});

it("makes no spear or spike row: no row or bench item, their items kept registered for an old bag, and a craft of one refused", async ({
    createTestWorld,
}) => {
    const retired = ["spear", "resin-spear", "best-spear", "spike-row"];
    const listed = benchUnlocks.map((unlock): string => unlock.item);
    for (const item of retired) {
        expect(listed, item).not.toContain(item);
        expect(Object.values(BenchItem), item).not.toContain(item);
        expect(findItem(item), item).toBeDefined();
    }
    const { world, step, ada } = setUp(createTestWorld, 2, 12);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    addItem(requireAuthority(world), character, {
        item: Material.Wood,
        count: 16,
    });
    const spear = sendCommand(world, lanterns.commands.craft, {
        item: "spear" as BenchItem,
        count: 1,
    });
    step();
    finishCrafts(world, step);
    expect(await spear).toMatchObject({ status: CommandStatus.Refused });
    expect(countItem(character, Material.Wood)).toBe(16);
    expect(countItem(character, "spear")).toBe(0);
});

it("makes the single-shot rifle at level 3 for 27 ember, and refuses it at level 2", async ({
    createTestWorld,
}) => {
    expect(readBenchUnlock(BenchItem.SingleShotRifle)).toMatchObject({
        level: 3,
        cost: {
            [Material.Ember]: 27,
        },
    });
    const give = (made: ReturnType<typeof setUp>) => {
        const character = findCharacter(made.world, made.ada);
        if (!character) throw new Error("Ada has no character.");
        const authority = requireAuthority(made.world);
        addToPurse(authority, made.ada, 27);
        return character;
    };
    const early = setUp(createTestWorld, 2, 2);
    give(early);
    const locked = sendCommand(early.world, lanterns.commands.craft, {
        item: BenchItem.SingleShotRifle,
        count: 1,
    });
    early.step();
    finishCrafts(early.world, early.step);
    expect(await locked).toMatchObject({ reason: BenchRefusal.Locked });

    const made = setUp(createTestWorld, 2, 3);
    const character = give(made);
    const rifle = sendCommand(made.world, lanterns.commands.craft, {
        item: BenchItem.SingleShotRifle,
        count: 1,
    });
    made.step();
    finishCrafts(made.world, made.step);
    expect(await rifle).toMatchObject({ status: CommandStatus.Accepted });
    expect(countItem(character, WeaponId.SingleShotRifle)).toBe(1);
    for (const material of materials)
        expect(countItem(character, material)).toBe(0);
});

it("refuses the double action without its 32 blackwood, and makes it at level 4 with them", async ({
    createTestWorld,
}) => {
    const { world, step, ada } = setUp(createTestWorld, 2, 4);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    const authority = requireAuthority(world);
    addItem(authority, character, { item: WeaponId.Revolver, count: 1 });
    addToPurse(authority, ada, 60);
    addItem(authority, character, { item: Material.Blackwood, count: 24 });
    const short = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.DoubleAction,
        count: 1,
    });
    step(readTickRate(world));
    finishCrafts(world, step);
    expect(await short).toMatchObject({ reason: BenchRefusal.NotEnough });
    expect(readPurse(ada)).toBe(60);
    addItem(authority, character, { item: Material.Blackwood, count: 8 });
    const refit = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.DoubleAction,
        count: 1,
    });
    step();
    finishCrafts(world, step);
    expect(await refit).toMatchObject({ status: CommandStatus.Accepted });
    expect(countItem(character, WeaponId.DoubleActionRevolver)).toBe(1);
    expect(countItem(character, Material.Blackwood)).toBe(0);
});

it("refuses a refit without the item before it, and makes it at its unlock level with it", async ({
    createTestWorld,
}) => {
    const { world, step, ada } = setUp(createTestWorld, 2, 6);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    const authority = requireAuthority(world);
    for (const [item, count] of Object.entries(
        benchCosts[BenchItem.MagazineRefit],
    ))
        addItem(authority, character, { item, count });
    //  The single shot is not the item before the magazine refit.
    addItem(authority, character, {
        item: WeaponId.SingleShotRifle,
        count: 1,
    });
    const refused = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.MagazineRefit,
        count: 1,
    });
    step(readTickRate(world));
    finishCrafts(world, step);
    expect(await refused).toMatchObject({
        reason: BenchRefusal.NoGunToRefit,
    });
    addItem(authority, character, {
        item: WeaponId.RifledSingleShot,
        count: 1,
    });
    const refit = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.MagazineRefit,
        count: 1,
    });
    step();
    finishCrafts(world, step);
    expect(await refit).toMatchObject({ status: CommandStatus.Accepted });
    expect(countItem(character, WeaponId.Rifle)).toBe(1);
    expect(countItem(character, WeaponId.RifledSingleShot)).toBe(0);
    expect(countItem(character, WeaponId.SingleShotRifle)).toBe(1);
});

it("prices the three top refits from one set of ember, 183, 304 and 304", () => {
    expect(topRefitEmber).toEqual({ magazine: 183, heavy: 304, revolver: 304 });
    expect(benchCosts[BenchItem.MagazineRefit][Material.Ember]).toBe(183);
    expect(benchCosts[BenchItem.HeartwoodRifle][Material.Ember]).toBe(304);
    expect(benchCosts[BenchItem.HeartwoodRevolver][Material.Ember]).toBe(304);
    //  The blackwood revolver keeps its built ember.
    expect(benchCosts[BenchItem.BlackwoodRevolver][Material.Ember]).toBe(123);
});

it("makes no lamp: every character carries the one lamp it starts with", () => {
    expect(benchUnlocks.filter((unlock) => unlock.icon === "lantern")).toEqual(
        [],
    );
});

it("reads the larger chest out at level 5 as a mark, which the bench never makes", () => {
    expect(ladderMarks).toEqual([largeChestMark]);
    expect(largeChestMark).toMatchObject({
        level: 5,
        displayName: "Larger chest",
    });
    //  No bench row, no item a craft could name, and no cost.
    expect(benchUnlocks.map((unlock) => unlock.displayName)).not.toContain(
        "Larger chest",
    );
    expect(Object.values(BenchItem)).not.toContain("storage");
    expect(Object.keys(benchCosts)).not.toContain("storage");
});

/** Ada standing at `x`, beside a lantern of her own at the origin at
 *  `level`, and a stranger's at level 9 beside it. */
function setUp(
    createTestWorld: CreateTestWorld,
    x = 2,
    level: LanternLevel = 2,
    { hasTable = true }: { hasTable?: boolean } = {},
) {
    const made = createTestWorld({ plugins });
    setUnixSeconds(made.world, start);
    spawn(requireAuthority(made.world), {
        position: [0, -0.5, 0],
        collider: { shape: box({ size: [200, 1, 200] }) },
    });
    const ada = addPlayer(made.world, {
        name: "Ada",
        controlled: spawnBareCharacter(made.world, {
            position: { x, y: 0, z: 0 },
            facing: 0,
            health: { current: 100, maximum: 100 },
        }),
    });
    const plant = (atX: number, level: LanternLevel, planter: string) =>
        spawnTestLantern(made.world, {
            position: [atX, 0, 0],
            level,
            emptyAtSeconds: start + 86_400,
            planter,
        });
    const lantern = plant(0, level, readPlayerId(ada));
    plant(60, 9, "bo");
    //  Ada's group's table under its roof, beside her.
    if (hasTable) spawnCoveredTable(made.world, lantern);
    return { ...made, ada, lantern };
}

it("makes a bandage and the pick at the lantern with no table, and every other recipe only at a covered table", async ({
    createTestWorld,
}) => {
    const { world, step, ada } = setUp(createTestWorld, 2, 2, {
        hasTable: false,
    });
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    const authority = requireAuthority(world);
    addItem(authority, character, { item: Material.Charcoal, count: 1 });
    addItem(authority, character, { item: Material.Sulfur, count: 8 });
    addItem(authority, character, { item: Material.Wood, count: 64 });
    const rounds = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.RevolverCharcoalRounds,
        count: 1,
    });
    const bandage = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.Bandage,
        count: 1,
    });
    const pick = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.Pick,
        count: 1,
    });
    step();
    finishCrafts(world, step);
    expect(await rounds).toMatchObject({ reason: BenchRefusal.NoBench });
    expect(await bandage).toMatchObject({ status: CommandStatus.Accepted });
    expect(await pick).toMatchObject({ status: CommandStatus.Accepted });
    expect(countItem(character, Material.Charcoal)).toBe(1);
    expect(countItem(character, Material.Sulfur)).toBe(8);
});

it("makes what the highest lantern of the player's group unlocks, at its table", async ({
    createTestWorld,
}) => {
    const { world, step, ada } = setUp(createTestWorld);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    const authority = requireAuthority(world);
    addItem(authority, character, { item: Material.Charcoal, count: 1 });
    addItem(authority, character, { item: Material.Sulfur, count: 8 });
    addToPurse(authority, ada, 27);
    //  The stranger's level 9 is not Ada's.
    expect(readCraftLevel(world, readPlayerId(ada))).toBe(2);
    const rounds = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.RevolverCharcoalRounds,
        count: 1,
    });
    const rifle = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.SingleShotRifle,
        count: 1,
    });
    step();
    finishCrafts(world, step);
    expect(await rounds).toMatchObject({ status: CommandStatus.Accepted });
    expect(await rifle).toMatchObject({ reason: BenchRefusal.Locked });
    expect(countItem(character, BenchItem.RevolverCharcoalRounds)).toBe(6);
    expect(countItem(character, WeaponId.SingleShotRifle)).toBe(0);
    //  The rounds' charcoal and sulfur spent, and the rifle's embers kept.
    expect(countItem(character, Material.Charcoal)).toBe(0);
    expect(readPurse(ada)).toBe(27);
});

it("makes the bandage at level 1 for 12 wood", async ({ createTestWorld }) => {
    const { world, step, ada } = setUp(createTestWorld, 2, 1);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    const authority = requireAuthority(world);
    addItem(authority, character, { item: Material.Wood, count: 12 });
    const bandage = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.Bandage,
        count: 1,
    });
    step();
    finishCrafts(world, step);
    expect(await bandage).toMatchObject({ status: CommandStatus.Accepted });
    expect(countItem(character, BenchItem.Bandage)).toBe(1);
    for (const material of materials)
        expect(countItem(character, material)).toBe(0);
});

it("makes the tonic from level 5 for 8 blackwood, a charcoal and 8 sulfur", async ({
    createTestWorld,
}) => {
    const { world, step, ada } = setUp(createTestWorld, 2, 5);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    const authority = requireAuthority(world);
    for (const item of [Material.Blackwood, Material.Charcoal, Material.Sulfur])
        addItem(authority, character, {
            item,
            count: item === Material.Charcoal ? 1 : 8,
        });
    const tonic = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.Tonic,
        count: 1,
    });
    step();
    finishCrafts(world, step);
    expect(await tonic).toMatchObject({ status: CommandStatus.Accepted });
    expect(countItem(character, BenchItem.Tonic)).toBe(1);
    for (const material of materials)
        expect(countItem(character, material)).toBe(0);
});

it("sells the pick for its wood, so the player can mine ore, and refuses it short of the cost", async ({
    createTestWorld,
}) => {
    const { world, step, ada } = setUp(createTestWorld);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    const authority = requireAuthority(world);
    addItem(authority, character, { item: Material.Wood, count: 20 });
    const short = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.Pick,
        count: 1,
    });
    step();
    finishCrafts(world, step);
    expect(await short).toMatchObject({ reason: BenchRefusal.NotEnough });
    expect(countItem(character, Material.Wood)).toBe(20);
    addItem(authority, character, { item: Material.Wood, count: 12 });
    const pick = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.Pick,
        count: 1,
    });
    step();
    finishCrafts(world, step);
    expect(await pick).toMatchObject({ status: CommandStatus.Accepted });
    expect(countItem(character, Tool.Pick)).toBe(1);
    expect(countItem(character, Material.Wood)).toBe(8);
});

it("charges every row the gathering's bench cost for it, and makes it", async ({
    createTestWorld,
}) => {
    const { world, step, ada } = setUp(createTestWorld, 2, 12);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    const authority = requireAuthority(world);
    for (const unlock of benchUnlocks) {
        //  Exactly the row's cost, its embers in the purse.
        const { ember = 0, ...bag }: Materials = benchCosts[unlock.item];
        addToPurse(authority, ada, ember);
        for (const [item, count] of Object.entries(bag))
            addItem(authority, character, { item, count });
        //  A refit's gun to trade in, where the bag holds none.
        if (unlock.trades && countItem(character, unlock.trades) === 0)
            addItem(authority, character, { item: unlock.trades, count: 1 });
        const before = countItem(character, unlock.item);
        const made = sendCommand(world, lanterns.commands.craft, {
            item: unlock.item,
            count: 1,
        });
        //  A quarter second apart, inside the command's four a second.
        step(Math.ceil(readTickRate(world) / 4));
        finishCrafts(world, step);
        expect(await made, unlock.item).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(countItem(character, unlock.item)).toBe(before + unlock.count);
        for (const material of materials)
            expect(countItem(character, material)).toBe(0);
        expect(readPurse(ada), unlock.item).toBe(0);
        if (unlock.trades) expect(countItem(character, unlock.trades)).toBe(0);
        removeItem(authority, character, {
            item: unlock.item,
            count: unlock.count,
        });
    }
});

it("makes nothing away from a lantern of the group", async ({
    createTestWorld,
}) => {
    const { world, step } = setUp(createTestWorld, 40);
    const rounds = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.RevolverCharcoalRounds,
        count: 1,
    });
    step();
    finishCrafts(world, step);
    expect(await rounds).toMatchObject({ reason: BenchRefusal.NoBench });
});

it("makes 6 charcoal revolver rounds at level 2 for a charcoal and 8 sulfur, the first craft of the kind choosing it for the revolvers' next reload", async ({
    createTestWorld,
}) => {
    expect(readBenchUnlock(BenchItem.RevolverCharcoalRounds)).toMatchObject({
        level: 2,
        count: 6,
        cost: { [Material.Charcoal]: 1, [Material.Sulfur]: 8 },
    });
    const { world, step, ada } = setUp(createTestWorld, 2, 2);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    const round = BenchItem.RevolverCharcoalRounds;
    expect(readRoundItem(WeaponId.Revolver, RoundKind.Charcoal)).toBe(round);
    const authority = requireAuthority(world);
    addItem(authority, character, { item: Material.Charcoal, count: 2 });
    addItem(authority, character, { item: Material.Sulfur, count: 16 });
    const craft = async () => {
        const made = sendCommand(world, lanterns.commands.craft, {
            item: round,
            count: 1,
        });
        step();
        finishCrafts(world, step);
        expect(await made).toMatchObject({ status: CommandStatus.Accepted });
    };
    await craft();
    expect(countItem(character, round)).toBe(6);
    expect(countItem(character, Material.Charcoal)).toBe(1);
    expect(readSelectedKind(character, WeaponId.DoubleActionRevolver)).toBe(
        RoundKind.Charcoal,
    );
    //  Not a player's choice, so it asks no gun to reload.
    expect(
        character.get(MagazineTrait)?.choiceReload[GunFamily.Revolver]?.gun ??
            null,
    ).toBe(null);
    //  A craft into a bag that already holds the kind chooses nothing.
    selectKind(
        authority as never,
        character,
        GunFamily.Revolver,
        RoundKind.Plain,
    );
    await craft();
    expect(countItem(character, round)).toBe(12);
    expect(readSelectedKind(character, WeaponId.Revolver)).toBe(
        RoundKind.Plain,
    );
});

it("refits the revolver to its double action, taking the start revolver for it, drawn or not", async ({
    createTestWorld,
}) => {
    const { world, step, ada } = setUp(createTestWorld, 2, 5);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    const authority = requireAuthority(world);
    addToPurse(authority, ada, 60);
    addItem(authority, character, { item: Material.Blackwood, count: 32 });
    //  The start revolver, which a join's spawn gives a new player, lands
    //  on 1, and is taken in hand there.
    addItem(authority, character, { item: WeaponId.Revolver, count: 1 });
    const drawn = sendCommand(
        world,
        inventory.commands.select,
        { hotbarSlot: 0 },
        { entity: character },
    );
    step();
    expect(await drawn).toMatchObject({ status: CommandStatus.Accepted });
    expect(readGunInHand(character)).toBe(WeaponId.Revolver);
    const refit = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.DoubleAction,
        count: 1,
    });
    step(readTickRate(world));
    finishCrafts(world, step);
    expect(await refit).toMatchObject({ status: CommandStatus.Accepted });
    expect(countItem(character, WeaponId.Revolver)).toBe(0);
    expect(countItem(character, WeaponId.DoubleActionRevolver)).toBe(1);
    expect(readPurse(ada)).toBe(0);
    //  The refit lands in the start revolver's slot, still selected, so
    //  it comes to hand as it lands.
    expect(character.get(InventoryTrait)?.stacks[0]?.item).toBe(
        WeaponId.DoubleActionRevolver,
    );
    step();
    expect(readGunInHand(character)).toBe(WeaponId.DoubleActionRevolver);
});

it("refuses the double action to a player with no start revolver, and takes nothing", async ({
    createTestWorld,
}) => {
    const { world, step, ada } = setUp(createTestWorld, 2, 5);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    const authority = requireAuthority(world);
    removeItem(authority, character, { item: WeaponId.Revolver, count: 1 });
    addToPurse(authority, ada, 60);
    addItem(authority, character, { item: Material.Blackwood, count: 32 });
    const refit = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.DoubleAction,
        count: 1,
    });
    step();
    finishCrafts(world, step);
    expect(await refit).toMatchObject({ reason: BenchRefusal.NoGunToRefit });
    expect(readPurse(ada)).toBe(60);
    expect(countItem(character, WeaponId.DoubleActionRevolver)).toBe(0);
});

it("refits the axe to blackwood for 20 ember and 48 blackwood and that to heartwood for 40 ember and 48 heartwood, each taking the tool before it, and the pick the same", async ({
    createTestWorld,
}) => {
    const { world, step, ada } = setUp(createTestWorld, 2, 7);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    const authority = requireAuthority(world);
    for (const tool of [Tool.Axe, Tool.Pick])
        if (countItem(character, tool) === 0)
            addItem(authority, character, { item: tool, count: 1 });
    addToPurse(authority, ada, 120);
    addItem(authority, character, { item: Material.Blackwood, count: 96 });
    addItem(authority, character, { item: Material.Heartwood, count: 96 });
    const make = async (item: BenchItem) => {
        const made = sendCommand(world, lanterns.commands.craft, {
            item,
            count: 1,
        });
        step(Math.ceil(readTickRate(world) / 4));
        finishCrafts(world, step);
        return made;
    };
    for (const item of [
        BenchItem.BlackwoodAxe,
        BenchItem.HeartwoodAxe,
        BenchItem.BlackwoodPick,
        BenchItem.HeartwoodPick,
    ])
        expect(await make(item), item).toMatchObject({
            status: CommandStatus.Accepted,
        });
    //  Each refit took the tier before it: the bag holds the third alone.
    expect(
        [
            Tool.Axe,
            ToolItem.BlackwoodAxe,
            ToolItem.HeartwoodAxe,
            Tool.Pick,
            ToolItem.BlackwoodPick,
            ToolItem.HeartwoodPick,
        ].map((item) => countItem(character, item)),
    ).toEqual([0, 0, 1, 0, 0, 1]);
    //  Twice 20 and twice 40 ember, and 48 of each wood a tool.
    expect(readPurse(ada)).toBe(0);
    expect(countItem(character, Material.Blackwood)).toBe(0);
    expect(countItem(character, Material.Heartwood)).toBe(0);
    expect(benchCosts[ToolItem.HeartwoodPick]).toEqual({
        [Material.Ember]: 40,
        [Material.Heartwood]: 48,
    });
});

it("refuses the heartwood axe to a bag with only the start axe, and takes nothing", async ({
    createTestWorld,
}) => {
    const { world, step, ada } = setUp(createTestWorld, 2, 12);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    const authority = requireAuthority(world);
    if (countItem(character, Tool.Axe) === 0)
        addItem(authority, character, { item: Tool.Axe, count: 1 });
    addToPurse(authority, ada, 40);
    addItem(authority, character, { item: Material.Heartwood, count: 48 });
    const refit = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.HeartwoodAxe,
        count: 1,
    });
    step();
    finishCrafts(world, step);
    expect(await refit).toMatchObject({ reason: BenchRefusal.NoToolToRefit });
    expect(countItem(character, Tool.Axe)).toBe(1);
    expect(readPurse(ada)).toBe(40);
    expect(countItem(character, ToolItem.HeartwoodAxe)).toBe(0);
    expect(readBenchUnlock(BenchItem.HeartwoodAxe)).toMatchObject({
        cost: { [Material.Ember]: 40, [Material.Heartwood]: 48 },
        trades: ToolItem.BlackwoodAxe,
    });
});

it("makes the single-shot rifle at level 3 and refits that one rifle up to the heavy refit, each row taking the one below", async ({
    createTestWorld,
}) => {
    const path = [
        {
            level: 3,
            item: BenchItem.SingleShotRifle,
            to: WeaponId.SingleShotRifle,
        },
        {
            level: 4,
            item: BenchItem.RifledSingleShot,
            from: WeaponId.SingleShotRifle,
            to: WeaponId.RifledSingleShot,
        },
        {
            level: 6,
            item: BenchItem.MagazineRefit,
            from: WeaponId.RifledSingleShot,
            to: WeaponId.Rifle,
        },
        {
            level: 9,
            item: BenchItem.HeartwoodRifle,
            from: WeaponId.Rifle,
            to: WeaponId.HeartwoodRifle,
        },
    ] as const;
    const { world, step, ada, lantern } = setUp(createTestWorld, 2, 3);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    const authority = requireAuthority(world);
    for (const row of path) {
        setTestGroup(world, lantern, { level: row.level });
        const unlock = readBenchUnlock(row.item);
        expect(unlock.level, row.item).toBe(row.level);
        expect(unlock.trades, row.item).toBe(
            "from" in row ? row.from : undefined,
        );
        //  Every row pays ember.
        const cost = benchCosts[row.item] as Record<string, number>;
        expect(cost[Material.Ember], row.item).toBeGreaterThan(0);
        for (const [item, count] of Object.entries(cost))
            if (item === Material.Ember) addToPurse(authority, ada, count);
            else addItem(authority, character, { item, count });
        const made = sendCommand(world, lanterns.commands.craft, {
            item: row.item,
            count: 1,
        });
        step(Math.ceil(readTickRate(world) / 4));
        finishCrafts(world, step);
        expect(await made, row.item).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(countItem(character, row.to)).toBe(1);
        if ("from" in row) expect(countItem(character, row.from)).toBe(0);
    }
});

it("makes 3 rifle rounds of the second tier for a charcoal and 8 sulfur, and of the third for a heart-charcoal and 8 sulfur, at levels 2 and 7", async ({
    createTestWorld,
}) => {
    expect(readBenchUnlock(BenchItem.RifleCharcoalRounds)).toMatchObject({
        level: 2,
        count: 3,
        cost: { [Material.Charcoal]: 1, [Material.Sulfur]: 8 },
    });
    expect(readBenchUnlock(BenchItem.RifleHeartCharcoalRounds)).toMatchObject({
        level: 7,
        count: 3,
        cost: { [Material.HeartCharcoal]: 1, [Material.Sulfur]: 8 },
    });
    expect(
        readBenchUnlock(BenchItem.RevolverHeartCharcoalRounds),
    ).toMatchObject({
        level: 7,
        count: 6,
        cost: { [Material.HeartCharcoal]: 1, [Material.Sulfur]: 8 },
    });
    const { world, step, ada } = setUp(createTestWorld, 2, 7);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    addItem(requireAuthority(world), character, {
        item: Material.HeartCharcoal,
        count: 1,
    });
    addItem(requireAuthority(world), character, {
        item: Material.Sulfur,
        count: 8,
    });
    const made = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.RifleHeartCharcoalRounds,
        count: 1,
    });
    step();
    finishCrafts(world, step);
    expect(await made).toMatchObject({ status: CommandStatus.Accepted });
    expect(countItem(character, BenchItem.RifleHeartCharcoalRounds)).toBe(3);
});

it("refits the double action to blackwood and blackwood to heartwood, each for its wood and ember", async ({
    createTestWorld,
}) => {
    const ladder = [
        {
            level: 6,
            item: BenchItem.BlackwoodRevolver,
            from: WeaponId.DoubleActionRevolver,
            to: WeaponId.BlackwoodRevolver,
            cost: {
                ember: 123,
                wood: Material.Blackwood,
                woodCount: 48,
            },
        },
        {
            level: 8,
            item: BenchItem.HeartwoodRevolver,
            from: WeaponId.BlackwoodRevolver,
            to: WeaponId.HeartwoodRevolver,
            cost: {
                ember: 304,
                wood: Material.Heartwood,
                woodCount: 64,
            },
        },
    ] as const;
    for (const { level, item, from, to, cost } of ladder) {
        const { world, step, ada } = setUp(createTestWorld, 2, level);
        const character = findCharacter(world, ada);
        if (!character) throw new Error("Ada has no character.");
        const authority = requireAuthority(world);
        removeItem(authority, character, { item: WeaponId.Revolver, count: 1 });
        addItem(authority, character, { item: from, count: 1 });
        addToPurse(authority, ada, cost.ember);
        addItem(authority, character, {
            item: cost.wood,
            count: cost.woodCount,
        });
        expect(readBenchUnlock(item)).toMatchObject({ level, trades: from });
        const refit = sendCommand(world, lanterns.commands.craft, {
            item,
            count: 1,
        });
        step();
        finishCrafts(world, step);
        expect(await refit, item).toMatchObject({
            status: CommandStatus.Accepted,
        });
        expect(countItem(character, from)).toBe(0);
        expect(countItem(character, to)).toBe(1);
        expect(readPurse(ada)).toBe(0);
        expect(countItem(character, cost.wood)).toBe(0);
    }
});

it("refuses the blackwood refit to a player with only the start revolver", async ({
    createTestWorld,
}) => {
    const { world, step, ada } = setUp(createTestWorld, 2, 8);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    const authority = requireAuthority(world);
    addItem(authority, character, { item: WeaponId.Revolver, count: 1 });
    addToPurse(authority, ada, 120);
    addItem(authority, character, { item: Material.Blackwood, count: 48 });
    const refit = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.BlackwoodRevolver,
        count: 1,
    });
    step();
    finishCrafts(world, step);
    expect(await refit).toMatchObject({ reason: BenchRefusal.NoGunToRefit });
    expect(readPurse(ada)).toBe(120);
});

it("names what each make gives and takes: a batch's count, its materials and a refit's gun", () => {
    const read = (item: BenchItem) => {
        const { count, cost, trades } = readBenchUnlock(item);
        return { count, cost, trades: trades && readItem(trades).displayName };
    };
    expect(read(BenchItem.Pick)).toMatchObject({
        count: 1,
        cost: { [Material.Wood]: 24 },
    });
    expect(read(BenchItem.RevolverCharcoalRounds)).toMatchObject({
        count: 6,
        cost: { [Material.Sulfur]: 8, [Material.Charcoal]: 1 },
    });
    expect(read(BenchItem.DoubleAction)).toMatchObject({
        cost: { [Material.Ember]: 60, [Material.Blackwood]: 32 },
        trades: "Revolver",
    });
    expect(read(BenchItem.HeartwoodRifle)).toMatchObject({
        cost: { [Material.Ember]: 304, [Material.Heartwood]: 64 },
        trades: "Blackwood rifle",
    });
    expect(read(BenchItem.RifleHeartCharcoalRounds)).toMatchObject({
        count: 3,
        cost: { [Material.Sulfur]: 8, [Material.HeartCharcoal]: 1 },
    });
    expect(read(BenchItem.MagazineRefit)).toMatchObject({
        cost: { [Material.Ember]: 183, [Material.Blackwood]: 48 },
        trades: "Straight-pull rifle",
    });
    expect(read(BenchItem.BlackwoodRevolver)).toMatchObject({
        cost: { [Material.Ember]: 123, [Material.Blackwood]: 48 },
        trades: "Double-action revolver",
    });
});

it("takes the gun a refit trades at once and keeps the refit at the table until a member takes it", async ({
    createTestWorld,
}) => {
    const { world, step, ada } = setUp(createTestWorld, 2, 5);
    const character = findCharacter(world, ada);
    if (!character) throw new Error("Ada has no character.");
    const authority = requireAuthority(world);
    //  The double action's 60 embers and its blackwood.
    addToPurse(authority, ada, 60);
    addItem(authority, character, { item: Material.Blackwood, count: 32 });
    addItem(authority, character, { item: WeaponId.Revolver, count: 1 });
    const refit = sendCommand(world, lanterns.commands.craft, {
        item: BenchItem.DoubleAction,
        count: 1,
    });
    step(Math.ceil(readTickRate(world) / 4));
    expect(await refit).toMatchObject({ status: CommandStatus.Accepted });
    expect(countItem(character, WeaponId.Revolver)).toBe(0);
    //  Done, it waits in READY, not in the bag.
    setUnixSeconds(world, readUnixSeconds(world) + 31);
    step();
    expect(countItem(character, WeaponId.DoubleActionRevolver)).toBe(0);
    takeTableReady(world, step);
    expect(countItem(character, WeaponId.DoubleActionRevolver)).toBe(1);
});
