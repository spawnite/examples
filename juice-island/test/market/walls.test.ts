// @vitest-environment node
import { expect, it } from "vitest";
import { loadMap, mountHeadlessScene } from "@spawnite/engine";
import {
    ColliderTrait,
    createGameWorld,
    findEntity,
    readTrait,
    requireAuthority,
    setTrait,
    stepWorld,
    TransformTrait,
} from "@spawnite/engine/core";
import {
    settleHeadlessScene,
    setWorldRole,
    WorldRole,
} from "@spawnite/engine/testing";
import { compostAnchor } from "../../src/market/grove/anchors";
import { marketSpots } from "../../src/market/layout";
import { MarketTrait } from "../../src/market/market";
import { marketQuery } from "../../src/market/records";
import { homeWalls, openWalls } from "../../src/market/shore";
import { standFoot } from "../../src/market/stand/anchors";
import { default as scene, game } from "../../src/scenes/IslandScene";

type Place = readonly [x: number, z: number];

it("opens the room's fence with the purchase and gives each new fixture a body", async () => {
    await loadMap("island");
    const world = createGameWorld(game, { alone: false });
    setWorldRole(world, WorldRole.Room);
    const mounted = await mountHeadlessScene(scene, world);
    const build = async (built: number) => {
        await settleHeadlessScene(mounted, () => {
            const ledger = findEntity(world, marketQuery);
            if (!ledger) throw new Error("The market has no ledger.");
            setTrait(requireAuthority(world), ledger, MarketTrait, {
                built,
                compost: true,
            });
        });
    };
    const isSolid = ([x, z]: Place) =>
        world.query(TransformTrait).some((entity) => {
            const at = readTrait(entity, TransformTrait)?.position;
            return (
                !!at &&
                !!readTrait(entity, ColliderTrait) &&
                Math.abs(at.x - x) < 0.01 &&
                Math.abs(at.z - z) < 0.01
            );
        });
    const barrel: Place = [compostAnchor[0], compostAnchor[2]];
    const foot = standFoot(marketSpots.popCase);
    const popCase: Place = [foot[0], foot[2]];
    try {
        await settleHeadlessScene(mounted, () => {
            stepWorld(world);
        });
        await build(9);
        for (const [x, z] of homeWalls) expect(isSolid([x, z])).toBe(true);
        expect(isSolid(barrel)).toBe(false);
        await build(10);
        for (const [x, z] of homeWalls) expect(isSolid([x, z])).toBe(false);
        for (const [x, z] of openWalls) expect(isSolid([x, z])).toBe(true);
        expect(isSolid(barrel)).toBe(true);
        expect(isSolid(popCase)).toBe(false);
        await build(11);
        expect(isSolid(popCase)).toBe(true);
    } finally {
        await mounted.unmount();
        world.destroy();
    }
});
