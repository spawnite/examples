// @vitest-environment node
import {
    EquipRefusal,
    equipProduct,
    ownsProduct,
    ProductOwnership,
    readEquippedProduct,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    addPlayer,
    it,
    runAuthoritativeSystemForTest,
    setOwnedProductsForTest,
} from "@spawnite/engine/testing";
import {
    characterCaptain,
    characterScarecrow,
    characterScarecrowMillpond,
} from "@spawnite/assets/sprites";
import { describe, expect } from "vitest";
import { Color } from "three";
import {
    defaultChoice,
    findOutfitChoice,
    outfits,
    readOutfitLook,
    readRequiredProduct,
    readSwatch,
    readWornOutfit,
    requireOutfitSheet,
} from "../../src/farm/outfits";
import { freeSwatches, outfitSlot, products } from "../../src/products";

describe("the farm's products", () => {
    it("sells the farmer's three colours at 50 Spawnites, gives subscribers a fourth, the two whole outfits at 300 and the Scarecrow's second colour at 50, each a durable product in the outfit slot, and the horse at 500 in none", () => {
        expect(
            Object.entries(products).map(([key, product]) => ({
                key,
                kind: product.kind,
                price: product.price,
                slot: product.slot,
            })),
        ).toEqual([
            {
                key: "farmerHarvest",
                kind: "durable",
                price: 50,
                slot: "outfit",
            },
            {
                key: "farmerTwilight",
                kind: "durable",
                price: 50,
                slot: "outfit",
            },
            {
                key: "farmerBrookside",
                kind: "durable",
                price: 50,
                slot: "outfit",
            },
            {
                key: "farmerEvergreen",
                kind: "durable",
                price: undefined,
                slot: "outfit",
            },
            { key: "captain", kind: "durable", price: 300, slot: "outfit" },
            { key: "scarecrow", kind: "durable", price: 300, slot: "outfit" },
            {
                key: "scarecrowMillpond",
                kind: "durable",
                price: 50,
                slot: "outfit",
            },
            { key: "horse", kind: "durable", price: 500, slot: undefined },
        ]);
    });

    it("lists every product of the outfit slot as one outfit's colour, and the farmer's own blue as free", () => {
        const listed = outfits.flatMap((outfit) =>
            outfit.colours.map((colour) => colour.product),
        );
        expect(listed).toEqual([
            null,
            ...Object.entries(products)
                .filter(([, product]) => product.slot === outfitSlot)
                .map(([key]) => key),
        ]);
        expect(readOutfitLook(defaultChoice)).toMatchObject({
            kind: "farmer",
            topColor: "blue",
        });
    });

    it("dresses the farmer in the captain's and each of the scarecrow's own drawn sheets", () => {
        for (const [product, kind, image] of [
            ["captain", "captain", characterCaptain],
            ["scarecrow", "scarecrow", characterScarecrow],
            ["scarecrowMillpond", "scarecrow", characterScarecrowMillpond],
        ] as const) {
            const choice = findOutfitChoice(product);
            expect(choice.colour.product).toBe(product);
            expect(readOutfitLook(choice).kind).toBe(kind);
            const sheet = requireOutfitSheet(choice);
            expect(sheet.recolor).toBeUndefined();
            expect(sheet.image).toBe(image);
        }
    });

    it("needs the outfit owned for a colour beside the one a sold outfit comes in, and nothing for the farmer's colours", () => {
        expect(readRequiredProduct(findOutfitChoice("scarecrowMillpond"))).toBe(
            "scarecrow",
        );
        for (const product of [
            null,
            "farmerHarvest",
            "captain",
            "scarecrow",
        ] as const)
            expect(readRequiredProduct(findOutfitChoice(product))).toBeNull();
    });
});

describe("what the farmer wears", () => {
    it("dresses the farmer in the outfit the slot holds, and in his own blue once the player no longer owns it", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ products });
        const { world, step } = made;
        const player = addPlayer(world, {
            name: "Ada",
            owned: { farmerTwilight: ProductOwnership.Bought },
        });
        const worn = () =>
            readOutfitLook(
                findOutfitChoice(
                    readEquippedProduct(world, player, outfitSlot),
                ),
            );
        expect(worn().topColor).toBe("blue");

        expect(
            runAuthoritativeSystemForTest(made, (now) =>
                equipProduct(now, player, "farmerTwilight"),
            ),
        ).toBeNull();
        expect(worn().topColor).toBe("plum");

        //  A refund: the platform's newer answer holds no outfit.
        setOwnedProductsForTest(world, player, {});
        step();
        expect(worn().topColor).toBe("blue");
    });

    it("refuses an outfit the player does not own, and keeps the farmer's blue", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ products });
        const player = addPlayer(made.world, { name: "Bo" });
        expect(
            runAuthoritativeSystemForTest(made, (now) =>
                equipProduct(now, player, "farmerHarvest"),
            ),
        ).toBe("not-owned");
        expect(
            findOutfitChoice(
                readEquippedProduct(made.world, player, outfitSlot),
            ),
        ).toEqual(defaultChoice);
    });
});

describe("the farmer's outfit in Evergreen, the subscribers' own", () => {
    it("is exclusive to subscribers, sells at no price, and is the farmer's fourth colour", () => {
        expect(products.farmerEvergreen).toMatchObject({
            kind: "durable",
            subscribers: "exclusive",
            slot: outfitSlot,
        });
        expect(products.farmerEvergreen).not.toHaveProperty("price");
        const choice = findOutfitChoice("farmerEvergreen");
        expect(choice.outfit.id).toBe("farmer");
        expect(readOutfitLook(choice).topColor).toBe("green");
        expect(readRequiredProduct(choice)).toBeNull();
    });

    it("dresses a subscriber in it, and the farmer's blue once the subscription ends", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ products });
        const player = addPlayer(made.world, {
            name: "Ada",
            owned: { farmerEvergreen: ProductOwnership.Subscription },
        });
        expect(ownsProduct(made.world, player, "farmerEvergreen")).toBe(true);
        expect(
            runAuthoritativeSystemForTest(made, (now) =>
                equipProduct(now, player, "farmerEvergreen"),
            ),
        ).toBeNull();
        expect(readWornOutfit(made.world, player).colour.name).toBe(
            "Evergreen",
        );

        setOwnedProductsForTest(made.world, player, {});
        made.step();
        expect(readWornOutfit(made.world, player)).toEqual(defaultChoice);
    });

    it("refuses it to a player who does not subscribe, whatever else they bought", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ products });
        const player = addPlayer(made.world, {
            name: "Bo",
            owned: { farmerHarvest: ProductOwnership.Bought },
        });
        expect(ownsProduct(made.world, player, "farmerEvergreen")).toBe(false);
        expect(
            runAuthoritativeSystemForTest(made, (now) =>
                equipProduct(now, player, "farmerEvergreen"),
            ),
        ).toBe("not-owned");
        expect(readWornOutfit(made.world, player)).toEqual(defaultChoice);
    });
});

describe("the Scarecrow in Millpond, worn only with the Scarecrow owned", () => {
    /** What `player` wears, as every place that draws the player reads
     *  it. */
    const readWorn = (world: World, player: Entity) =>
        readWornOutfit(world, player).colour.product;

    it("wears Millpond with both owned, and refuses it with Millpond alone", ({
        createTestWorld,
    }) => {
        for (const [owned, worn, refusal] of [
            [["scarecrowMillpond", "scarecrow"], "scarecrowMillpond", null],
            [["scarecrowMillpond"], null, EquipRefusal.RequiredNotOwned],
        ] as const) {
            const made = createTestWorld({ products });
            const player = addPlayer(made.world, {
                name: "Ada",
                owned: Object.fromEntries(
                    owned.map((key) => [key, ProductOwnership.Bought]),
                ),
            });
            expect(
                runAuthoritativeSystemForTest(made, (now) =>
                    equipProduct(now, player, "scarecrowMillpond"),
                ),
            ).toBe(refusal);
            expect(readWorn(made.world, player)).toBe(worn);
        }
    });

    it("wears the Scarecrow alone in its patchwork, and the farmer's blue with neither", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ products });
        const owner = addPlayer(made.world, {
            name: "Bo",
            owned: { scarecrow: ProductOwnership.Bought },
        });
        const neither = addPlayer(made.world, { name: "Cy" });
        runAuthoritativeSystemForTest(made, (now) =>
            equipProduct(now, owner, "scarecrow"),
        );
        expect(readWorn(made.world, owner)).toBe("scarecrow");
        expect(readWorn(made.world, neither)).toBeNull();
    });

    it("keeps Millpond owned and not worn once the Scarecrow is refunded, and wears it again once the Scarecrow is bought back", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ products });
        const { world, step } = made;
        const both = {
            scarecrow: ProductOwnership.Bought,
            scarecrowMillpond: ProductOwnership.Bought,
        };
        const player = addPlayer(world, { name: "Di", owned: both });
        runAuthoritativeSystemForTest(made, (now) =>
            equipProduct(now, player, "scarecrowMillpond"),
        );
        expect(readWorn(world, player)).toBe("scarecrowMillpond");

        setOwnedProductsForTest(world, player, {
            scarecrowMillpond: ProductOwnership.Bought,
        });
        step();
        expect(readWorn(world, player)).toBeNull();
        expect(ownsProduct(world, player, "scarecrowMillpond")).toBe(true);

        setOwnedProductsForTest(world, player, both);
        step();
        expect(readWorn(world, player)).toBe("scarecrowMillpond");
    });
});

/** A swatch `readSwatch` reads, `rgb(r g b)`, as the shop takes it,
 *  `#rrggbb`. */
const writeHex = (swatch: string) =>
    `#${(swatch.match(/\d+/g) ?? [])
        .map((channel) => Number(channel).toString(16).padStart(2, "0"))
        .join("")}`;

describe("a colour's swatch", () => {
    it("is each Scarecrow drawing's own main tunic tone, which no recolor dresses", () => {
        expect(readSwatch(findOutfitChoice("scarecrow"))).toBe(
            "rgb(102 130 162)",
        );
        expect(readSwatch(findOutfitChoice("scarecrowMillpond"))).toBe(
            "rgb(81 148 147)",
        );
    });

    it("is the swatch the shop shows for each sold colour of an outfit sold in several, so the swatch and the shirt cannot drift apart", () => {
        const declared = Object.fromEntries(
            Object.entries(products).map(([key, product]) => [
                key,
                "swatch" in product ? product.swatch : undefined,
            ]),
        );
        const expected = Object.fromEntries(
            Object.keys(products).map((key) => {
                const choice = findOutfitChoice(key);
                const isColour =
                    choice.colour.product === key &&
                    choice.outfit.colours.length > 1;
                return [
                    key,
                    isColour
                        ? {
                              group: `${choice.outfit.name}'s outfit`,
                              label: choice.colour.name,
                              color: writeHex(readSwatch(choice)),
                          }
                        : undefined,
                ];
            }),
        );
        expect(declared).toEqual(expected);
    });

    it("is the free swatch the shop shows for the farmer's own blue, which sells no product", () => {
        expect(defaultChoice.colour.product).toBeNull();
        expect(freeSwatches.map(({ swatch }) => swatch)).toEqual([
            {
                group: `${defaultChoice.outfit.name}'s outfit`,
                label: defaultChoice.colour.name,
                color: writeHex(readSwatch(defaultChoice)),
            },
        ]);
    });

    it("is the farmer's drawn tunic in the recolor his sprite wears", () => {
        expect(readSwatch(defaultChoice)).toBe("rgb(76 123 164)");
        const twilight = findOutfitChoice("farmerTwilight");
        const swatch = readSwatch(twilight);
        const [red, green, blue] = (swatch.match(/\d+/g) ?? []).map(Number);
        const hue = new Color(red / 255, green / 255, blue / 255).getHSL({
            h: 0,
            s: 0,
            l: 0,
        }).h;
        //  The plum the sprite's recolor sets, 0.806, read from sRGB bytes
        //  as linear, which moves a hue a little.
        expect(swatch).not.toBe(readSwatch(defaultChoice));
        expect(hue).toBeGreaterThan(0.75);
        expect(hue).toBeLessThan(0.85);
    });
});
