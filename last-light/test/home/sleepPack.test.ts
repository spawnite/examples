// @vitest-environment node
import { expect } from "vitest";
import { PieceTrait } from "@spawnite/engine/building";
import {
    readPlayerId,
    requireAuthority,
    setTrait,
    spawn,
    transact,
} from "@spawnite/engine/core";
import { LootTrait, type ItemStack } from "@spawnite/engine/inventory";
import {
    it,
    runAuthoritativeSystemForTest,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { Material as Resource } from "../../src/gathering/resources";
import { readChestStacks, setChestStacks } from "../../src/home/chest";
import {
    answerRequest,
    leaveGroup,
    joinGroup,
    readRoster,
    requestToJoin,
} from "../../src/group/membership";
import { GroupTrait } from "../../src/group/group";
import { setDoorOpen } from "../../src/home/doors";
import { homePieces } from "../../src/home/kit";
import { setKilnStacks } from "../../src/home/kiln";
import { readPieceCentre } from "../../src/home/layout";
import {
    KilnInput,
    KilnRecordTrait,
    KilnTrait,
    TableRecordTrait,
} from "../../src/home/traits";
import { restoreTable } from "../../src/home/tableWork";
import { readPurse } from "../../src/gathering/purse";
import { LanternTrait } from "../../src/lantern/lantern";
import {
    countSleepingPieces,
    DormantHomeTrait,
    foldPieces,
    standPieces,
} from "../../src/home/dormant";
import {
    Facing,
    findFacingRow,
    HomePiece,
    Material,
} from "../../src/home/pieces";
import { LanternPieceTrait } from "../../src/lantern/save";
import { packHome, PackTrigger } from "../../src/lantern/pack";
import {
    findPackedLantern,
    PackedLanternTrait,
} from "../../src/lantern/packed";
import { readTestGroup, spawnTestLantern } from "../group/fixtures";
import { at, blockCell, makeSite, mustPlace, start } from "./site";

//  A home packed asleep, half woken or standing gives the same packed
//  lantern: every piece's materials and every chest's items, with no
//  linked piece and no sleeping record left behind.

/** Each item's count across `stacks`. */
function countAll(stacks: readonly (ItemStack | null)[]) {
    const counts: Record<string, number> = {};
    for (const stack of stacks)
        if (stack) counts[stack.item] = (counts[stack.item] ?? 0) + stack.count;
    return counts;
}

/** Stands a floor, a blackwood wall, a stocked chest and a torch on a
 *  fresh site, folds the last `asleep` of them, and packs the home in
 *  the same system, so no wake runs between. Answers what the packed
 *  lantern holds. */
async function packWith(createTestWorld: CreateTestWorld, asleep: number) {
    const made = makeSite(createTestWorld, { level: 11 });
    const pieces = [
        await mustPlace(made, HomePiece.Floor, blockCell(0, 0)),
        await mustPlace(made, HomePiece.Wall, at(78, 0, 72), {
            facing: Facing.Blackwood,
        }),
        await mustPlace(made, HomePiece.Torch, at(76, 0, 73)),
        await mustPlace(made, HomePiece.Chest, at(74, 0, 72)),
    ];
    made.step();
    setChestStacks(requireAuthority(made.world), pieces[3], [
        { item: Resource.Ore, count: 40 },
        null,
        { item: Material.Blackwood, count: 3 },
    ]);
    made.step();
    const group = readTestGroup(made.lantern);
    runAuthoritativeSystemForTest(made, (system) => {
        const sleepers = pieces.slice(pieces.length - asleep);
        if (sleepers.length > 0)
            foldPieces(system, made.world, made.lantern, sleepers, start);
        expect(countSleepingPieces(made.world)).toBe(asleep);
        expect(
            packHome(
                system,
                made.lantern,
                PackTrigger.Left,
                readPlayerId(made.player),
            ),
        ).toHaveProperty("packed");
    });
    made.step();
    //  Nothing of the home is left, standing or asleep.
    expect(made.world.query(LootTrait)).toHaveLength(0);
    expect(made.world.query(LanternPieceTrait)).toHaveLength(0);
    expect(made.world.query(PieceTrait)).toHaveLength(0);
    expect(made.world.query(DormantHomeTrait)).toHaveLength(0);
    const packed = findPackedLantern(made.world, group);
    return countAll(packed?.get(PackedLanternTrait)?.stacks ?? []);
}

it("packs a home asleep, half woken or standing into the same lantern, its chest's items with it", async ({
    createTestWorld,
}) => {
    const standing = await packWith(createTestWorld, 0);
    const wallRefund =
        findFacingRow(HomePiece.Wall, Facing.Blackwood)?.cost[
            Material.Blackwood
        ] ?? 0;
    expect(wallRefund).toBeGreaterThan(0);
    expect(standing).toMatchObject({
        [Resource.Ore]: 40,
        //  The three stored in the chest plus the wall's full price.
        [Material.Blackwood]: 3 + wallRefund,
    });
    expect(await packWith(createTestWorld, 2)).toEqual(standing);
    expect(await packWith(createTestWorld, 4)).toEqual(standing);
});

/** A saved home's furniture, including open leaves and burning kilns. */
function packFurniture(createTestWorld: CreateTestWorld, asleep: number) {
    const made = makeSite(createTestWorld);
    const writer = requireAuthority(made.world);
    const pieces = [
        HomePiece.Door,
        HomePiece.Gate,
        HomePiece.Kiln,
        HomePiece.LargeKiln,
        HomePiece.Chest,
    ].map((piece, index) => {
        const cell = at(78 + index * 4, 0, 76);
        const [x, y, z] = cell;
        return spawn(writer, homePieces[piece], {
            position: readPieceCentre({ piece, cell, quarterTurns: 0 }),
            traits: [
                PieceTrait({
                    piece,
                    x,
                    y,
                    z,
                    quarterTurns: 0,
                    variant: Facing.Wood,
                    placedBy: readPlayerId(made.player),
                    isStored: false,
                    storedBy: "",
                }),
                LanternPieceTrait({ lantern: made.lantern }),
            ],
        });
    });
    made.step();
    runAuthoritativeSystemForTest(made, (system) => {
        for (const door of pieces.slice(0, 2)) setDoorOpen(system, door, true);
        for (const kiln of pieces.slice(2, 4)) {
            const burn = {
                queue: [KilnInput.Wood, KilnInput.Ore, KilnInput.Wood],
                startedAtSeconds: start - 20,
                laneOffsetsSeconds: [],
            };
            setTrait(system, kiln, KilnTrait, burn);
            setTrait(system, kiln, KilnRecordTrait, {
                ...burn,
                stacks: [],
                heldAtSeconds: 0,
            });
            setKilnStacks(system, kiln, [{ item: Material.Iron, count: 4 }]);
        }
        setChestStacks(system, pieces[4], [
            { item: Resource.Ore, count: 40 },
            { item: "rifle", count: 1, data: { rounds: 3 } },
        ]);
        setTrait(system, made.lantern, LanternTrait, {
            emptyAtSeconds: start - 1,
        });
        if (asleep > 0)
            foldPieces(
                system,
                made.world,
                made.lantern,
                pieces.slice(0, asleep),
                start,
            );
        expect(
            packHome(system, made.lantern, PackTrigger.ByHand),
        ).toHaveProperty("packed");
    });
    made.step();
    expect(made.world.query(LootTrait)).toHaveLength(0);
    expect(made.world.query(DormantHomeTrait)).toHaveLength(0);
    expect(made.world.query(PieceTrait)).toHaveLength(0);
    const [packed] = made.world.query(PackedLanternTrait);
    expect(packed.get(PackedLanternTrait)!.stacks).toContainEqual({
        item: "rifle",
        count: 1,
        data: { rounds: 3 },
    });
    return countAll(packed.get(PackedLanternTrait)!.stacks);
}

it("packs open leaves and burning kilns without restoring them", ({
    createTestWorld,
}) => {
    const standing = packFurniture(createTestWorld, 0);
    expect(standing[Resource.Ore]).toBeGreaterThanOrEqual(40);
    expect(packFurniture(createTestWorld, 2)).toEqual(standing);
    expect(packFurniture(createTestWorld, 5)).toEqual(standing);
});

it("wakes the only copy of a chest's stock after the loot drain", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const chest = await mustPlace(made, HomePiece.Chest, at(74, 0, 72));
    const writer = requireAuthority(made.world);
    const ore = { item: Resource.Ore, count: 17 };
    setChestStacks(writer, chest, [ore]);
    const record = foldPieces(writer, made.world, made.lantern, [chest], start);
    const returned = standPieces(writer, made.world, record, [0]);
    made.step();

    expect(returned.stood).toHaveLength(1);
    expect(readChestStacks(returned.stood[0])?.filter(Boolean)).toEqual([ore]);
    expect(made.world.query(LootTrait)).toHaveLength(0);
});

it("keeps the original chest's stock when a fold is refused", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const chest = await mustPlace(made, HomePiece.Chest, at(74, 0, 72));
    const writer = requireAuthority(made.world);
    const ore = { item: Resource.Ore, count: 17 };
    setChestStacks(writer, chest, [ore]);
    const refusal = new Error("Test refuses the fold after it transfers stock");

    expect(
        transact(writer, () => {
            foldPieces(writer, made.world, made.lantern, [chest], start);
            throw refusal;
        }),
    ).toMatchObject({ isApplied: false, error: refusal });
    made.step();

    expect(chest.isAlive()).toBe(true);
    expect(readChestStacks(chest)?.filter(Boolean)).toEqual([ore]);
    expect(made.world.query(DormantHomeTrait)).toHaveLength(0);
    expect(made.world.query(LootTrait)).toHaveLength(0);
});

it.for([
    { name: "truncated", edit: () => [0] },
    {
        name: "zero collider scale",
        edit: (pose: readonly number[]) =>
            pose.map((value, index) => (index === 7 ? 0 : value)),
    },
    {
        name: "wrong slot",
        edit: (pose: readonly number[]) =>
            pose.map((value, index) => (index === 0 ? value + 2 : value)),
    },
    {
        name: "wrong level",
        edit: (pose: readonly number[]) =>
            pose.map((value, index) => (index === 1 ? value + 1 : value)),
    },
    {
        name: "zero rotation",
        edit: (pose: readonly number[]) =>
            pose.map((value, index) => (index === 6 ? 0 : value)),
    },
])(
    "refuses a pack with a $name pose without writing the record",
    async ({ edit }, { createTestWorld }) => {
        const made = makeSite(createTestWorld);
        const piece = await mustPlace(made, HomePiece.Torch, at(76, 0, 73));
        runAuthoritativeSystemForTest(made, (system) => {
            const dormant = foldPieces(
                system,
                made.world,
                made.lantern,
                [piece],
                start,
            );
            const held = dormant.get(DormantHomeTrait)!;
            setTrait(system, dormant, DormantHomeTrait, {
                ...held,
                waits: [...held.waits],
                pieces: [
                    { ...held.pieces[0], pose: edit(held.pieces[0].pose) },
                ],
            });
            const before = JSON.stringify(dormant.get(DormantHomeTrait));
            expect(packHome(system, made.lantern, PackTrigger.Left)).toEqual({
                refusal: "unreadable-home",
            });
            expect(JSON.stringify(dormant.get(DormantHomeTrait))).toBe(before);
            expect(made.lantern.isAlive()).toBe(true);
            expect(made.world.query(PackedLanternTrait)).toHaveLength(0);
        });
    },
);

it("keeps the unreadable home with its last member while a readable neighbour packs", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const piece = await mustPlace(made, HomePiece.Torch, at(76, 0, 73));
    const other = spawnTestLantern(made.world, {
        position: [100, 0, 100],
        planter: "bo",
        emptyAtSeconds: start - 10,
    });
    const otherGroup = readTestGroup(other);
    const group = readTestGroup(made.lantern);
    const member = readPlayerId(made.player);
    runAuthoritativeSystemForTest(made, (system) => {
        const dormant = foldPieces(
            system,
            made.world,
            made.lantern,
            [piece],
            start,
        );
        const saved = dormant.get(DormantHomeTrait)!;
        setTrait(system, dormant, DormantHomeTrait, {
            ...saved,
            waits: [...saved.waits],
            pieces: [{ ...saved.pieces[0], pose: [0] }],
        });
        const otherPiece = spawn(system, homePieces[HomePiece.Torch], {
            position: readPieceCentre({
                piece: HomePiece.Torch,
                cell: [50, 0, 50],
                quarterTurns: 0,
            }),
            traits: [
                PieceTrait({
                    piece: HomePiece.Torch,
                    x: 50,
                    y: 0,
                    z: 50,
                    quarterTurns: 0,
                    variant: "",
                    placedBy: "bo",
                    isStored: false,
                    storedBy: "",
                }),
                LanternPieceTrait({ lantern: other }),
            ],
        });
        foldPieces(system, made.world, other, [otherPiece], start);
        const before = JSON.stringify(dormant.get(DormantHomeTrait));
        expect(packHome(system, made.lantern, PackTrigger.Left)).toEqual({
            refusal: "unreadable-home",
        });
        const joiner = { player: member, name: "Ada" };
        expect(requestToJoin(system, otherGroup, joiner, start)).toBeNull();
        expect(
            answerRequest(
                system,
                otherGroup,
                "bo",
                {
                    at: 0,
                    revision: readRoster(otherGroup).revision,
                    isYes: true,
                },
                start,
            ),
        ).toBe("joiner-home-unreadable");
        expect(packHome(system, other, PackTrigger.Dry)).toHaveProperty(
            "packed",
        );
        expect(leaveGroup(system, group, member, { by: member }, start)).toBe(
            "unreadable-home",
        );
        expect(
            joinGroup(
                system,
                otherGroup,
                { player: member, name: "Ada" },
                start,
            ),
        ).toBe("unreadable-home");
        expect(group.get(GroupTrait)?.members).toEqual([member]);
        expect(JSON.stringify(dormant.get(DormantHomeTrait))).toBe(before);
        expect(made.lantern.isAlive()).toBe(true);
    });
});

/** A loaded crafting table, standing or asleep, packed: what stood ready
 *  and its unfinished order's inputs go into the packed lantern, and the
 *  order's embers back to whoever placed it. Answers the packed counts and
 *  the embers Ada's purse gained. */
function packTable(createTestWorld: CreateTestWorld, isAsleep: boolean) {
    const made = makeSite(createTestWorld);
    const writer = requireAuthority(made.world);
    const piece = HomePiece.CraftingTable;
    const cell = at(78, 0, 76);
    const table = spawn(writer, homePieces[piece], {
        position: readPieceCentre({ piece, cell, quarterTurns: 0 }),
        traits: [
            PieceTrait({
                piece,
                x: cell[0],
                y: cell[1],
                z: cell[2],
                quarterTurns: 0,
                variant: Facing.Wood,
                placedBy: readPlayerId(made.player),
                isStored: false,
                storedBy: "",
            }),
            LanternPieceTrait({ lantern: made.lantern }),
        ],
    });
    made.step();
    const purse = readPurse(made.player);
    runAuthoritativeSystemForTest(made, (system) => {
        setTrait(system, table, TableRecordTrait, {
            stacks: [],
            orders: [
                {
                    id: 1,
                    item: "revolver-charcoal-rounds",
                    count: 2,
                    made: 6,
                    placedBy: readPlayerId(made.player),
                    //  Its first batch not done by the pack.
                    startedAtSeconds: start,
                    cost: { charcoal: 1, sulfur: 1, ember: 3 },
                    carried: 0,
                    traded: null,
                },
            ],
            nextId: 2,
            heldAtSeconds: 0,
        });
        restoreTable(
            system,
            table,
            [{ item: "revolver-charcoal-rounds", count: 6 }],
            start,
        );
        setTrait(system, made.lantern, LanternTrait, {
            emptyAtSeconds: start - 1,
        });
        if (isAsleep)
            foldPieces(system, made.world, made.lantern, [table], start);
        expect(
            packHome(system, made.lantern, PackTrigger.ByHand),
        ).toHaveProperty("packed");
    });
    made.step();
    expect(made.world.query(LootTrait)).toHaveLength(0);
    expect(made.world.query(PieceTrait)).toHaveLength(0);
    const [packed] = made.world.query(PackedLanternTrait);
    return {
        packed: countAll(packed.get(PackedLanternTrait)!.stacks),
        embers: readPurse(made.player) - purse,
    };
}

it("packs a loaded crafting table, standing or asleep, alike: READY and the unfinished inputs in the lantern, the embers to whoever ordered", ({
    createTestWorld,
}) => {
    const standing = packTable(createTestWorld, false);
    expect(standing.packed).toMatchObject({
        "revolver-charcoal-rounds": 6,
        charcoal: 2,
        sulfur: 2,
    });
    expect(standing.embers).toBe(6);
    expect(packTable(createTestWorld, true)).toEqual(standing);
});
