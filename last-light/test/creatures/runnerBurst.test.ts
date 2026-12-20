// @vitest-environment node
import type { ParticleSpawner } from "@spawnite/engine";
import { Color, Matrix4, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { runnerPlantSlack } from "../../src/night/siege";
import {
    composeNight,
    nightTable,
    readHomeAliveCap,
    rosterCap,
    runner,
} from "../../src/night/table";
import { ShadeKind, shadeCapsules } from "../../src/night/shades";
import { runnerEffects } from "../../src/creatures/runnerTrail";
import {
    runnerFlash,
    runnerRing,
    runnerRings,
    shadeDeathAsh,
    shadeHitFlash,
} from "../../src/effects/effectFiles";
import {
    playRunnerBurst,
    ringPastPost,
    runnerRingLift,
    shadeEffects,
} from "../../src/effects/shadeBursts";

//  The runner's burst at the lantern, with the particles caught.

describe("the runner's burst", () => {
    it("flashes green, throws its shreds, and rings out flat to the lantern", () => {
        const bursts: {
            effect: object;
            at: Vector3;
            color?: Color;
            scale?: number;
        }[] = [];
        const spawner: ParticleSpawner = {
            spawn: (effect, burst) =>
                bursts.push({
                    effect,
                    at: new Vector3().copy(burst.at as Vector3),
                    color: burst.color as Color | undefined,
                    scale: burst.scale as number | undefined,
                }),
            follow: () => {
                throw new Error("A burst follows nothing.");
            },
        };
        const at = new Vector3(2, 0.1, -3);
        playRunnerBurst(spawner, at);
        const effects = bursts.map(({ effect }) => effect);
        expect(effects).toContain(runnerFlash);
        expect(effects).toContain(shadeDeathAsh);
        expect(effects).toContain(runnerRing);
        //  Each over the spot it stood on: the ring just over the grass,
        //  which hides one on the ground, and the rest at its chest.
        expect(runnerRingLift).toBeGreaterThanOrEqual(0.3);
        for (const burst of bursts) {
            expect([burst.at.x, burst.at.z]).toEqual([2, -3]);
            expect(burst.at.y).toBeCloseTo(
                burst.effect === runnerRing ? 0.1 + runnerRingLift : 1.3,
                6,
            );
        }
        expect(
            bursts.find(({ effect }) => effect === runnerFlash),
        ).toBeDefined();
    });

    //  A hit's flash lasts a tenth of a second at a third of a metre, a pop
    //  the eye misses beside the burst's sparks: the runner's is green, four
    //  times the size, and holds long enough to read.
    it("flashes green, far larger and longer than a hit's flash", () => {
        const read = (value: unknown) => (value as { b: number }).b;
        const hit = shadeHitFlash.object.ps;
        const flash = runnerFlash.object.ps;
        expect(read(flash.startSize)).toBeGreaterThanOrEqual(
            read(hit.startSize) * 4,
        );
        expect(read(flash.startLife)).toBeGreaterThanOrEqual(0.25);
        const color = (flash.startColor as { a: { r: number; g: number } }).a;
        expect(color.g).toBeGreaterThan(color.r);
    });

    it("is among the effects the scene's particles hold", () => {
        expect(runnerEffects).toContain(runnerRing);
        expect(shadeEffects).toContain(runnerRing);
        expect(runnerEffects).toContain(runnerFlash);
        expect(shadeEffects).toContain(runnerFlash);
    });

    //  The hit embers it is cut from fall under a force, which would pull
    //  the flat ring back into the grass before it reached the post: what
    //  stays changes each spark's look over its life, never its flight.
    it("lets every ring fly flat and straight, nothing changing a spark's flight", () => {
        for (const { effect } of runnerRings)
            for (const { type } of effect.object.ps.behaviors as {
                type: string;
            }[])
                expect(["SizeOverLife", "ColorOverLife"]).toContain(type);
    });

    //  Each ring is emitted on a flat circle laid on the ground, so it
    //  spreads over the ground to the post, and not up into the air.
    it("lays every ring on the ground", () => {
        for (const { effect } of runnerRings) {
            const { ps, matrix } = effect.object;
            //  The circle is the one flat emitter: a sphere or a cone would
            //  throw sparks off the ground whatever the turn.
            expect(ps.shape.type).toBe("circle");
            //  The circle lies in its own x and y, so its normal, z, turned
            //  by the effect's matrix, stands upright.
            const normal = new Vector3(0, 0, 1).transformDirection(
                new Matrix4().fromArray(matrix),
            );
            expect(Math.abs(normal.y)).toBeCloseTo(1);
        }
    });

    //  The slowest, shortest-lived spark from the emitter's centre, of
    //  the ring a burst plays, passes the post wherever the runner stood:
    //  from the farthest it plants, pushed out twice by other planted
    //  runners, and from a cluster of a night's most runners at once packed
    //  in a line, each touching the next, `most - 1` bodies' widths past
    //  the plant.
    it("plays a ring whose every spark passes the post, out to a night's most runners packed in a line", () => {
        let most = 0;
        for (const row of nightTable.filter(({ runners }) => runners))
            for (let defenders = 1; defenders <= rosterCap; defenders++) {
                //  A wave falls before the next opens, so the runners at
                //  once are one wave's at most.
                for (const wave of composeNight(row.level, defenders).waves)
                    most = Math.max(
                        most,
                        Math.min(wave.runners, readHomeAliveCap(defenders)),
                    );
            }
        const width = 2 * shadeCapsules[ShadeKind.Shade].radius;
        const farthest =
            runner.postReach + runnerPlantSlack + width * (most - 1);
        const slowest = (effect: (typeof runnerRings)[number]["effect"]) =>
            (effect.object.ps.startSpeed as { a: number }).a *
            (effect.object.ps.startLife as { a: number }).a;
        for (const { reach, effect } of runnerRings)
            expect(slowest(effect)).toBeCloseTo(reach, 6);
        expect(slowest(runnerRing)).toBeGreaterThan(
            runner.postReach + runnerPlantSlack + width,
        );
        expect(most).toBeGreaterThan(15);
        for (let toPost = 0; toPost <= farthest; toPost += 0.05) {
            const played: object[] = [];
            playRunnerBurst(
                {
                    spawn: (effect) => played.push(effect),
                    follow: () => {
                        throw new Error("A burst follows nothing.");
                    },
                },
                { x: 0, y: 0, z: 0 },
                toPost,
            );
            const ring = runnerRings.find(({ effect }) =>
                played.includes(effect),
            );
            expect(ring).toBeDefined();
            expect(slowest(ring!.effect)).toBeGreaterThanOrEqual(
                toPost + ringPastPost - 1e-9,
            );
        }
    });
});
