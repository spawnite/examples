// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { readExposureWeight, WorldProvider } from "@spawnite/engine";
import {
    readGameSecondsAfter,
    requireAuthority,
    setTrait,
    spawn,
} from "@spawnite/engine/core";
import type { Mesh, MeshBasicMaterial } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { createShadeTraits, ShadeKind } from "../../src/night/shades";
import { bossLightTimes, kneelPool } from "../../src/pine/bossGlow";
import { PineBossLights } from "../../src/pine/PineBossLight";
import { pineKneel } from "../../src/pine/bossRules";
import { PineBossTrait } from "../../src/pine/eventTrait";
import { openNight } from "../night/scene";

//  The Pine's boss lays a ground glow of its own that the heavy beside it
//  does not: it falls to a dull pool at the kneel and comes back as it
//  rises, and it holds through the frame's exposure at weight 0, lighting
//  nothing.

/** A night with the Pine's boss, a warden, and a heavy beside it, and the
 *  boss's lights drawn. */
async function openBossNight() {
    const night = await openNight({ second: cycleSeconds - nightSeconds + 60 });
    const world = night.world;
    const writer = requireAuthority(world);
    spawn(writer, {
        position: [4, 0, 0],
        traits: [...createShadeTraits(ShadeKind.Breaker, null)],
    });
    const boss = spawn(writer, {
        position: [0, 0, 0],
        traits: [
            ...createShadeTraits(ShadeKind.Warden, null),
            PineBossTrait({ kneelEndsAtSeconds: -1, kneels: 0 }),
        ],
    });
    const renderer = await create(
        <WorldProvider world={world}>
            <PineBossLights />
        </WorldProvider>,
    );
    unmount = () => renderer.unmount();
    const advance = async (frames: number) => {
        for (let frame = 0; frame < frames; frame++) {
            night.step(1 / 60);
            await act(() => renderer.advanceFrames(1, 1 / 60));
        }
    };
    const glows = () =>
        renderer.scene.findAll(
            (node) =>
                (node.instance as Mesh).isMesh === true &&
                ((node.instance as Mesh).material as MeshBasicMaterial).name ===
                    "boss-ground-glow",
        );
    const glow = () => glows()[0].instance as Mesh;
    return { world, boss, advance, glows, glow };
}

let unmount: (() => Promise<void> | void) | undefined;
afterEach(async () => {
    await unmount?.();
    unmount = undefined;
});

describe("the boss's ground glow on a page", () => {
    it("draws on the boss alone, not on the heavy beside it", async () => {
        const { advance, glows } = await openBossNight();
        await advance(2);
        expect(glows()).toHaveLength(1);
        expect(glows()[0].instance.parent?.position.x ?? 0).toBeCloseTo(0, 3);
    });

    it("goes out with a burst as the boss kneels, and comes back as it rises", async () => {
        const { world, boss, advance, glow } = await openBossNight();
        await advance(2);
        const material = () => glow().material as MeshBasicMaterial;
        const standing = material().color.r;
        const size = glow().scale.x;
        setTrait(requireAuthority(world), boss, PineBossTrait, {
            kneelEndsAtSeconds: readGameSecondsAfter(world, pineKneel.seconds),
            kneels: 1,
        });
        await advance(Math.round((bossLightTimes.burstSeconds / 2) * 60));
        const midBurst = glow().scale.x;
        //  Its flare burns in the standing orange, red over blue.
        const flare = material().color.clone();
        expect(flare.r).toBeGreaterThan(flare.b * 4);
        await advance(60);
        //  Settled, its ground goes out: no mark under the kneel.
        const pool = material().color;
        expect(pool.r).toBeCloseTo(0, 4);
        expect(pool.g).toBeCloseTo(0, 4);
        expect(pool.b).toBeCloseTo(0, 4);
        expect(glow().scale.x).toBeCloseTo(size * kneelPool.size, 3);
        //  Mid-burst it swells wider than the size it settles to.
        expect(midBurst).toBeGreaterThan(glow().scale.x * 1.5);
        //  The room clears the kneel as its wave is held, long before the
        //  kneel's longest.
        setTrait(requireAuthority(world), boss, PineBossTrait, {
            kneelEndsAtSeconds: -1,
            kneels: 1,
        });
        await advance(Math.round((bossLightTimes.burstSeconds / 2) * 60));
        expect(glow().scale.x).toBeGreaterThan(size * kneelPool.size * 1.5);
        await advance(Math.ceil(bossLightTimes.riseSeconds * 60) + 4);
        expect(material().color.r).toBeCloseTo(standing, 3);
        expect(glow().scale.x).toBeCloseTo(size, 3);
    });

    it("starts a view mounted after a kneel whole, with no other view's memory of it", async () => {
        const { world, boss, advance, glow } = await openBossNight();
        await advance(2);
        const size = glow().scale.x;
        setTrait(requireAuthority(world), boss, PineBossTrait, {
            kneelEndsAtSeconds: readGameSecondsAfter(world, pineKneel.seconds),
            kneels: 1,
        });
        await advance(10);
        setTrait(requireAuthority(world), boss, PineBossTrait, {
            kneelEndsAtSeconds: -1,
            kneels: 1,
        });
        await advance(1);
        //  The view that saw the kneel rises from it.
        expect(glow().scale.x).toBeLessThan(size);
        const late = await create(
            <WorldProvider world={world}>
                <PineBossLights />
            </WorldProvider>,
        );
        try {
            await act(() => late.advanceFrames(1, 1 / 60));
            const [lateGlow] = late.scene.findAll(
                (node) =>
                    (node.instance as Mesh).isMesh === true &&
                    ((node.instance as Mesh).material as MeshBasicMaterial)
                        .name === "boss-ground-glow",
            );
            expect((lateGlow.instance as Mesh).scale.x).toBeCloseTo(size, 3);
        } finally {
            await late.unmount();
        }
    });

    it("holds its glow through the frame's exposure at weight 0", async () => {
        const { advance, glow } = await openBossNight();
        await advance(1);
        expect(readExposureWeight(glow().material as MeshBasicMaterial)).toBe(
            0,
        );
    });
});
