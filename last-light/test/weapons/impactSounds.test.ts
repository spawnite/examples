// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SurfaceType } from "@spawnite/engine";
import {
    impactDirt1,
    impactFoliage1,
    impactRock3,
    impactWood1,
} from "@spawnite/assets/sounds";
import { groundShotDust } from "../../src/effects/effectFiles";
import { shadeImpacts } from "../../src/effects/shadeBursts";
import { ShadeKind, shadeSurfaces } from "../../src/night/shades";
import { shotImpacts } from "../../src/weapons/impactSounds";

//  What a shot sounds where it lands: each surface a shot meets in the
//  forest plays one of the library's impacts at the point, loud enough to
//  carry over the report's tail from 10 m, and the creatures keep their
//  own bursts.

describe("shotImpacts", () => {
    it("sounds a strike on wood, rock, the ground and foliage, each from its own set", () => {
        expect(shotImpacts[SurfaceType.Wood]?.sounds).toContain(impactWood1);
        expect(shotImpacts[SurfaceType.Rock]?.sounds).toContain(impactRock3);
        for (const ground of [
            SurfaceType.Dirt,
            SurfaceType.Grass,
            SurfaceType.Mud,
            SurfaceType.Gravel,
        ])
            expect(shotImpacts[ground]?.sounds).toContain(impactDirt1);
        expect(shotImpacts[SurfaceType.Foliage]?.sounds).toContain(
            impactFoliage1,
        );
    });

    it("plays each over the file's own level, so a strike 10 m off reads over the tail", () => {
        for (const surface of [SurfaceType.Wood, SurfaceType.Rock])
            expect(shotImpacts[surface]?.volume).toEqual([1.5, 2]);
    });

    it("keeps three takes of each surface but foliage's two, so no strike repeats", () => {
        expect(shotImpacts[SurfaceType.Wood]?.sounds).toHaveLength(3);
        expect(shotImpacts[SurfaceType.Rock]?.sounds).toHaveLength(3);
        expect(shotImpacts[SurfaceType.Dirt]?.sounds).toHaveLength(3);
        expect(shotImpacts[SurfaceType.Foliage]?.sounds).toHaveLength(2);
    });

    it("marks a shot on the ground and on rock with a small dust in the engine's tints, which leaves the engine's scuff or hole under it", () => {
        for (const surface of [
            SurfaceType.Dirt,
            SurfaceType.Grass,
            SurfaceType.Mud,
            SurfaceType.Gravel,
            SurfaceType.Rock,
        ]) {
            const row = shotImpacts[surface];
            expect(
                row?.bursts?.map(({ effect }) => effect),
                surface,
            ).toEqual([groundShotDust]);
            expect(row?.bursts?.[0]?.color, surface).toBeDefined();
            //  A row that names no decal keeps the engine's.
            expect(row && "decal" in row, surface).toBe(false);
        }
    });

    it("keeps the ground's dust contained: three puffs in a narrow cone that grow to under twice their start and are gone within 0.6 s", () => {
        const emitters = groundShotDust.object.children as unknown as {
            name: string;
            ps: {
                shape: { angle: number };
                startLife: { b: number };
                emissionBursts: { count: { value: number } }[];
                behaviors: {
                    type: string;
                    size?: { functions: { function: { p3: number } }[] };
                }[];
            };
        }[];
        const dust = emitters.find(({ name }) => name === "impact-dust:dust");
        expect(dust?.ps.shape.angle).toBeLessThanOrEqual(0.35);
        expect(dust?.ps.startLife.b).toBeLessThanOrEqual(0.6);
        expect(dust?.ps.emissionBursts[0]?.count.value).toBe(3);
        const grow = dust?.ps.behaviors.find(
            ({ type }) => type === "SizeOverLife",
        );
        expect(grow?.size?.functions[0]?.function.p3).toBeLessThan(2);
        for (const { ps } of emitters)
            expect(ps.shape.angle ?? 0).toBeLessThanOrEqual(0.35);
    });

    it("keeps every creature's own burst", () => {
        for (const [surface, row] of Object.entries(shadeImpacts))
            expect(shotImpacts[surface]?.bursts).toEqual(row.bursts);
    });

    it("cracks dry and low where a shot strikes an Ashen's body, and snaps higher on its head, in a limit of their own ranked under every other sound", () => {
        for (const kind of [
            ShadeKind.Shade,
            ShadeKind.Caster,
            ShadeKind.Breaker,
            ShadeKind.Guardian,
        ]) {
            const { body, core } = shadeSurfaces[kind];
            const crack = shotImpacts[body];
            const snap = core ? shotImpacts[core] : undefined;
            expect(crack?.sounds, kind).toContain(impactWood1);
            expect(snap?.sounds, kind).toContain(impactWood1);
            const [, crackHighest] = (crack?.pitch ?? [0, 0]) as [
                number,
                number,
            ];
            const [snapLowest] = (snap?.pitch ?? [0, 0]) as [number, number];
            expect(crackHighest, kind).toBeLessThan(1);
            expect(snapLowest, kind).toBeGreaterThan(1.3);
            expect(crack?.concurrency, kind).toBeDefined();
            expect(snap?.concurrency, kind).toBe(crack?.concurrency);
            expect(crack?.concurrency?.maxCount, kind).toBeLessThanOrEqual(4);
            //  The engine's default rank, which a creature's call keeps.
            expect(crack?.concurrency?.priority, kind).toBeLessThan(1);
        }
    });

    it("leaves the warden and the watcher silent where a shot strikes them", () => {
        for (const kind of [ShadeKind.Warden, ShadeKind.Watcher])
            expect(shotImpacts[shadeSurfaces[kind].body]?.sounds, kind).toBe(
                undefined,
            );
    });
});
