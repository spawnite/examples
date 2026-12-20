// @vitest-environment node
import { expect, vi } from "vitest";
import { PieceTrait } from "@spawnite/engine/building";
import {
    readUnixSeconds,
    requireAuthority,
    setTrait,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import {
    LootTrait,
    StorageTrait,
    type ItemStack,
} from "@spawnite/engine/inventory";
import {
    it,
    runAuthoritativeSystemForTest,
    type CreateTestWorld,
} from "@spawnite/engine/testing";
import { Material as Resource } from "../../src/gathering/resources";
import { readChestStacks, setChestStacks } from "../../src/home/chest";
import {
    countSleepingPieces,
    DormantHomeTrait,
    foldPieces,
} from "../../src/home/dormant";
import {
    readKilnStacks,
    readPackedKilnStacks,
    setKilnStacks,
} from "../../src/home/kiln";
import { homePieces } from "../../src/home/kit";
import { readPieceCentre } from "../../src/home/layout";
import {
    findFacingRow,
    HomePiece,
    Material,
    readPieceFacing,
} from "../../src/home/pieces";
import { KilnInput, KilnRecordTrait, KilnTrait } from "../../src/home/traits";
import {
    findPackedLantern,
    PackedLanternTrait,
} from "../../src/lantern/packed";
import { freeSpotReserve } from "../../src/lantern/packOrder";
import * as lanternLights from "../../src/lantern/lantern";
import { packHome, PackTrigger } from "../../src/lantern/pack";
import { listFreeSpots, packForRoom } from "../../src/lantern/roomPack";
import { LanternPieceTrait, listLanternPieces } from "../../src/lantern/save";
import { readTestGroup } from "../group/fixtures";
import { groundY, makeSite, start, type Site } from "../home/site";
import { fillKept, standHome, standTorches } from "./roomPackFixtures";

//  A built home packs for room as whole as any pack: a home of 150
//  pieces, standing or asleep, with a full chest and a loaded kiln, goes
//  into its lantern in the planting's one step, every piece's materials
//  and every item with it.

vi.hoisted(() => {
    vi.stubEnv("SCENE_GAME_MAP", "valley");
});

/** Each item's count across `stacks`. */
function countAll(stacks: readonly (ItemStack | null)[]) {
    const counts: Record<string, number> = {};
    for (const stack of stacks)
        if (stack) counts[stack.item] = (counts[stack.item] ?? 0) + stack.count;
    return counts;
}

/** Stands `piece` of `lantern`'s home at `cell`, as a saved home stands. */
function standPiece(
    made: Pick<Site, "world">,
    lantern: Entity,
    piece: HomePiece,
    cell: [number, number, number],
) {
    const [x, y, z] = cell;
    return spawn(requireAuthority(made.world), homePieces[piece], {
        position: readPieceCentre({ piece, cell, quarterTurns: 0 }),
        traits: [
            PieceTrait({
                piece,
                x,
                y,
                z,
                quarterTurns: 0,
                variant: "",
                placedBy: "",
                isStored: false,
                storedBy: "",
            }),
            LanternPieceTrait({ lantern }),
        ],
    });
}

/** Stands an absent home of 150 pieces, 148 torches, a chest with every
 *  slot full and a kiln with a burn under way, on a valley short of room,
 *  folds it asleep where `isAsleep` says, and packs for room in one step.
 *  Answers what the packed lantern holds and what the home held. */
function packBuiltHome(createTestWorld: CreateTestWorld, isAsleep: boolean) {
    const made = makeSite(createTestWorld, { level: 1 });
    const [spot] = listFreeSpots(made.world);
    const home = standHome(made, spot, 0, { awaySeconds: 7_200, level: 12 });
    const group = readTestGroup(home);
    const base = [
        Math.round(spot.x / 2) - 4,
        Math.round(groundY / 0.5),
        Math.round(spot.z / 2) - 6,
    ] as const;
    const chest = standPiece(made, home, HomePiece.Chest, [
        base[0],
        base[1],
        base[2],
    ]);
    const kiln = standPiece(made, home, HomePiece.Kiln, [
        base[0] + 4,
        base[1],
        base[2],
    ]);
    standTorches(made, home, spot, 148);
    made.step();
    runAuthoritativeSystemForTest(made, (system) => {
        const slots = chest.get(StorageTrait)?.slots ?? 0;
        setChestStacks(
            system,
            chest,
            Array.from({ length: slots }, (_, slot) => ({
                item: slot % 2 === 0 ? Resource.Ore : Material.Blackwood,
                count: 20 + slot,
            })),
        );
        //  Off a batch's edge, so the step's second settles the same.
        const burn = {
            queue: [KilnInput.Wood, KilnInput.Ore, KilnInput.Wood],
            startedAtSeconds: start - 25,
            laneOffsetsSeconds: [],
        };
        setTrait(system, kiln, KilnTrait, burn);
        setTrait(system, kiln, KilnRecordTrait, {
            ...burn,
            stacks: [],
            heldAtSeconds: 0,
        });
        setKilnStacks(system, kiln, [{ item: Material.Iron, count: 4 }]);
    });
    fillKept(made, freeSpotReserve - 1);
    const pieces = listLanternPieces(made.world, home);
    expect(pieces).toHaveLength(150);
    //  What the home holds: each piece's price and every item in it, the
    //  kiln's burn settled at the pack's second.
    const held = runAuthoritativeSystemForTest(made, (system) => {
        const stacks: ItemStack[] = [];
        for (const piece of pieces) {
            const placed = piece.get(PieceTrait)!;
            const row = findFacingRow(
                placed.piece as HomePiece,
                readPieceFacing(placed.variant),
            );
            for (const [item, count] of Object.entries(row?.cost ?? {}))
                if (count) stacks.push({ item, count });
        }
        for (const stack of readChestStacks(chest) ?? [])
            if (stack) stacks.push(stack);
        for (const stack of readPackedKilnStacks({
            record: kiln.get(KilnTrait)!,
            stacks: readKilnStacks(kiln),
            nowSeconds: readUnixSeconds(system) + 1 / 60,
        }))
            if (stack) stacks.push(stack);
        if (isAsleep)
            foldPieces(
                system,
                made.world,
                home,
                pieces,
                readUnixSeconds(system),
            );
        return countAll(stacks);
    });
    if (isAsleep) expect(countSleepingPieces(made.world)).toBe(150);
    const pass = runAuthoritativeSystemForTest(made, (system) =>
        packForRoom(system),
    );
    expect(pass).toMatchObject({ packed: home, free: freeSpotReserve });
    //  Nothing of the home is left, standing or asleep, and nothing fell.
    expect(home.isAlive()).toBe(false);
    expect(listLanternPieces(made.world, home)).toHaveLength(0);
    expect(
        made.world
            .query(LanternPieceTrait)
            .filter((piece) => piece.get(LanternPieceTrait)?.lantern === home),
    ).toHaveLength(0);
    expect(made.world.query(DormantHomeTrait)).toHaveLength(0);
    expect(made.world.query(LootTrait)).toHaveLength(0);
    const packed = findPackedLantern(made.world, group);
    return {
        held,
        packed: countAll(packed?.get(PackedLanternTrait)?.stacks ?? []),
    };
}

it("packs for room a standing home of 150 pieces with a full chest and a loaded kiln, every piece's materials and every item with it, in one step", ({
    createTestWorld,
}) => {
    const { held, packed } = packBuiltHome(createTestWorld, false);
    expect(held[Resource.Ore]).toBeGreaterThan(0);
    expect(held[Material.Iron]).toBe(4);
    expect(packed).toEqual(held);
});

it("packs for room a sleeping home of the same size into the same lantern", ({
    createTestWorld,
}) => {
    const standing = packBuiltHome(createTestWorld, false);
    const asleep = packBuiltHome(createTestWorld, true);
    expect(asleep.packed).toEqual(asleep.held);
    expect(asleep.packed).toEqual(standing.packed);
});

it("reads the world's lanterns once to pack a home, however many of its pieces stand by its post", ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 1 });
    const [spot] = listFreeSpots(made.world);
    const home = standHome(made, spot, 0, { awaySeconds: 7_200, pieces: 30 });
    //  Two pieces of its land the pack finds by its light, with no link.
    const unlinked = [-1, 1].map((east) => {
        const cell = [
            Math.round(spot.x / 2) + east,
            Math.round(groundY / 0.5),
            Math.round(spot.z / 2) + 4,
        ] as const;
        return spawn(
            requireAuthority(made.world),
            homePieces[HomePiece.Torch],
            {
                position: readPieceCentre({
                    piece: HomePiece.Torch,
                    cell,
                    quarterTurns: 0,
                }),
                traits: [
                    PieceTrait({
                        piece: HomePiece.Torch,
                        x: cell[0],
                        y: cell[1],
                        z: cell[2],
                        quarterTurns: 0,
                        variant: "",
                        placedBy: "",
                        isStored: false,
                        storedBy: "",
                    }),
                ],
            },
        );
    });
    fillKept(made, freeSpotReserve - 1);
    const reads = vi.spyOn(lanternLights, "readLanternLights");
    let count = 0;
    const packed = runAuthoritativeSystemForTest(made, (system) => {
        const before = reads.mock.calls.length;
        const done = packHome(system, home, PackTrigger.Room);
        count = reads.mock.calls.length - before;
        return done;
    });
    reads.mockRestore();
    expect(packed).toHaveProperty("packed");
    expect(listLanternPieces(made.world, home)).toHaveLength(0);
    expect(unlinked.map((piece) => piece.isAlive())).toEqual([false, false]);
    expect(count).toBeLessThanOrEqual(1);
});
