// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    createHeadlessGame,
    InteractTrait,
    readGameSecondsAfter,
    requireAuthority,
    stepSeconds,
    TransformTrait,
    type HeadlessGame,
} from "@spawnite/engine/core";
import { setUnixSeconds } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { openWorldRecord } from "../world/worldRecord";
import {
    emberCoalSeconds,
    EmberCoalTrait,
    readEmberCoals,
    spawnEmberCoal,
} from "../../src/deep/coal";
import { EmberCoalPendingTrait } from "../../src/deep/traits";

//  An ember coal in the world's own record: one session reads it, and the
//  next world loads it, as a restart does, so a restart neither loses a
//  coal nor doubles one, and one whose fifteen minutes ran out while the
//  room was closed is gone.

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

it("brings an ember coal back once after a restart, at its spot with its ember and its expiry", async () => {
    const first = await openWorld(start);
    spawnEmberCoal(requireAuthority(first.world), {
        position: { x: 40, y: 1.5, z: -12 },
        count: 13,
        expiresAtSeconds: start + emberCoalSeconds,
    });
    const saved = first.leave();
    //  The world's record keeps it, one record a coal.
    expect(JSON.stringify(saved)).toContain("game.emberCoals");

    //  Ten minutes later: inside the fifteen.
    const next = await openWorld(start + 600, saved);
    stepSeconds(next, 0.1);
    const coals = readEmberCoals(next.world);
    expect(coals).toHaveLength(1);
    const [coal] = coals;
    expect(coal.get(EmberCoalTrait)).toEqual({
        count: 13,
        expiresAtSeconds: start + emberCoalSeconds,
    });
    const at = coal.get(TransformTrait)?.position;
    expect([at?.x, at?.y, at?.z]).toEqual([40, 1.5, -12]);
    //  The prefab's press comes back with it, so E takes it.
    expect(coal.get(InteractTrait)?.prompt).toBe("Take the ember");

    //  A second restart keeps the one coal, never two.
    const third = await openWorld(start + 700, next.leave());
    stepSeconds(third, 0.1);
    expect(readEmberCoals(third.world)).toHaveLength(1);
});

it("finds a coal whose fifteen minutes ended while the room was closed gone", async () => {
    const first = await openWorld(start);
    spawnEmberCoal(requireAuthority(first.world), {
        position: { x: 0, y: 0, z: 0 },
        count: 5,
        expiresAtSeconds: start + emberCoalSeconds,
    });
    const next = await openWorld(start + emberCoalSeconds + 1, first.leave());
    stepSeconds(next, 0.1);
    expect(readEmberCoals(next.world)).toHaveLength(0);
    //  And the world's next record keeps none.
    const third = await openWorld(start + emberCoalSeconds + 2, next.leave());
    stepSeconds(third, 0.1);
    expect(readEmberCoals(third.world)).toHaveLength(0);
});

it("brings a coal laid while its shade's body unravelled back once, standing, since the restart took the body away", async () => {
    const first = await openWorld(start);
    const laid = spawnEmberCoal(requireAuthority(first.world), {
        position: { x: 8, y: 0, z: 3 },
        count: 3,
        expiresAtSeconds: start + emberCoalSeconds,
        standsAtSeconds: readGameSecondsAfter(first.world, 60),
    });
    expect(laid.has(EmberCoalPendingTrait)).toBe(true);
    expect(laid.has(InteractTrait)).toBe(false);

    const next = await openWorld(start + 30, first.leave());
    stepSeconds(next, 0.1);
    const coals = readEmberCoals(next.world);
    expect(coals).toHaveLength(1);
    const [coal] = coals;
    expect(coal.get(EmberCoalTrait)?.count).toBe(3);
    expect(coal.has(EmberCoalPendingTrait)).toBe(false);
    expect(coal.get(InteractTrait)?.prompt).toBe("Take the ember");

    const third = await openWorld(start + 60, next.leave());
    stepSeconds(third, 0.1);
    expect(readEmberCoals(third.world)).toHaveLength(1);
});
