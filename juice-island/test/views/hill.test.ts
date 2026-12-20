// @vitest-environment node
import type { InstancePlacement } from "@spawnite/engine";
import { expect, it } from "vitest";
import { isInZone, type Zone } from "../../src/land/layout";
import models from "../../src/models.json";
import {
    fallChannel,
    type HillDressing,
    layHillCell,
} from "../../src/views/hill";

//  The hill's terraces face downhill and stand on the ground, and nothing
//  of the hill reaches into the fall's channel or the ground kept clear,
//  on a cone of a hill whose crown stands over the channel.

const crown = { x: fallChannel.centre[0], z: -34 };
const ground = {
    readHeightAt: ({ x, z }: { x: number; z: number }) =>
        Math.max(0, 13 - 1.2 * Math.hypot(x - crown.x, z - crown.z)),
};
/** Ground kept clear on the hill's east shoulder, as a path would be. */
const keptClear: Zone = { centre: [6, -34], size: [4, 4] };

function dressHill(): HillDressing {
    const dressing: HillDressing = {
        rock: new Map(),
        plants: new Map(),
        ferns: [],
        isKeptOut: ({ x, z, radius }) => isInZone(keptClear, x, z, radius),
    };
    for (let x = -20; x <= 12; x += 0.7)
        for (let z = -46; z <= -22; z += 0.7) {
            const height = ground.readHeightAt({ x, z });
            if (height > 1.5) layHillCell(dressing, { ground, x, z, height });
        }
    return dressing;
}

const dressing = dressHill();
const ledges = [...dressing.rock].flatMap(([model, placements]) =>
    placements.map((placement) => ({ model, placement })),
);

/** Points over a ledge's whole base, from its model's bounds,
 *  scaled and turned as the placement draws it. */
function listFootprint(
    model: string,
    { position, yawRadians = 0, scale }: InstancePlacement,
) {
    if (model !== "ledge-a" && model !== "ledge-terrace")
        throw new Error(`no bounds for ${model}`);
    if (!Array.isArray(scale)) throw new Error("a ledge's scale is a triple");
    const { min, max } = models[model].bounds;
    const points: [number, number][] = [];
    //  Every 0.1 of the base's width and depth, edges included.
    const shares = Array.from({ length: 11 }, (_, index) => index / 10);
    for (const alongX of shares.map(
        (share) => min[0] + (max[0] - min[0]) * share,
    ))
        for (const alongZ of shares.map(
            (share) => min[2] + (max[2] - min[2]) * share,
        )) {
            const localX = alongX * scale[0];
            const localZ = alongZ * scale[2];
            points.push([
                position[0] +
                    localX * Math.cos(yawRadians) +
                    localZ * Math.sin(yawRadians),
                position[2] -
                    localX * Math.sin(yawRadians) +
                    localZ * Math.cos(yawRadians),
            ]);
        }
    return points;
}

it("lays ledges and ferns on the hill", () => {
    expect(ledges.length).toBeGreaterThan(10);
    expect(dressing.ferns.length).toBeGreaterThan(5);
});

it("keeps every ledge's footprint out of the fall's channel and the ground kept clear", () => {
    const reaching = ledges.filter(({ model, placement }) =>
        listFootprint(model, placement).some(
            ([x, z]) =>
                isInZone(fallChannel, x, z, 0) || isInZone(keptClear, x, z, 0),
        ),
    );
    expect(reaching).toEqual([]);
});

/** Each hull point of a plant's model, scaled and turned as the placement
 *  draws it, across the ground. */
function listHull(
    model: string,
    { position, yawRadians = 0, scale }: InstancePlacement,
) {
    if (
        model !== "tree-fern" &&
        model !== "flower-bush" &&
        model !== "leafy-shrub"
    )
        throw new Error(`no hull for ${model}`);
    if (typeof scale !== "number")
        throw new Error("a plant's scale is one number");
    const points = models[model].hullPoints;
    const turned: [number, number][] = [];
    for (let index = 0; index < points.length; index += 3) {
        const localX = points[index] * scale;
        const localZ = points[index + 2] * scale;
        turned.push([
            position[0] +
                localX * Math.cos(yawRadians) +
                localZ * Math.sin(yawRadians),
            position[2] -
                localX * Math.sin(yawRadians) +
                localZ * Math.cos(yawRadians),
        ]);
    }
    return turned;
}

it("keeps every fern, shrub and flower out of the fall's channel and the ground kept clear", () => {
    const plants = [
        ...dressing.ferns.map((placement) => ({
            model: "tree-fern",
            placement,
        })),
        ...[...dressing.plants].flatMap(([model, placements]) =>
            placements.map((placement) => ({ model, placement })),
        ),
    ];
    expect(dressing.plants.get("flower-bush")?.length).toBeGreaterThan(3);
    const reaching = plants.filter(({ model, placement }) =>
        listHull(model, placement).some(
            ([x, z]) =>
                isInZone(fallChannel, x, z, 0) || isInZone(keptClear, x, z, 0),
        ),
    );
    expect(reaching).toEqual([]);
});

it("stands every ledge on the ground under its footprint, its top meeting the slope behind", () => {
    for (const { model, placement } of ledges) {
        if (model !== "ledge-a" && model !== "ledge-terrace") continue;
        const { scale, position } = placement;
        if (!Array.isArray(scale))
            throw new Error("a ledge's scale is a triple");
        const top = position[1] + models[model].bounds.max[1] * scale[1];
        const heights = listFootprint(model, placement).map(([x, z]) =>
            ground.readHeightAt({ x, z }),
        );
        expect(position[1]).toBeLessThanOrEqual(Math.min(...heights) + 0.01);
        expect(top).toBeGreaterThanOrEqual(Math.max(...heights) - 0.05);
    }
});

it("turns each ledge's front downhill", () => {
    for (const {
        placement: {
            position: [x, , z],
            yawRadians: turn = 0,
        },
    } of ledges) {
        //  The model's front, -z, after the turn about y.
        const front = [-Math.sin(turn), -Math.cos(turn)];
        const away = [x - crown.x, z - crown.z];
        const length = Math.hypot(away[0], away[1]);
        expect(
            (front[0] * away[0] + front[1] * away[1]) / length,
        ).toBeGreaterThan(0.95);
    }
});
