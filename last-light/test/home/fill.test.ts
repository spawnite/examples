import { expect, it } from "vitest";
import { readStoreyFill, storeyReach } from "../../src/home/fill";

//  A storey's fill stands where it reaches the room's floor, its storage
//  and the underside of what roofs it, at real room heights: a low wall's
//  1.5 m, a storey's 3 m and a room two storeys tall with no floor between.

/** Metres from a light at `height` over the block's middle to a point
 *  `across` metres out at `at`. */
const reachTo = (height: number, across: number, at: number) =>
    Math.sqrt(across * across + (height - at) * (height - at));

/** A block's far corner from its middle, 2 m out along each side. */
const corner = Math.sqrt(8);

/** A chest's lid in the block's corner. */
const lid = 0.8;

/** A gable roof's ridge over its foot, whose underside the fill lights. */
const ridge = 1.6;

it.each([
    ["a low wall's", 1.5],
    ["a storey's", 3],
    ["two storeys'", 6],
])(
    "lights %s room to its floor's corners, a chest in them and its roof's underside to the ridge",
    (_, tall) => {
        const fill = readStoreyFill({
            cover: 10 + tall,
            floor: 10,
            leastRoom: 0.5,
        });
        if (!fill) throw new Error("A roofed room took no fill.");
        expect(fill.height).toBeLessThan(10 + tall);
        expect(fill.height).toBeGreaterThan(10);
        for (const [across, at] of [
            [corner, 10],
            [corner, 10 + lid],
            [corner, 10 + tall],
            [0, 10 + tall + ridge],
        ])
            expect(reachTo(fill.height, across, at)).toBeLessThan(
                fill.distance,
            );
    },
);

it("stands a storey's fill where a one-storey room's stands, and lengthens a tall room's reach", () => {
    expect(readStoreyFill({ cover: 13, floor: 10, leastRoom: 0.5 })).toEqual({
        height: 12.8,
        distance: storeyReach,
    });
    expect(readStoreyFill({ cover: 16, floor: 10, leastRoom: 0.5 })).toEqual({
        height: 12.8,
        distance: storeyReach + 3,
    });
});

it("lights nothing under a floor on the ground, and the storey under a floor a storey up", () => {
    expect(
        readStoreyFill({ cover: 10.25, floor: 10, leastRoom: 2 }),
    ).toBeNull();
    expect(
        readStoreyFill({ cover: 12.75, floor: 10, leastRoom: 2 }),
    ).not.toBeNull();
});
