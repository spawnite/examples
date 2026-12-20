// @vitest-environment node
import { expect, it } from "vitest";
import {
    apexGtSetup,
    nightTideSetup,
    stockSetup,
} from "../../../src/hud/carPreview/showroomSetup";
import { inspectionSetups } from "../../../src/hud/shop/inspectionSetups";

it("lights the Garage and Shop on the same studio floor, opposite their menus", () => {
    expect(stockSetup.studio).toBeTruthy();
    expect(stockSetup.place).toEqual(inspectionSetups.predator.place);
    expect(stockSetup.key).toEqual(inspectionSetups.predator.key);
    for (const [garage, shop] of [
        [apexGtSetup, inspectionSetups.predator],
        [nightTideSetup, inspectionSetups.nightTide],
    ]) {
        expect(garage.studio).toBe(shop.studio);
        expect(garage.key).toEqual(shop.key);
        expect(garage.secondary).toEqual(shop.secondary);
        expect(garage.place).toEqual(shop.place);
        expect(garage.frameX).toBeGreaterThan(0);
        expect(shop.frameX).toBeLessThan(0);
    }
});

it("gives each item its own rim colour and keeps Pearl Bloom on the wide shot", () => {
    const tints = new Set<string>();
    for (const setup of Object.values(inspectionSetups)) {
        expect(setup.secondary.color).toBe(setup.studio);
        tints.add(setup.secondary.color);
    }
    expect(tints.size).toBe(3);
    expect(inspectionSetups.pearlBloom.isEffect).toBe(true);
});
