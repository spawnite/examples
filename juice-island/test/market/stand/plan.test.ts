import { CanvasTexture } from "three";
import { expect, it } from "vitest";
import { createMarks } from "../../../src/market/guidance/marks";
import { MarketSite } from "../../../src/market/market";
import {
    findPlannedStall,
    planMaterial,
    planOrder,
} from "../../../src/market/stand/plan";

it("shows the next stall to build on its plot, the register from the start", () => {
    expect([0, 1, 2, 5].map((built) => findPlannedStall({ built }))).toEqual([
        MarketSite.Till,
        MarketSite.Shelf,
        undefined,
        undefined,
    ]);
});

it("never covers the price mat or the payment ticks in front of it", () => {
    const map = new CanvasTexture(document.createElement("canvas"));
    const marks = createMarks({ map, cells: new Map() }, true);
    expect(planOrder).toBeLessThan(marks.mesh.renderOrder);
    expect(planMaterial.depthWrite).toBe(false);
    marks.dispose();
    map.dispose();
});
