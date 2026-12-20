// @vitest-environment node
import { describe, expect, it } from "vitest";
import { measureLength } from "@spawnite/engine/core";
import {
    homeEdgeOffsetMetres,
    HomeStandKind,
    listHomeEdgeSpots,
    pickHomeEdgeSpot,
    readKeptSpot,
} from "../../src/deep/homeRing";

//  Where a home respawn stands a player: a strip past the light's edge,
//  where no piece may stand, then a strip inside it, one clear spot picked
//  at random, facing the lantern.

const post = { x: 40, z: -20 };
const radius = 12;

describe("the spots at a home's edge", () => {
    it("rings the strip past the light's edge, then the strip inside it, each spot facing the post", () => {
        const spots = listHomeEdgeSpots({ position: post, radius }, 7);
        expect(spots).toHaveLength(24);
        spots.forEach((spot, index) => {
            const away = measureLength(spot.x - post.x, spot.z - post.z);
            const isInside = index >= 12;
            expect(spot.isInside).toBe(isInside);
            expect(away).toBeCloseTo(
                radius + (isInside ? -1 : 1) * homeEdgeOffsetMetres,
            );
            //  Forward at yaw 0 is (0, 0, -1).
            const forward = [-Math.sin(spot.facing), -Math.cos(spot.facing)];
            expect(forward[0]).toBeCloseTo((post.x - spot.x) / away);
            expect(forward[1]).toBeCloseTo((post.z - spot.z) / away);
        });
    });
});

describe("the spot a respawn takes", () => {
    const spots = listHomeEdgeSpots({ position: post, radius }, 3);
    const outside = spots.filter((spot) => !spot.isInside);
    const inside = spots.filter((spot) => spot.isInside);
    const cases: {
        name: string;
        isClear: (spot: (typeof spots)[number]) => boolean;
        among: readonly (typeof spots)[number][] | null;
    }[] = [
        {
            name: "all clear: one past the edge",
            isClear: () => true,
            among: outside,
        },
        {
            name: "some past the edge blocked: one of the clear ones there",
            isClear: (spot) =>
                !spot.isInside && outside.indexOf(spot) % 3 === 0,
            among: outside.filter((_, index) => index % 3 === 0),
        },
        {
            name: "every spot past the edge blocked, as by night: one inside",
            isClear: (spot) => spot.isInside,
            among: inside,
        },
        {
            name: "every spot past the edge and some inside blocked: a clear one inside",
            isClear: (spot) => spot.isInside && inside.indexOf(spot) === 5,
            among: [inside[5]],
        },
        { name: "every spot blocked: none", isClear: () => false, among: null },
    ];
    for (const { name, isClear, among } of cases)
        it(name, () => {
            for (const seed of [0, 1, 2, 99, 12345]) {
                const picked = pickHomeEdgeSpot({ spots, isClear, seed });
                if (among === null) expect(picked).toBeNull();
                else expect(among).toContain(picked);
            }
        });

    it("picks the same spot for a seed, and spreads seeds over the clear spots", () => {
        const pick = (seed: number) =>
            pickHomeEdgeSpot({ spots, isClear: () => true, seed });
        expect(pick(41)).toBe(pick(41));
        const picked = new Set(
            Array.from({ length: 40 }, (_, seed) => pick(seed)),
        );
        expect(picked.size).toBeGreaterThan(4);
    });
});

describe("a respawn point kept while the player lies down", () => {
    const home = { position: post, radius };
    const pine = { x: 8, y: 0, z: 0 };
    const cases: [string, { x: number; z: number }, HomeStandKind | null][] = [
        ["a spot past the edge", { x: 53.5, z: -20 }, HomeStandKind.Edge],
        ["a spot inside the edge", { x: 40, z: -9.5 }, HomeStandKind.Edge],
        ["the Pine's stand", pine, HomeStandKind.Pine],
        ["a spot 7 m round it", { x: 8, z: 7 }, HomeStandKind.Pine],
        ["a spot 8 m round it", { x: 8, z: 8 }, null],
        //  The edge of a former home 40 m west.
        ["a former home's spot", { x: 13.5, z: -20 }, null],
        ["a spot near the post", { x: 42, z: -20 }, null],
    ];
    for (const [name, spot, kind] of cases)
        it(`reads ${name} as ${kind ?? "not kept"}`, () => {
            expect(readKeptSpot({ home, pine }, spot)).toBe(kind);
        });
});
