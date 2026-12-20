import { expect, it } from "vitest";
import { saleSites } from "../../src/land/forSale";
import { isInZone } from "../../src/land/layout";
import { readSaleRingSpot, saleRingReach } from "../../src/views/PressMarks";

//  A tap anywhere in a sale's zone opens its purchase, as
//  `findGroundTarget` reads it, so the ring a player sees there must lie
//  whole inside that zone, the chosen ring's outer edge included.

it("draws each sale's ring inside the ground a tap there buys", () => {
    for (const site of saleSites) {
        const [x, z] = readSaleRingSpot(site);
        for (let turn = 0; turn < 16; turn++) {
            const radians = (turn / 16) * Math.PI * 2;
            const rimX = x + Math.cos(radians) * saleRingReach;
            const rimZ = z + Math.sin(radians) * saleRingReach;
            expect(isInZone(site.zone, rimX, rimZ)).toBe(true);
        }
    }
});
