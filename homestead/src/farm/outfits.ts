import {
    readEquippedProduct,
    type Entity,
    type ProductKeyInSlot,
    type World,
} from "@spawnite/engine";
import { recolorPixels, type PlayerAppearance } from "../kits/diorama-village";
import {
    CharacterPreset,
    defineCharacterSheet,
    type CharacterSheet,
} from "../kits/diorama-village/characters";
import type { ClothRamp } from "../kits/diorama-village/painters/characters";
import { outfitSlot, products } from "../products";
import { playerAppearance } from "../combat/adventurer";
import {
    requireRiddenSheet,
    type HorseSheet,
    type RiderPreset,
} from "./horseSheets";

/** A product the outfit slot holds. */
export type OutfitProduct = ProductKeyInSlot<typeof outfitSlot>;

/** One colour an outfit comes in: its name, the cloth it dresses the top
 *  in, and the product that sells it, or null for the one it comes in. */
export interface OutfitColour {
    name: string;
    cloth: ClothRamp;
    product: OutfitProduct | null;
}

/** An outfit the shop sells: its name, the look it dresses the
 *  farmer in, which the horse has a sheet of seated, and its colours, the
 *  first the one it comes in. */
export interface Outfit {
    id: string;
    name: string;
    preset: RiderPreset;
    colours: readonly [OutfitColour, ...OutfitColour[]];
}

/** The farmer's seed, which picks his drawing. */
const farmerSeed = 7;

//  Hay Day's farmer wears blue denim; the farmer preset's green, brown
//  and ochre tunics hid the player in the meadow's grass and the wheat.
/** The outfits, the farmer's own first. */
export const outfits: readonly Outfit[] = [
    {
        id: "farmer",
        name: "Farmer",
        preset: CharacterPreset.Farmer,
        colours: [
            { name: "Meadow", cloth: "blue", product: null },
            { name: "Harvest", cloth: "red", product: "farmerHarvest" },
            { name: "Twilight", cloth: "plum", product: "farmerTwilight" },
            { name: "Brookside", cloth: "teal", product: "farmerBrookside" },
            { name: "Evergreen", cloth: "green", product: "farmerEvergreen" },
        ],
    },
    //  A whole outfit is its own drawing in one colour, so the shop
    //  shows it with no swatches.
    {
        id: "captain",
        name: "Captain",
        preset: CharacterPreset.Captain,
        colours: [{ name: "Navy", cloth: "blue", product: "captain" }],
    },
    {
        id: "scarecrow",
        name: "Scarecrow",
        preset: CharacterPreset.Scarecrow,
        //  Its second colour is a drawing of its own, as its first is.
        colours: [
            { name: "Patchwork", cloth: "slate", product: "scarecrow" },
            { name: "Millpond", cloth: "teal", product: "scarecrowMillpond" },
        ],
    },
];

/** Where an outfit and a colour stand in `outfits`. */
export interface OutfitChoice {
    outfit: Outfit;
    colour: OutfitColour;
}

/** The farmer in his own blue: what a player wears with the slot empty,
 *  such as after a refund. */
export const defaultChoice: OutfitChoice = {
    outfit: outfits[0],
    colour: outfits[0].colours[0],
};

/** The outfit and colour `product` sells, or the farmer's own for none
 *  or a product no outfit lists. */
export function findOutfitChoice(product: string | null): OutfitChoice {
    for (const outfit of outfits)
        for (const colour of outfit.colours)
            if (colour.product === product) return { outfit, colour };
    return defaultChoice;
}

/** What `player` wears, as the room streams it to every page: the choice
 *  in the outfit slot while the player owns it and what it requires, and
 *  the farmer's own blue otherwise. Every place that draws a player reads
 *  it. */
export function readWornOutfit(
    world: World,
    player: Entity | null,
): OutfitChoice {
    return findOutfitChoice(
        player && readEquippedProduct(world, player, outfitSlot),
    );
}

const dressedChoices = new Map<string, OutfitChoice | undefined>();

/** The outfit a worn appearance dresses the farmer in, as a "Dress as"
 *  playtest step puts one on: its look, in the top its seed draws. None
 *  for a look no outfit draws, whose rider stays in the worn outfit,
 *  since only an outfit's look has a ridden sheet. */
export function findDressedChoice({
    kind,
    seed,
}: {
    kind: string;
    seed: number;
}): OutfitChoice | undefined {
    const key = `${kind}#${String(seed)}`;
    if (!dressedChoices.has(key)) {
        const outfit = outfits.find((each) => each.preset === kind);
        const drawn =
            outfit && defineCharacterSheet({ preset: outfit.preset, seed });
        const colour = outfit?.colours.find(
            (each) => each.cloth === drawn?.parts.topColor,
        );
        dressedChoices.set(key, outfit && colour && { outfit, colour });
    }
    return dressedChoices.get(key);
}

/** The product a choice needs owned before it is bought or worn, as the
 *  game's products declare it in `requires`, or null. */
export function readRequiredProduct({
    colour,
}: OutfitChoice): OutfitProduct | null {
    if (colour.product === null) return null;
    const { requires } = products[colour.product];
    return requires === undefined
        ? null
        : findOutfitChoice(requires).colour.product;
}

/** The look a choice dresses the farmer in. */
export const readOutfitLook = ({
    outfit,
    colour,
}: OutfitChoice): PlayerAppearance => ({
    kind: outfit.preset,
    seed: farmerSeed,
    topColor: colour.cloth,
});

/** The look a choice dresses the adventurer in, the body a player fights
 *  in: the adventurer's own sheet dressed in the outfit's parts, or the
 *  adventurer as drawn for the empty slot, which wears no outfit. */
export function readAdventurerLook(choice: OutfitChoice): PlayerAppearance {
    if (choice.colour.product === null) return playerAppearance;
    const { hat, hatColor, top } = requireOutfitSheet(choice).parts;
    return {
        ...playerAppearance,
        hat,
        hatColor,
        top,
        topColor: choice.colour.cloth,
    };
}

const outfitSheets = new Map<OutfitColour, CharacterSheet>();

/** The sheet a choice dresses the farmer in, painted once a page, which
 *  the HUD's outfit tile is cut from. */
export function requireOutfitSheet(choice: OutfitChoice): CharacterSheet {
    let sheet = outfitSheets.get(choice.colour);
    if (!sheet) {
        sheet = defineCharacterSheet({
            preset: choice.outfit.preset,
            seed: farmerSeed,
            topColor: choice.colour.cloth,
        });
        outfitSheets.set(choice.colour, sheet);
    }
    return sheet;
}

/** A ridden horse's sheet dressed in an outfit's colour. */
export type DressedHorseSheet = HorseSheet & {
    readonly recolor: CharacterSheet["recolor"];
};

const riddenOutfitSheets = new Map<OutfitColour, DressedHorseSheet>();

/** The horse with the farmer in `choice` in the saddle, dressed in its
 *  colour as his own sheet is, made once a page, which the ridden
 *  horse is cut from. */
export function requireRiddenOutfitSheet(
    choice: OutfitChoice,
): DressedHorseSheet {
    let sheet = riddenOutfitSheets.get(choice.colour);
    if (!sheet) {
        sheet = {
            ...requireRiddenSheet({
                preset: choice.outfit.preset,
                topColor: choice.colour.cloth,
            }),
            recolor: requireOutfitSheet(choice).recolor,
        };
        riddenOutfitSheets.set(choice.colour, sheet);
    }
    return sheet;
}

/** A drawing's top tone as the kit writes it, `#rrggbb`. */
const topTonePattern = /^#[\da-f]{6}$/i;

/** A colour's swatch, as CSS: its drawing's top tone in the recolor its
 *  sheet dresses the sprite in, so the swatch and the shirt cannot drift
 *  apart. Throws for a drawing that names no top tone, or one in another
 *  form. */
export function readSwatch(choice: OutfitChoice): string {
    const { recolor, topTone } = requireOutfitSheet(choice);
    if (topTone === undefined || !topTonePattern.test(topTone))
        throw new Error(
            `The ${choice.outfit.name} in ${choice.colour.name} has no swatch: its drawing's topTone in characters.ts reads ${topTone ?? "nothing"}, where it takes #rrggbb.`,
        );
    const tone = Number.parseInt(topTone.slice(1), 16);
    const pixel = new Uint8ClampedArray([
        tone >> 16,
        (tone >> 8) & 0xff,
        tone & 0xff,
        0xff,
    ]);
    if (recolor) recolorPixels(pixel, recolor);
    return `rgb(${pixel[0]} ${pixel[1]} ${pixel[2]})`;
}
