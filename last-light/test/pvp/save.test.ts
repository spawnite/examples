// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    createHeadlessGame,
    InteractTrait,
    requireAuthority,
    spawn,
    stepSeconds,
    TransformTrait,
    type HeadlessGame,
} from "@spawnite/engine/core";
import { setUnixSeconds } from "@spawnite/engine/testing";
import {
    InventoryTrait,
    StorageTrait,
    transferStack,
} from "@spawnite/engine/inventory";
import { game } from "../../src/game";
import { openWorldRecord } from "../world/worldRecord";
import { Material } from "../../src/gathering/resources";
import { readCargoBags, spawnCargoBag } from "../../src/pvp/cargo";
import { CargoBagTrait } from "../../src/pvp/traits";

//  A cargo bag in the world's own record: one session reads it, and the
//  next world loads it, as a restart does, so a restart neither loses a bag
//  nor doubles one, and one whose ten minutes ran out while the room was
//  closed is gone.

const start = 1_800_000_000;
const games: HeadlessGame[] = [];
afterEach(() => {
    for (const each of games.splice(0)) each.world.destroy();
});

/** A world of the game at `nowSeconds` with `world` loaded as its
 *  record, and a read of its record as a checkpoint takes it. */
async function openWorld(nowSeconds: number, world: unknown = null) {
    const room = await createHeadlessGame({ scene: () => undefined, game });
    games.push(room);
    setUnixSeconds(room.world, nowSeconds);
    const record = openWorldRecord(room.world, world);
    return { ...room, leave: () => record.read() };
}

const stacks = [
    { item: Material.Sulfur, count: 12 },
    null,
    { item: Material.Ember, count: 3 },
];

it("brings a cargo bag back once after a restart, at its spot with its stacks and its expiry", async () => {
    const first = await openWorld(start);
    spawnCargoBag(requireAuthority(first.world), {
        position: { x: 40, y: 1.5, z: -12 },
        owner: "ada",
        ownerName: "Ada",
        expiresAtSeconds: start + 600,
        stacks,
    });
    const saved = first.leave();
    //  The world's record keeps it, one record a bag.
    expect(JSON.stringify(saved)).toContain("game.cargoBags");

    //  Five minutes later: inside the ten.
    const next = await openWorld(start + 300, saved);
    stepSeconds(next, 0.1);
    const bags = readCargoBags(next.world);
    expect(bags).toHaveLength(1);
    const [bag] = bags;
    expect(bag.get(CargoBagTrait)).toEqual({
        owner: "ada",
        ownerName: "Ada",
        expiresAtSeconds: start + 600,
        stacks,
        ownerOnly: false,
    });
    const at = bag.get(TransformTrait)?.position;
    expect([at?.x, at?.y, at?.z]).toEqual([40, 1.5, -12]);
    //  The prefab's press comes back with it, so E opens it.
    expect(bag.get(InteractTrait)?.prompt).toBe("Open the cargo bag");

    //  A second restart keeps the one bag, never two.
    const third = await openWorld(start + 400, next.leave());
    stepSeconds(third, 0.1);
    expect(readCargoBags(third.world)).toHaveLength(1);
});

it("finds a bag whose ten minutes ended while the room was closed gone", async () => {
    const first = await openWorld(start);
    spawnCargoBag(requireAuthority(first.world), {
        position: { x: 0, y: 0, z: 0 },
        owner: "ada",
        ownerName: "Ada",
        expiresAtSeconds: start + 600,
        stacks,
    });
    const next = await openWorld(start + 601, first.leave());
    stepSeconds(next, 0.1);
    expect(readCargoBags(next.world)).toHaveLength(0);
    //  And the world's next record keeps none.
    const third = await openWorld(start + 602, next.leave());
    stepSeconds(third, 0.1);
    expect(readCargoBags(third.world)).toHaveLength(0);
});

it("keeps what is left of a cargo bag a player took from across a restart, in the bag's own record", async () => {
    const first = await openWorld(start);
    const bag = spawnCargoBag(requireAuthority(first.world), {
        position: { x: 40, y: 1.5, z: -12 },
        owner: "ada",
        ownerName: "Ada",
        expiresAtSeconds: start + 600,
        stacks,
    });
    stepSeconds(first, 0.1);
    expect(bag.get(StorageTrait)?.stacks).toEqual(stacks);
    expect(bag.get(StorageTrait)?.takeOnly).toBe(true);
    const holder = spawn(requireAuthority(first.world), {
        traits: [InventoryTrait({ stacks: [null] })],
    });
    transferStack(requireAuthority(first.world), bag, {
        slot: 0,
        target: holder,
        count: 5,
    });
    stepSeconds(first, 0.1);

    const next = await openWorld(start + 60, first.leave());
    stepSeconds(next, 0.1);
    const [restored] = readCargoBags(next.world);
    const left = [
        { item: Material.Sulfur, count: 7 },
        null,
        { item: Material.Ember, count: 3 },
    ];
    expect(restored?.get(CargoBagTrait)).toEqual({
        owner: "ada",
        ownerName: "Ada",
        expiresAtSeconds: start + 600,
        stacks: left,
        ownerOnly: false,
    });
    expect(restored?.get(StorageTrait)?.stacks).toEqual(left);
});

it("keeps ownerOnly on a saved cargo bag across a restart", async () => {
    const first = await openWorld(start);
    spawnCargoBag(requireAuthority(first.world), {
        position: { x: 10, y: 0, z: 5 },
        owner: "ada",
        ownerName: "Ada",
        expiresAtSeconds: start + 600,
        stacks,
        ownerOnly: true,
    });
    const saved = first.leave();
    const next = await openWorld(start + 60, saved);
    stepSeconds(next, 0.1);
    const [restored] = readCargoBags(next.world);
    expect(restored?.get(CargoBagTrait)?.ownerOnly).toBe(true);
});
