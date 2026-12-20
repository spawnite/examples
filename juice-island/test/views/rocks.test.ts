// @vitest-environment node
import { createGroundSurface, type InstancePlacement } from "@spawnite/engine";
import { expect, it } from "vitest";
import { type Footprint, layRockCluster } from "../../src/views/rocks";
import type { Scatter } from "../../src/views/scatter";

//  A cluster keeps its smaller rocks and pebbles round its middle boulder,
//  within the boulder's reach, and off the ground kept clear, shrinking the
//  whole cluster where its middle boulder would reach that ground.

const ground = createGroundSurface();

function listSpots(scatter: Scatter): InstancePlacement["position"][] {
    return [...scatter.values()].flat().map(({ position }) => position);
}

it("lays its rocks and pebbles within the middle boulder's reach", () => {
    for (const [x, z] of [
        [3, 7],
        [-12.5, 4],
        [20, -18],
    ]) {
        const scatter: Scatter = new Map();
        layRockCluster(scatter, { ground, x, z, sink: 0.4, size: 5 });
        const spots = listSpots(scatter);
        //  The middle, at least one more rock and a pebble.
        expect(spots.length).toBeGreaterThanOrEqual(3);
        for (const [spotX, , spotZ] of spots)
            expect(Math.hypot(spotX - x, spotZ - z)).toBeLessThanOrEqual(
                5 * 0.85,
            );
    }
});

it("leaves out a smaller rock or a pebble whose footprint is kept clear, and keeps the middle", () => {
    const scatter: Scatter = new Map();
    layRockCluster(scatter, {
        ground,
        x: 0,
        z: 0,
        sink: 0.4,
        size: 5,
        isKeptOut: ({ x, z }) => Math.hypot(x, z) > 0.01,
    });
    expect(listSpots(scatter)).toEqual([[0, expect.any(Number), 0]]);
});

it("shrinks a cluster whose middle boulder reaches ground kept clear until it fits", () => {
    const scatter: Scatter = new Map();
    const isKeptOut = ({ x, z, radius }: Footprint) =>
        Math.hypot(x, z) + radius > 2;
    layRockCluster(scatter, {
        ground,
        x: 0,
        z: 0,
        sink: 0.4,
        size: 5,
        isKeptOut,
    });
    const middle = [...scatter.values()]
        .flat()
        .find(({ position: [x, , z] }) => x === 0 && z === 0);
    //  The middle boulder is squat: its scale is a triple, width first.
    const scale = middle?.scale;
    if (!Array.isArray(scale)) throw new Error("no middle boulder");
    const [width] = scale;
    expect(width).toBeLessThan(5);
    expect(width).toBeGreaterThanOrEqual(2.5);
    expect(isKeptOut({ x: 0, z: 0, radius: width * 0.62 })).toBe(false);
});

it("leaves the whole cluster out when only a boulder under half its size would fit", () => {
    const scatter: Scatter = new Map();
    layRockCluster(scatter, {
        ground,
        x: 0,
        z: 0,
        sink: 0.4,
        size: 5,
        isKeptOut: ({ radius }) => radius > 1,
    });
    expect(scatter.size).toBe(0);
});
