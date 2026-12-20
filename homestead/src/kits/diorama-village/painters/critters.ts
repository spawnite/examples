import {
    critterBird,
    critterCat,
    critterChicken,
    critterCow,
    critterDog,
} from "@spawnite/assets/sprites";
import cowData from "@spawnite/assets/sprites/critters/critter-cow.json";
import { definePixelTexture, TextureVariation } from "@spawnite/engine";
import { defineSpriteSheet } from "@spawnite/engine/2d";
import {
    characterPalette,
    type CoatRamp,
    pickIndex,
    requireOneOf,
    requireSeed,
} from "./characters";
import { type FigureSheet, readFigureClips } from "./figure";

export enum CritterKind {
    Cat = "cat",
    Dog = "dog",
    Chicken = "chicken",
    Bird = "bird",
    Cow = "cow",
}

/** What `defineCritterSheet` takes: the kind, the seed that picks its
 *  coat, and the coat named outright, which wins. A cow takes only the
 *  coat its sheet draws. */
export type CritterSheetOptions =
    | {
          kind:
              | Exclude<CritterKind, CritterKind.Cow>
              | `${Exclude<CritterKind, CritterKind.Cow>}`;
          seed: number;
          /** Its fur or its feathers, any coat ramp. */
          coat?: CoatRamp;
      }
    | {
          kind: CritterKind.Cow | `${CritterKind.Cow}`;
          seed: number;
          coat?: "coat-cream";
      };

/** A critter's sheet, its kind and its coat. */
export interface CritterSheet extends FigureSheet {
    readonly kind: CritterKind;
    readonly coat: CoatRamp;
}

/** A drawn critter: its sheet in the shared asset library, its frame in
 *  texels, its texels a metre and its own coats, the ones a seed picks. */
interface DrawnCritter {
    image: string;
    frameSize: number;
    pixelsPerMetre: number;
    coats: readonly CoatRamp[];
}

//  Each sheet is Codex's drawing of a critter of ours beside the farmer,
//  sampled 1:1 on the cast's grid, so it stands at the cast's construction
//  and texel density, 58 to 73 a metre. Its other coats are palette swaps
//  of the drawn one, a block of rows each. Rows down, left, right and up;
//  columns idle, its second frame, then a step, passing, the other step
//  and passing, RPG Maker's four-frame walk. A hen pecks on its idle's second frame and a bird
//  hops on its walk.
const drawnCritters: Readonly<
    Record<Exclude<CritterKind, CritterKind.Cow>, DrawnCritter>
> = {
    [CritterKind.Cat]: {
        image: critterCat,
        frameSize: 64,
        //  43 rows, about 0.6 m to the tip of its raised tail.
        pixelsPerMetre: 73,
        coats: ["coat-ginger", "coat-grey", "coat-black", "coat-cream"],
    },
    [CritterKind.Dog]: {
        image: critterDog,
        frameSize: 96,
        //  51 rows, about 0.77 m to its ears.
        pixelsPerMetre: 66,
        coats: ["coat-brown", "coat-cream", "coat-black", "coat-ginger"],
    },
    [CritterKind.Chicken]: {
        image: critterChicken,
        frameSize: 64,
        //  40 rows, about 0.55 m.
        pixelsPerMetre: 73,
        coats: ["coat-cream", "coat-brown", "coat-ginger"],
    },
    [CritterKind.Bird]: {
        image: critterBird,
        frameSize: 32,
        //  12 rows, about 0.2 m.
        pixelsPerMetre: 60,
        coats: ["coat-brown", "coat-blue", "coat-grey"],
    },
};

const ramps = characterPalette.ramps;

/** Every coat ramp, in the palette's order. */
const coatRamps = Object.keys(ramps).filter((name): name is CoatRamp =>
    name.startsWith("coat-"),
);

//  A cow stands 1.5 m, so its sheet holds one coat in frames of its own:
//  Codex's picture of a cow of ours, its 118 rows standing 1.55 m to the
//  horns' tips at 76 texels a metre, as Stardew Valley's cow stands under
//  its farmer's shoulder.
/** The cow's drawn sheet: 6 frames by 4 rows of 200 by 136 texels, with
 *  the characters' clips and a four-frame walk. Defined at the first cow's
 *  sheet, which starts its file, so a page that draws no cow never loads
 *  it. */
const defineCowSheet = () =>
    defineSpriteSheet({
        image: critterCow,
        data: cowData,
        pixelsPerMetre: 76,
        clips: readFigureClips({ walkFrames: 4, idleRate: 0.5 }),
    });
let cowSheet: ReturnType<typeof defineCowSheet> | undefined;

/** The cow's one coat. */
const cowCoats: readonly CoatRamp[] = ["coat-cream"];

/** A kind's coat blocks, top to bottom: its own coats, which a seed picks
 *  among, then every other coat ramp, so a coat named outright takes any. */
const readSheetCoats = (kind: Exclude<CritterKind, CritterKind.Cow>) => {
    const { coats } = drawnCritters[kind];
    return [...coats, ...coatRamps.filter((coat) => !coats.includes(coat))];
};

/** Declares a critter's sheet at module scope: its kind's drawn sheet in
 *  the coat its seed picks, or the one named, 6 frames by 4 rows with the
 *  characters' clips and a four-frame walk, so a critter is an NPC
 *  `<CharacterSprite directions={4} />` draws. Throws, naming the option,
 *  for a kind, a coat or a seed it does not draw. */
export function defineCritterSheet(options: CritterSheetOptions): CritterSheet {
    const kind = requireOneOf("kind", options.kind, Object.values(CritterKind));
    requireSeed(options.seed);
    //  The type holds the cow's one coat for a call; a kind and a coat that
    //  arrive as strings, as an appearance from a room does, are checked
    //  here.
    if (kind === CritterKind.Cow) {
        const coat =
            options.coat === undefined
                ? cowCoats[0]
                : requireOneOf("coat", options.coat, cowCoats);
        cowSheet ??= defineCowSheet();
        return Object.freeze({ ...cowSheet, kind, coat });
    }
    const { image, frameSize, pixelsPerMetre } = drawnCritters[kind];
    const coats = readSheetCoats(kind);
    const coat =
        options.coat === undefined
            ? readCritterCoat({ kind, seed: options.seed })
            : requireOneOf("coat", options.coat, coats);
    const sheet = defineSpriteSheet({
        image,
        frameSize: [frameSize, frameSize],
        columns: 6,
        //  Every coat's block, so the grid spans the whole image.
        frameCount: coats.length * 24,
        pixelsPerMetre,
        clips: readFigureClips({
            walkFrames: 4,
            firstFrame: coats.indexOf(coat) * 24,
        }),
    });
    return Object.freeze({ ...sheet, kind, coat });
}

/** What `readCritterCoat` takes: a kind already checked, and its seed. */
export interface CritterCoatOptions {
    kind: CritterKind;
    seed: number;
}

/** The coat `seed` picks for a critter of `kind`, as its sheet draws it. */
export const readCritterCoat = ({ kind, seed }: CritterCoatOptions) => {
    if (kind === CritterKind.Cow) return cowCoats[0];
    const { coats } = drawnCritters[kind];
    return coats[pickIndex(seed, "coat", coats.length)];
};

/** A coat's ramp, darkest first. */
export const readCoatRamp = (coat: CoatRamp) => ramps[coat];

//  A startled hen loses a feather or two, which the eye follows down
//  where the hen itself is already gone.
/** A loose feather half a metre square at 16 texels a metre: a quill and
 *  its vane, about 0.3 m long, in pale greys a coat's tint multiplies. */
export const featherCard = definePixelTexture({
    name: "feather",
    width: 8,
    height: 8,
    normalScale: 0.5,
    variation: TextureVariation.None,
    paint: ({ size: [width, height], color, alpha, height: bump }) => {
        const pale = ramps["hair-grey"];
        for (let y = 0; y < height; y += 1)
            for (let x = 0; x < width; x += 1) alpha.setPixel(x, y, 0);
        //  The vane, widest a third down, lit on its upper left.
        const vane: readonly (readonly [number, number])[] = [
            [3, 4],
            [2, 5],
            [2, 5],
            [2, 4],
            [3, 4],
        ];
        vane.forEach(([from, to], row) => {
            for (let x = from; x <= to; x += 1) {
                alpha.setPixel(x, row + 1, 1);
                color.setPixel(x, row + 1, pale[x === from ? 4 : 3]);
                bump.setPixel(x, row + 1, 1);
            }
        });
        //  The quill down its middle to the tip below the vane.
        for (const row of [2, 3, 4, 5, 6]) {
            alpha.setPixel(4, row, 1);
            color.setPixel(4, row, pale[2]);
        }
    },
});
