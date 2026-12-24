// @vitest-environment node
import { equipProduct, ProductOwnership } from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    setOwnedProductsForTest,
} from "@spawnite/engine/testing";
import { expect } from "vitest";
import {
    createGroundSurface,
    GroundHeightsBlend,
    loadMap,
    readMap,
    requireHeightfieldMap,
} from "@spawnite/engine";
import { game } from "../../src/game";
import models from "../../src/models.json";
import { boatScale, marketSpots, readBoatBerth } from "../../src/market/layout";
import { listMarketBoats } from "../../src/market/MarketBoats";
import { readMarketHeights } from "../../src/market/shore";
import { products } from "../../src/products";

const { plugins, worldSaves } = game;

it("moors the skiff its player bought and put on, and none for a friend without one", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins, worldSaves, products });
    const { world, step } = made;
    const ada = addPlayer(world, {
        name: "Ada",
        owned: { sunsetSkiff: ProductOwnership.Bought },
    });
    const ben = addPlayer(world, { name: "Ben" });
    const equip = (player: typeof ada) =>
        runAuthoritativeSystemForTest(made, (now) =>
            equipProduct(now, player, "sunsetSkiff"),
        );
    expect(listMarketBoats(world)).toEqual([]);
    expect(equip(ben)).not.toBeNull();
    expect(listMarketBoats(world)).toEqual([]);

    expect(equip(ada)).toBeNull();
    const boats = listMarketBoats(world);
    expect(boats.map(({ model }) => model)).toEqual(["sunset-skiff"]);
    expect(readBoatBerth(boats[0].anchor)).toEqual([boats[0].x, boats[0].z]);

    // A refund takes the boat away.
    setOwnedProductsForTest(world, ada, {});
    step();
    expect(listMarketBoats(world)).toEqual([]);
});

it("keeps the first two boats at the water's edge and the rest afloat, clear of the pier, the ferry and the next boat", async () => {
    await loadMap("island");
    const map = requireHeightfieldMap(readMap("island"), "island");
    const ground = createGroundSurface(map, undefined, {
        groundHeights: [
            {
                height: readMarketHeights(map),
                blend: GroundHeightsBlend.Min,
                ignoreMapPaint: true,
            },
        ],
    });
    const { min, max } = models["sunset-skiff"].bounds;
    const length = boatScale * (max[2] - min[2]);
    // An island holds 20 players.
    const berths = Array.from({ length: 20 }, (_, index) =>
        readBoatBerth(index),
    );
    for (const [index, [x, z]] of berths.entries()) {
        // The painted sea hides the keel, so the water only has to be there.
        for (const end of [-0.5, 0, 0.5])
            expect(
                ground.readHeightAt({ x: x + end * length, z }),
                `${x}, ${z}`,
            ).toBeLessThan(index < 2 ? 0.08 : -0.15);
        // The pier and the ferry beside it reach from -15.6 to -10.7.
        const [pier] = marketSpots.ferry;
        expect(x + length / 2 < pier - 1.6 || x - length / 2 > pier + 3.6).toBe(
            true,
        );
        for (const [otherX, otherZ] of berths.slice(index + 1))
            expect(Math.hypot(x - otherX, z - otherZ)).toBeGreaterThan(length);
    }
});
