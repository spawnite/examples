// @vitest-environment node
import {
    equipProduct,
    findGroundHeight,
    ProductOwnership,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    setOwnedProductsForTest,
} from "@spawnite/engine/testing";
import { afterEach, expect } from "vitest";
import { game } from "../src/tapGame";
import { isInZone, mooring, sandbar, trailFootprint } from "../src/land/layout";
import models from "../src/models.json";
import { findOutfitModel } from "../src/cosmetics/outfits";
import {
    boatModels,
    listPlayerBoats,
    readBoatAnchor,
} from "../src/cosmetics/playerBoats";
import { boatSlot, outfitSlot, products } from "../src/products";
import { mountIslandGround } from "./views/ground";

//  What the island sells: each outfit and each boat has a body to draw,
//  a boat lies at anchor only while its player wears it and owns it, and
//  every anchor is open water.

const { plugins, worldSaves } = game;

let ground: Awaited<ReturnType<typeof mountIslandGround>> | undefined;
afterEach(async () => {
    await ground?.remove();
    ground = undefined;
});

it("draws a model the game holds for every outfit and every boat it sells", () => {
    for (const [key, product] of Object.entries(products)) {
        const model =
            product.slot === outfitSlot
                ? findOutfitModel(key)
                : (boatModels as Record<string, string>)[key];
        expect(model && model in models, key).toBe(true);
    }
    expect(findOutfitModel(null)).toBeNull();
    expect(findOutfitModel("sunsetSkiff")).toBeNull();
});

it("anchors a boat for the player who wears one, and none once it is taken back", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins, worldSaves, products });
    const { world, step } = made;
    const ada = addPlayer(world, {
        name: "Ada",
        owned: { sunsetSkiff: ProductOwnership.Bought },
    });
    addPlayer(world, { name: "Bo" });
    expect(listPlayerBoats(world)).toEqual([]);

    expect(
        runAuthoritativeSystemForTest(made, (now) =>
            equipProduct(now, ada, "sunsetSkiff"),
        ),
    ).toBeNull();
    const boats = listPlayerBoats(world);
    expect(boats.map((boat) => boat.model)).toEqual(["sunset-skiff"]);

    //  A refund: the platform's newer answer holds no skiff.
    setOwnedProductsForTest(world, ada, {});
    step();
    expect(listPlayerBoats(world)).toEqual([]);
});

it("anchors every boat in open water, clear of the trading boat, the trail and each other", async () => {
    ground = await mountIslandGround();
    //  As many anchors as a room holds players.
    const anchors = Array.from({ length: 8 }, (_, index) =>
        readBoatAnchor(index),
    );
    for (const [x, z] of anchors) {
        //  The skiff draws 0.35 m at the island's half size of the hull.
        const height = findGroundHeight(ground.world, { x, z });
        expect(height, `${x}, ${z}`).toBeLessThan(-0.6);
        for (const zone of [mooring, sandbar, ...trailFootprint])
            expect(isInZone(zone, x, z, 3), `${x}, ${z}`).toBe(false);
    }
    for (const [index, [x, z]] of anchors.entries())
        for (const [otherX, otherZ] of anchors.slice(index + 1))
            expect(Math.hypot(x - otherX, z - otherZ)).toBeGreaterThan(3.5);
    expect(boatSlot).toBe("boat");
});
