// @vitest-environment node
import { createGroundSurface } from "@spawnite/engine/core";
import { heightfieldMapSchema } from "@spawnite/schema";
import { expect, it } from "vitest";
import map from "../../src/maps/valley.json";
import {
    findValleyGroundRefusal,
    LanternRefusal,
} from "../../src/lantern/claims";
import { designMapValley } from "../../src/lantern/valley";
import { pineFortSides } from "../../src/pine/fortLayout";

//  The valley 2.4 km across on one grid of 4 m cells, Last Light's world at
//  the design's own distances: a plaza round the Pine, a lake to the west
//  and a ridge to the east inside the line, four roads on the diagonals.

const surface = createGroundSurface(heightfieldMapSchema.parse(map));

it("is 2.4 km across on 4 m cells, with its lake under the sea and its plaza level", () => {
    expect([surface.size, surface.size / surface.segments]).toEqual([2400, 4]);
    expect(surface.isUnderWaterAt({ x: -400, z: 0 })).toBe(true);
    expect(surface.isUnderWaterAt({ x: 200, z: 200 })).toBe(false);
    const plaza = [0, 20, 40].flatMap((r) =>
        [0, Math.PI / 2, Math.PI].map((a) =>
            surface.readHeightAt({ x: r * Math.cos(a), z: r * Math.sin(a) }),
        ),
    );
    expect(Math.max(...plaza) - Math.min(...plaza)).toBeLessThan(0.5);
    //  The ridge stands above the bowl on the line's east side.
    expect(surface.readHeightAt({ x: 640, z: 0 })).toBeGreaterThan(
        surface.readHeightAt({ x: 300, z: 0 }) + 30,
    );
});

it("refuses a lantern in the lake, on steep ground, on the plaza, a road and past the line, and takes one on dry bowl", () => {
    const refuse = (x: number, z: number) =>
        findValleyGroundRefusal(designMapValley, x, z, surface);
    expect(refuse(-400, 0)).toBe(LanternRefusal.InWater);
    expect(refuse(0, 30)).toBe(LanternRefusal.InPlaza);
    expect(refuse(212, 212)).toBe(LanternRefusal.NearRoad);
    expect(refuse(0, -620)).toBe(LanternRefusal.OutsideLine);
    expect(refuse(250, 0)).toBeNull();
    //  Ground a lantern cannot stand on, at 38 degrees, and at 36.
    const slope = (rise: number) => ({
        readSlopeAt: () => rise,
        isUnderWaterAt: () => false,
    });
    expect(findValleyGroundRefusal(designMapValley, 250, 0, slope(0.78))).toBe(
        LanternRefusal.Steep,
    );
    expect(
        findValleyGroundRefusal(designMapValley, 250, 0, slope(0.72)),
    ).toBeNull();
});

it("carries dirt from every road into the centre of its Pine gateway", () => {
    for (const { gateway } of pineFortSides) {
        expect(surface.getPathSurfaceAt(gateway)).toEqual({
            surface: "dirt",
            weight: 1,
        });
        expect(surface.readHeightAt(gateway)).toBeCloseTo(2, 1);
    }
});
