// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import {
    gunFinishPrice,
    gunFinishSlot,
    keeperOutfitSlot,
    products,
    trapperPrice,
} from "../src/products";

//  What Last Light sells and gives subscribers, and the line that keeps
//  them looks: only the files that draw or sell a look refer to what a
//  player owns or wears, or to the body colours an outfit sets. A scan of
//  the source by name, so a rule that reached an outfit another way would
//  pass it: review holds the rest.

const source = fileURLToPath(new URL("../src", import.meta.url));

/** Every source file under `folder`, by its path from `src`. */
function listSource(folder: string): string[] {
    return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
        const path = join(folder, entry.name);
        if (entry.isDirectory()) return listSource(path);
        return /\.tsx?$/.test(entry.name)
            ? [relative(source, path).split(sep).join("/")]
            : [];
    });
}

/** A read of what a player owns or wears, of the outfit a creator tries
 *  on, of the body colours an outfit draws, or an import of the game's products or of what a keeper wears. */
const productRead =
    /\b(readEquippedProduct|useEquippedProduct|ownsProduct|readProductOwnership|EquippedProductsTrait|EquippedProductChangedEvent|useProducts|useSubscription|isSubscriberBenefitAllowed|BodyColorsTrait|readCharacterAppearance|setCharacterAppearance|TriedOnOutfitTrait)\b|from ["'][./]*(?:products|outfits\/outfits|outfits|outfits\/useOutfitLook|useOutfitLook)["']/;

/** The files that sell a look, draw one or hand the products over; the
 *  declaration itself reads nothing. */
const lookFiles = [
    "app/app.tsx",
    "outfits/KeeperView.tsx",
    "outfits/outfits.plugin.ts",
    "outfits/outfits.ts",
    "outfits/tryOn.ts",
    "outfits/useLooksDoor.ts",
    "outfits/useOutfitLook.ts",
    "scenes/GameMap.tsx",
    "weapons/gunFinish.ts",
    "woodsman/Pack.tsx",
];

const publicFolder = fileURLToPath(new URL("../public", import.meta.url));

it("gives subscribers the Pine Warden and sells the Trapper, both durable in the one outfit slot", () => {
    expect(products.pineWarden).toMatchObject({
        kind: "durable",
        subscribers: "exclusive",
        slot: keeperOutfitSlot,
    });
    expect(products.pineWarden).not.toHaveProperty("price");
    //  The price set for launch.
    expect(trapperPrice).toBe(250);
    expect(products.trapper).toMatchObject({
        kind: "durable",
        price: trapperPrice,
        slot: keeperOutfitSlot,
    });
});

it("sells the Ember Line and the Bone, both durable in the one gun finish slot", () => {
    //  The price set for launch.
    expect(gunFinishPrice).toBe(250);
    for (const product of [products.emberLine, products.bone])
        expect(product).toMatchObject({
            kind: "durable",
            price: gunFinishPrice,
            slot: gunFinishSlot,
        });
});

it("tells the standard shop what each gun finish is: a line that says it changes no rule of play, its category, both guns and In play, and Equip", () => {
    for (const product of [products.emberLine, products.bone]) {
        const description = product.description ?? "";
        const images = product.images ?? [];
        expect(description.length).toBeLessThanOrEqual(120);
        expect(description).toMatch(/never your play\.$/);
        expect(product).toMatchObject({
            category: "Gun finishes",
            equipVerb: "equip",
        });
        expect(images.map(({ label }) => label)).toEqual([
            "Revolver",
            "Rifle",
            "In play",
        ]);
        for (const { src } of [...images, { src: product.icon }])
            expect(existsSync(join(publicFolder, src))).toBe(true);
    }
    expect(products.emberLine.images?.[0]?.src).toBe(
        "products/ember-line.webp",
    );
    expect(products.bone.images?.[0]?.src).toBe("products/bone.webp");
});

it("tells the standard shop what each outfit is: a line that says it changes no rule of play, its category, the player's own keeper wearing it, its pack, front and in-play pictures, and Wear", () => {
    for (const product of [products.pineWarden, products.trapper]) {
        const description = product.description ?? "";
        const images = product.images ?? [];
        expect(description.length).toBeLessThanOrEqual(120);
        expect(description).toMatch(/never your play\.$/);
        expect(product).toMatchObject({
            category: "Outfits",
            equipVerb: "wear",
            preview: { kind: "character" },
        });
        expect(images.map(({ label }) => label)).toEqual([
            "Pack",
            "Front",
            "In play",
        ]);
        for (const { src } of images)
            expect(existsSync(join(publicFolder, src))).toBe(true);
    }
    expect(products.pineWarden.images?.[0]?.src).toBe(
        "products/pine-warden.webp",
    );
    expect(products.trapper.images?.[0]?.src).toBe("products/trapper.webp");
});

it("reads what a player owns or wears only where an outfit is sold or drawn, so no rule of play reads it", () => {
    const readers = listSource(source)
        .filter((path) =>
            productRead.test(readFileSync(join(source, path), "utf8")),
        )
        .sort();
    expect(readers).toEqual(lookFiles);
});
