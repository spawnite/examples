// @vitest-environment node
import { describe, expect, it } from "vitest";
import { HealItem } from "../../src/deep/heals";
import { Material } from "../../src/gathering/resources";
import { pvpYieldScale, readYieldCount } from "../../src/pvp/yields";
import { pastLine, wedgeMiddleDegrees } from "../pastLine";

//  The PvP zone's yield: 2.5 times every material in the zone, and never a
//  finished supply. The dark outside the zone yields the plain count
//  (N10-04, M-20).

const inWedge = pastLine(wedgeMiddleDegrees, 30);
const outsideWedge = pastLine(270, 30);

describe("the PvP zone's yield", () => {
    it("is the design's 2.5 times", () => {
        expect(pvpYieldScale).toBe(2.5);
    });

    it("scales every material in the zone, and no finished supply", () => {
        expect(readYieldCount(inWedge, Material.Blackwood, 6, 0)).toBe(15);
        expect(readYieldCount(inWedge, Material.Ember, 4, 0)).toBe(10);
        expect(readYieldCount(inWedge, Material.Wood, 8, 0)).toBe(20);
        expect(readYieldCount(inWedge, Material.Ore, 8, 0)).toBe(20);
        expect(readYieldCount(inWedge, Material.Sulfur, 4, 0)).toBe(10);
        expect(readYieldCount(inWedge, Material.Heartwood, 2, 0)).toBe(5);
        expect(readYieldCount(inWedge, HealItem.Bandage, 1, 0)).toBe(1);
        expect(readYieldCount(inWedge, HealItem.Tonic, 1, 0)).toBe(1);
        expect(readYieldCount(outsideWedge, Material.Sulfur, 6, 0)).toBe(6);
    });

    it("yields 1 times in the dark outside the zone, and in the bowl", () => {
        expect(readYieldCount(outsideWedge, Material.Sulfur, 6, 0)).toBe(6);
        expect(readYieldCount(pastLine(270, -30), Material.Sulfur, 6, 0)).toBe(
            6,
        );
    });

    it("rounds a part of one up by its share, so one sulfur gives 2.5 on average", () => {
        expect(readYieldCount(inWedge, Material.Sulfur, 1, 0.49)).toBe(3);
        expect(readYieldCount(inWedge, Material.Sulfur, 1, 0.5)).toBe(2);
        let total = 0;
        const draws = 1_000;
        for (let index = 0; index < draws; index++)
            total += readYieldCount(
                inWedge,
                Material.Sulfur,
                1,
                (index + 0.5) / draws,
            );
        expect(total / draws).toBeCloseTo(2.5, 2);
    });
});
