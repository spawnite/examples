// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Band, readValleyBand } from "../../src/gathering/bands";
import map from "../../src/maps/valley.json";
import { designMapValley, forestEdgeValley } from "../../src/lantern/valley";
import {
    Burn,
    readBandBurn,
    readBurnFloorAt,
    walkBurnFloor,
} from "../../src/deep/burn";

//  The burn's floor: each band past the line laid in its floor's material
//  by rectangles round the Pine, read here as the engine resolves a
//  rectangle's paint, a cell whose centre falls inside it, the highest
//  sort order drawing.

describe("the burn by band", () => {
    it("keeps the woods unburnt and burns hotter band by band", () => {
        expect(readBandBurn(Band.Woods)).toBe(Burn.None);
        expect(readBandBurn(Band.First)).toBe(Burn.Foot);
        expect(readBandBurn(Band.Second)).toBe(Burn.Whole);
        expect(readBandBurn(Band.Third)).toBe(Burn.Heart);
        expect(readBandBurn(Band.Fourth)).toBe(Burn.Heart);
    });
});

describe("the burn's floor", () => {
    for (const [name, valley, cell, grassOff] of [
        ["the valley with its stock grass", designMapValley, 4, false],
        ["the forest edge", forestEdgeValley, 1, undefined],
    ] as const) {
        it(`lays each cell past the line on ${name} in its floor, and none inside it`, () => {
            const paints = walkBurnFloor(valley, cell, grassOff).paints;
            const drawn = new Map<string, string>();
            let twice = 0;
            for (const { material, positions } of paints)
                for (const [x, z] of positions) {
                    const key = `${x} ${z}`;
                    if (drawn.has(key)) twice++;
                    drawn.set(key, material);
                }
            const { halfSize } = valley;
            const cells = Math.round((2 * halfSize) / cell);
            const wrong: string[] = [];
            let inside = 0;
            for (let row = 0; row < cells; row++)
                for (let column = 0; column < cells; column++) {
                    const x = (column + 0.5) * cell - halfSize;
                    const z = (row + 0.5) * cell - halfSize;
                    const floor = readBurnFloorAt(valley, x, z);
                    if (readValleyBand(valley, x, z) === Band.Woods) {
                        inside++;
                        if (floor !== undefined) wrong.push(`${x} ${z}`);
                    }
                    if (drawn.get(`${x} ${z}`) !== floor)
                        wrong.push(`${x} ${z}`);
                }
            expect(twice).toBe(0);
            expect(wrong.slice(0, 5)).toEqual([]);
            expect(inside).toBeGreaterThan(cells * cells * 0.15);
            //  Eight floors, which with the valley's own three keep within
            //  the ground's sixteen materials.
            expect(paints.map(({ material }) => material).sort()).toEqual([
                "burnt-litter",
                "char",
                "grey-ash",
                "heart-ash",
                "scorched-earth",
                "scorched-grass",
                "singed-grass",
                "unburnt-duff",
            ]);
        });
    }

    /** The share of each material on a ring `from` to `to` metres past
     *  the valley's line, sampled every 2 m. */
    const readRing = (from: number, to: number) => {
        const counts = new Map<string, number>();
        let total = 0;
        for (let x = -1200; x < 1200; x += 2)
            for (let z = -1200; z < 1200; z += 2) {
                const depth = Math.hypot(x, z) - 600;
                if (depth < from || depth >= to) continue;
                const floor = readBurnFloorAt(designMapValley, x, z) ?? "none";
                counts.set(floor, (counts.get(floor) ?? 0) + 1);
                total++;
            }
        return (material: string) => (counts.get(material) ?? 0) / total;
    };

    it("singes the grass to straw where the fire stopped, then scorches it, before the litter", () => {
        //  From just past the line, which itself lies in the woods.
        expect(readRing(0.01, 3.5)("singed-grass")).toBe(1);
        expect(readRing(12, 14)("scorched-grass")).toBe(1);
        expect(readRing(30, 90)("burnt-litter")).toBeGreaterThan(0.4);
    });

    it("breaks each band's floor into its ground, a second tone, char, baked earth and unburnt litter, hotter band by band", () => {
        const bands = [
            [30, 145, "burnt-litter", "scorched-grass"],
            [155, 295, "grey-ash", "burnt-litter"],
            [305, 445, "heart-ash", "grey-ash"],
        ] as const;
        const shares = bands.map(([from, to, floor, patch]) => {
            const share = readRing(from, to);
            const breaks = ["char", "scorched-earth", "unburnt-duff"].map(
                share,
            );
            expect(
                share(floor) + share(patch) + breaks.reduce((a, b) => a + b),
            ).toBeCloseTo(1, 5);
            //  The ground still holds the most, and the second tone a share.
            expect(share(floor)).toBeGreaterThan(0.3);
            expect(share(patch)).toBeGreaterThan(0.1);
            return { char: breaks[0], earth: breaks[1], unburnt: breaks[2] };
        });
        const [first, second, heart] = shares;
        //  Char from about a tenth in band 1 to about a third at the heart.
        expect(first.char).toBeGreaterThan(0.07);
        expect(heart.char).toBeLessThan(0.38);
        expect(first.char).toBeLessThan(second.char);
        expect(second.char).toBeLessThan(heart.char);
        expect(first.earth).toBeLessThan(second.earth);
        expect(second.earth).toBeLessThan(heart.earth);
        //  The fire skipped litter in band 1 and none at its heart.
        expect(first.unburnt).toBeGreaterThan(second.unburnt);
        expect(heart.unburnt).toBe(0);
    });

    it("lays no char, earth or unburnt litter where the fire stopped at the line", () => {
        const share = readRing(0.01, 14);
        expect(
            share("char") + share("scorched-earth") + share("unburnt-duff"),
        ).toBe(0);
    });

    it("scatters no decals on any floor it paints, which would push the valley's ground past the GPU's sixteen textures", () => {
        //  The valley's ground samples fifteen textures a fragment; a
        //  material's decals add two, and past sixteen the ground's
        //  pipeline fails on the page with no development error.
        const painted = walkBurnFloor(designMapValley, 4).paints.map(
            ({ material }) => material,
        );
        //  A material takes its decals down its `from` chain.
        const entries = new Map<string, { from?: string; decals?: unknown }>(
            Object.entries(map.materials),
        );
        const hasDecals = (name: string | undefined): boolean => {
            const entry = name === undefined ? undefined : entries.get(name);
            if (!entry) return false;
            return "decals" in entry || hasDecals(entry.from);
        };
        expect(painted.filter((name) => hasDecals(name))).toEqual([]);
    });
});
