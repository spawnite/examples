// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    listLandings,
    pickLanding,
    readSliceSide,
    type LandingPoint,
} from "../../src/night/landing";
import { isReturnedDown, readPostRegion } from "../../src/night/returns";
import { SiegeStage } from "../../src/night/siege";

//  Where a listed player who comes back may land, and whether they lie
//  down: the arena's search from the post over the whole circle.

const post = { x: 10, z: -4, wall: 40 };
const away = (point: { x: number; z: number }) =>
    Math.hypot(point.x - post.x, point.z - post.z);

/** The point found on each tick of one search, the first of them. */
function search(
    isRising: boolean,
    isClear: (x: number, z: number) => boolean,
): { point: LandingPoint; ticks: number } | null {
    const region = readPostRegion(post, isRising);
    const period = readSliceSide(region) ** 2;
    const out: LandingPoint[] = [];
    for (let tick = 0; tick < period; tick++) {
        const point = pickLanding(region, post.x, post.z, tick, isClear, out);
        if (point) return { point: { ...point }, ticks: tick };
    }
    return null;
}

describe("where a listed player comes back", () => {
    it("lands 2 m from the post on clear ground", () => {
        const found = search(false, () => true);
        expect(found?.ticks).toBe(0);
        expect(found && away(found.point)).toBeCloseTo(2);
    });

    it("reaches the one clear patch of the circle within one period, however far out", () => {
        //  Solid but for a patch 1.5 m wide, 31 m out to the south-west.
        const patch = { x: post.x - 22, z: post.z - 22 };
        const found = search(
            false,
            (x, z) => Math.hypot(x - patch.x, z - patch.z) <= 0.75,
        );
        expect(found).not.toBeNull();
        expect(found && away(found.point)).toBeGreaterThan(29);
    });

    it("keeps every point inside the wall, and clear of its line while it rises", () => {
        for (const isRising of [false, true]) {
            const region = readPostRegion(post, isRising);
            const out: LandingPoint[] = [];
            let farthest = 0;
            for (let tick = 0; tick < readSliceSide(region) ** 2; tick++)
                for (const point of listLandings(
                    region,
                    post.x,
                    post.z,
                    tick,
                    out,
                ))
                    farthest = Math.max(farthest, away(point));
            expect(farthest).toBeLessThan(post.wall - (isRising ? 1.9 : 0));
            expect(farthest).toBeGreaterThan(post.wall - 3);
        }
    });

    it("finds nothing, and moves nobody, where nothing is clear", () => {
        expect(search(false, () => false)).toBeNull();
    });

    it("lies down while a wave runs alone", () => {
        expect(isReturnedDown(SiegeStage.Wave)).toBe(true);
        expect(isReturnedDown(SiegeStage.Ready)).toBe(false);
        expect(isReturnedDown(SiegeStage.Gap)).toBe(false);
    });
});
