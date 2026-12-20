// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    characterAdventurer,
    characterAdventurerCaptain,
    characterAdventurerFarmer,
    characterAdventurerScarecrow,
    characterAdventurerScarecrowMillpond,
} from "@spawnite/assets/sprites";
import { PlayerBody } from "../../src/farm/combat";
import {
    defaultChoice,
    findOutfitChoice,
    readAdventurerLook,
} from "../../src/farm/outfits";
import { requireAppearanceSheet } from "../../src/kits/diorama-village";
import type { OutfitProduct } from "../../src/farm/outfits";
import { BodyKind, readBodyKind } from "../../src/views/Characters";

/** The sheet a player wearing `product` fights in. */
const readFightingSheet = (product: OutfitProduct | null) =>
    requireAppearanceSheet(readAdventurerLook(findOutfitChoice(product)));

describe("the body a player wears", () => {
    it("is the adventurer's armed on foot and the farmer's unarmed or riding, whatever the outfit", () => {
        const body = PlayerBody.Adventurer;
        expect(readBodyKind({ isArmed: true, isMounted: false, body })).toBe(
            BodyKind.Adventurer,
        );
        expect(readBodyKind({ isArmed: false, isMounted: false, body })).toBe(
            BodyKind.Farmer,
        );
        expect(readBodyKind({ isArmed: true, isMounted: true, body })).toBe(
            BodyKind.Farmer,
        );
    });

    it("fights in the adventurer's own sheet with the outfit slot empty", () => {
        expect(readAdventurerLook(defaultChoice)).not.toHaveProperty("hat");
        expect(readFightingSheet(null).image).toBe(characterAdventurer);
    });

    it("fights in the adventurer's sheet dressed in each outfit sold, every frame of the adventurer's there", () => {
        const dressed = {
            farmerHarvest: characterAdventurerFarmer,
            farmerTwilight: characterAdventurerFarmer,
            farmerBrookside: characterAdventurerFarmer,
            farmerEvergreen: characterAdventurerFarmer,
            captain: characterAdventurerCaptain,
            scarecrow: characterAdventurerScarecrow,
            scarecrowMillpond: characterAdventurerScarecrowMillpond,
        } as const satisfies Record<OutfitProduct, string>;
        const own = readFightingSheet(null);
        for (const [product, image] of Object.entries(dressed)) {
            const sheet = readFightingSheet(product as OutfitProduct);
            expect(sheet.image, product).toBe(image);
            expect(Object.keys(sheet.clips), product).toEqual(
                Object.keys(own.clips),
            );
            expect(sheet.frames.length, product).toBe(own.frames.length);
        }
    });

    it("dresses the farmer's three bought colours and the subscribers' Evergreen in their own tunic colour", () => {
        const recolors = (
            [
                "farmerHarvest",
                "farmerTwilight",
                "farmerBrookside",
                "farmerEvergreen",
            ] as const
        ).map((product) => JSON.stringify(readFightingSheet(product).recolor));
        expect(new Set(recolors).size).toBe(4);
        expect(recolors).not.toContain(undefined);
    });
});
