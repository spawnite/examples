import {
    createQuery,
    defineSave,
    defineTrait,
    findEntity,
    readTrait,
    type World,
} from "@spawnite/engine/core";
import { Palette } from "./palettes";

//  The island's brand's record, apart from its rules in brand.ts, so the
//  press reads the label it pours with and brand.ts reads the fruit table
//  with no import cycle between them.

/** The brand: its name, filtered for everyone as it was set, the label's
 *  palette, and the signature juice's good, or "" for none. */
export const BrandTrait = defineTrait("islandBrand", {
    name: "",
    palette: (): Palette => Palette.Classic,
    signature: "",
});

export const brandSaves = defineSave({
    scopes: ["world"],
    each: BrandTrait,
    version: 1,
});

const brandQuery = createQuery(BrandTrait);

/** The sign's entity, which holds the brand, or undefined before the
 *  island mounts. */
export function findBrand(world: World) {
    return findEntity(world, brandQuery);
}

export function readBrand(world: World) {
    const brand = findBrand(world);
    return (brand && readTrait(brand, BrandTrait)) || undefined;
}
