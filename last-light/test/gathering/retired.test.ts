// @vitest-environment node
import { afterEach, expect } from "vitest";
import {
    createHeadlessGame,
    defineGame,
    editList,
    readTickRate,
    requireAuthority,
    spawn,
    stepSeconds,
    type HeadlessGame,
} from "@spawnite/engine/core";
import {
    addInventory,
    addItem,
    addStorage,
    countItem,
    InventoryTrait,
    LootTrait,
    moveStack,
    StorageTrait,
} from "@spawnite/engine/inventory";
import {
    packedLanternSave,
    PackedLanternTrait,
} from "../../src/lantern/packed";
import { spawnTestGroup } from "../group/fixtures";
import {
    captureWorldForTest,
    it,
    restoreWorldForTest,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import { resinItem } from "../../src/gathering/kinds";
import { dropRetiredFromEveryBag } from "../../src/gathering/retired";
import { groupSave } from "../../src/group/save";
import {
    cargoBagSave,
    readCargoBags,
    spawnCargoBag,
} from "../../src/pvp/cargo";
import { CargoBagTrait } from "../../src/pvp/traits";
import { openWorldRecord } from "../world/worldRecord";
import { game } from "../../src/game";
import { Material } from "../../src/gathering/resources";

//  Stone left the economy: a store a record kept with stone or a stone
//  facing in it, a bag, a storage such as a cargo bag, a packed home's
//  record or a stack on the ground, loses them within a second, and keeps
//  the rest.

it(
    "takes the stone and the stone facing out of a bag and a storage within a second, and leaves the rest",
    { timeout: 60_000 },
    ({ createTestWorld }) => {
        const made = createTestWorld({ plugins: game.plugins });
        const writer = requireAuthority(made.world);
        const bag = spawn(writer, { position: [0, 0, 0] });
        addInventory(writer, bag, 8);
        addItem(writer, bag, { item: "stone", count: 12 });
        addItem(writer, bag, { item: "stone-facing", count: 1 });
        addItem(writer, bag, { item: Material.Wood, count: 4 });
        const crate = spawn(writer, { position: [4, 0, 0] });
        addStorage(writer, crate, 3);
        const stacks = [
            { item: "stone", count: 5 },
            { item: Material.Ore, count: 2 },
            null,
        ];
        //  As a restore lays a record's stacks back.
        const slots = editList(writer, crate, StorageTrait.fields.stacks);
        for (const [slot, stack] of stacks.entries()) slots.set(slot, stack);
        made.step(1.1);
        expect(countItem(bag, "stone")).toBe(0);
        expect(countItem(bag, "stone-facing")).toBe(0);
        expect(countItem(bag, Material.Wood)).toBe(4);
        expect(crate.get(StorageTrait)?.stacks.slice(0, 3)).toEqual([
            null,
            { item: Material.Ore, count: 2 },
            null,
        ]);
    },
);

it(
    "takes the stone out of a packed home's record and off the ground within a second, and leaves the rest",
    { timeout: 60_000 },
    ({ createTestWorld }) => {
        const made = createTestWorld({ plugins: game.plugins });
        const writer = requireAuthority(made.world);
        const packed = spawn(writer, {
            position: [0, 0, 0],
            traits: [
                PackedLanternTrait({
                    group: spawnTestGroup(made.world),
                    outAtSeconds: 0,
                    stacks: [
                        { item: "stone", count: 10 },
                        { item: Material.Wood, count: 6 },
                    ],
                }),
            ],
        });
        const stone = spawn(writer, {
            position: [6, 0, 0],
            traits: [LootTrait({ item: "stone", count: 3 })],
        });
        const wood = spawn(writer, {
            position: [9, 0, 0],
            traits: [LootTrait({ item: Material.Wood, count: 3 })],
        });
        made.step(1.1);
        expect(packed.get(PackedLanternTrait)?.stacks).toEqual([
            { item: Material.Wood, count: 6 },
        ]);
        expect(stone.isAlive()).toBe(false);
        expect(wood.isAlive()).toBe(true);
    },
);

const worldGame = defineGame({
    name: "retired-world",
    start: "valley",
    plugins: game.plugins,
    worlds: true,
    worldSaves: {
        packedLanterns: packedLanternSave,
        groups: groupSave,
        cargoBags: cargoBagSave,
    },
});

const opened: HeadlessGame[] = [];
afterEach(() => {
    for (const each of opened.splice(0)) each.world.destroy();
});

/** A world of the game with `saved` loaded as its record, and a read of
 *  its record as a checkpoint takes it. */
async function openWorld(saved: unknown = null) {
    const room = await createHeadlessGame({
        scene: () => undefined,
        game: worldGame,
    });
    opened.push(room);
    setUnixSeconds(room.world, 1_800_000_000);
    const record = openWorldRecord(room.world, saved, { game: worldGame });
    return { ...room, leave: () => record.read() };
}

it("drops the stone from a packed home's record and a cargo bag's as the world's record loads, before any step, and keeps the rest in its slot", async () => {
    const first = await openWorld();
    const writer = requireAuthority(first.world);
    spawn(writer, {
        position: [0, 0, 0],
        traits: [
            PackedLanternTrait({
                group: spawnTestGroup(first.world),
                outAtSeconds: 0,
                stacks: [
                    { item: "stone", count: 10 },
                    { item: Material.Wood, count: 6 },
                ],
            }),
        ],
    });
    const bag = {
        owner: "ada",
        ownerName: "Ada",
        expiresAtSeconds: 1_800_000_000 + 3600,
        position: { x: 4, y: 0, z: 0 },
    };
    spawnCargoBag(writer, {
        ...bag,
        stacks: [
            { item: "stone", count: 5 },
            { item: Material.Wood, count: 3 },
        ],
    });
    spawnCargoBag(writer, {
        ...bag,
        position: { x: 8, y: 0, z: 0 },
        stacks: [{ item: "stone", count: 5 }, null],
    });
    const saved = first.leave();

    const next = await openWorld(saved);
    expect(
        next.world
            .query(PackedLanternTrait)
            .map((each) => each.get(PackedLanternTrait)?.stacks),
    ).toEqual([[{ item: Material.Wood, count: 6 }]]);
    expect(
        readCargoBags(next.world).map(
            (each) => each.get(CargoBagTrait)?.stacks,
        ),
    ).toEqual(
        expect.arrayContaining([
            [null, { item: Material.Wood, count: 3 }],
            [null, null],
        ]),
    );
    //  The bag that held stone alone goes at the first step, before the
    //  room's first welcome; the other opens with its wood.
    stepSeconds(next, 1 / readTickRate(next.world));
    expect(
        readCargoBags(next.world).map((each) => each.get(StorageTrait)?.stacks),
    ).toEqual([[null, { item: Material.Wood, count: 3 }]]);
});

it(
    "takes out each step what a whole pass over every bag takes out, while bags are made, written, moved and restored",
    { timeout: 60_000 },
    ({ createTestWorld }) => {
        const made = createTestWorld({ plugins: game.plugins });
        const writer = requireAuthority(made.world);
        const makeBag = (
            x: number,
            stacks: { item: string; count: number }[],
        ) => {
            const bag = spawn(writer, { position: [x, 0, 0] });
            addInventory(writer, bag, 6);
            for (const stack of stacks) addItem(writer, bag, stack);
            return bag;
        };
        const bags = [makeBag(0, [{ item: Material.Wood, count: 2 }])];
        const readBags = () =>
            JSON.stringify(
                bags.map((bag) => bag.get(InventoryTrait)?.stacks ?? null),
            );
        //  One step, and whether a whole pass after the step's own would
        //  still take something out.
        const isStale = () => {
            let isChanged = false;
            runAuthoritativeSystemForTest(made, (step) => {
                const before = readBags();
                dropRetiredFromEveryBag(step);
                isChanged ||= readBags() !== before;
            });
            return isChanged;
        };
        let checkpoint: ReturnType<typeof captureWorldForTest> | null = null;
        const moves: (() => void)[] = [
            //  A bag that joins holding resin, as a join's record lays it.
            () => bags.push(makeBag(2, [{ item: resinItem, count: 5 }])),
            () => addItem(writer, bags[0], { item: "stone", count: 3 }),
            () =>
                editList(writer, bags[1], InventoryTrait.fields.stacks).set(4, {
                    item: "stone-facing",
                    count: 1,
                }),
            //  Written before the checkpoint, taken out after it, and
            //  back with the restore.
            () => {
                addItem(writer, bags[0], { item: resinItem, count: 2 });
                checkpoint = captureWorldForTest(made.world);
            },
            () => {
                if (!checkpoint) throw new Error("No checkpoint was taken.");
                expect(
                    restoreWorldForTest(made.world, checkpoint).problems,
                ).toEqual([]);
            },
            () => moveStack(writer, bags[0], { from: 0, to: 5 }),
        ];
        const stale: number[] = [];
        for (const [index, move] of moves.entries()) {
            move();
            if (isStale()) stale.push(index);
            if (isStale()) stale.push(index);
        }
        expect(stale).toEqual([]);
        expect(countItem(bags[0], resinItem)).toBe(0);
    },
);
