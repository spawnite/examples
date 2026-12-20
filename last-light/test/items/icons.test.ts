// @vitest-environment node
import { existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { findItem, listItems } from "@spawnite/engine/inventory";
import { Material } from "../../src/gathering/kinds";
import "../../src/game";
import { resinItem } from "../../src/gathering/kinds";
import { readFinishedPictureFile } from "../../src/items/gunPictures";
import {
    flarePicture,
    ItemArt,
    itemPictures,
    readItemIcon,
    thingPictures,
    waitingPictures,
} from "../../src/items/icons";
import { weaponIds } from "../../src/weapons/arms";
import { GunFinish } from "../../src/weapons/gunFinish";

const folder = fileURLToPath(
    new URL("../../public/assets/ui/items/", import.meta.url),
);

describe("the item pictures", () => {
    it("maps every item to a picture file that exists", () => {
        const missing = Object.values({
            ...itemPictures,
            ...thingPictures,
        }).filter((file) => !existsSync(`${folder}${file}`));
        expect(missing).toEqual([]);
    });

    it("draws a picture for every item the game registers, or names it as keeping its glyph", () => {
        const glyphs = [
            resinItem,
            "stone",
            "lantern-fitting",
            "stone-facing",
            "blackwood-facing",
            "lamp-2",
            "lamp-3",
            "lamp-4",
            "top-lamp",
            "finished-claim",
            //  Retired: a stored stack loads and leaves the bag.
            "watch-lens",
            "bow",
            "blackwood-bow",
            "timber-arrow",
            "scoped-rifle",
            "spear",
            "resin-spear",
            "best-spear",
            "spike-row",
        ];
        const bare = listItems().filter(
            (item) =>
                !Object.hasOwn(itemPictures, item) && !glyphs.includes(item),
        );
        expect(bare).toEqual([]);
        expect(glyphs.filter((item) => !findItem(item))).toEqual([]);
    });

    it("maps only items the game registers", () => {
        const unknown = Object.keys(itemPictures).filter(
            (item) => !findItem(item),
        );
        expect(unknown).toEqual([]);
    });

    it("names no item's picture as a thing's", () => {
        expect(
            Object.keys(thingPictures).filter((thing) => findItem(thing)),
        ).toEqual([]);
        expect(readItemIcon("chest", "gift")).toBe(
            "/assets/ui/items/chest.webp",
        );
    });

    it("draws every picture in the folder, each gun tier's in every finish included, or names it as waiting for its item", () => {
        const used = new Set([
            ...Object.values(itemPictures),
            ...Object.values(thingPictures),
            ...waitingPictures,
            flarePicture.split("/").at(-1),
            ...weaponIds.flatMap((gun) =>
                Object.values(GunFinish).map((finish) =>
                    readFinishedPictureFile(itemPictures[gun] ?? "", finish),
                ),
            ),
        ]);
        const stray = readdirSync(folder).filter((file) => !used.has(file));
        expect(stray).toEqual([]);
        expect(
            waitingPictures.filter((file) => !existsSync(`${folder}${file}`)),
        ).toEqual([]);
    });

    it("gives each registered item its picture as its icon", () => {
        const drawn = Object.keys(itemPictures).filter(
            (item) => findItem(item)?.icon !== readItemIcon(item, ""),
        );
        expect(drawn).toEqual([]);
        expect(findItem(Material.Wood)?.icon).toBe(
            "/assets/ui/items/wood.webp",
        );
    });

    it("keeps an item's flat picture in the flat set, and where it has no picture", () => {
        expect(readItemIcon(Material.Wood, "timber", ItemArt.Flat)).toBe(
            "timber",
        );
        expect(readItemIcon("spear", "lance", ItemArt.Painted)).toBe("lance");
        expect(readItemIcon("constructor", "fitting")).toBe("fitting");
        expect(readItemIcon("__proto__", "fitting")).toBe("fitting");
    });
});
