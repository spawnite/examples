// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ProductOwnership } from "@spawnite/engine";
import { readLossId, readLossText } from "../../../src/hud/carShop/losses";
import { notInDeck } from "../../../src/hud/carShop/words";

//  What the shop and the garage tell a player once about a worn product
//  the platform took back, saying only what the loss proves.

const plusBody = {
    slot: "body",
    key: "nightTide",
    heldBy: ProductOwnership.Subscription,
    isTold: false,
    revision: 3,
} as const;

describe("readLossText", () => {
    it("names a Plus item with no cause", () => {
        //  No read says whether the player still subscribes: the item may
        //  have left Plus, or the game left it, or the membership ended.
        expect(readLossText(plusBody, "Night Tide")).toBe(
            notInDeck.plusLoss("Night Tide"),
        );
        expect(
            readLossText(
                { ...plusBody, slot: "pointEffect", key: "pearlBloom" },
                "Pearl Bloom",
            ),
        ).toBe(notInDeck.plusLoss("Pearl Bloom"));
    });

    it("names a refunded product", () => {
        expect(
            readLossText(
                { ...plusBody, heldBy: ProductOwnership.Bought },
                "Predator",
            ),
        ).toBe(notInDeck.refunded("Predator"));
    });
});

describe("readLossId", () => {
    it("names a loss by its slot, key and revision", () => {
        expect(readLossId(plusBody)).toBe("body/nightTide/3");
        expect(readLossId({ ...plusBody, revision: 4 })).not.toBe(
            readLossId(plusBody),
        );
    });
});
