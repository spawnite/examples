import {
    defineFoliage,
    definePaintedSurface,
    type DetailLevel,
    type ModelMaterial,
} from "@spawnite/engine";
import models from "../models.json";
import { livingBirchFarModel } from "./living-birch-shape";

//  The birch family: one leafed silver birch, `models/birch_kit.py`, a
//  white trunk under an airy oval crown of hanging sprays, each level on
//  one painted atlas and one material. `src/models.ts`
//  registers both files with this family's material, and the stand's
//  looks (`forest/standLooks.ts`) draw it by `livingBirchLevels`.
//  Its ids, solid and placement props are in `living-birch-shape.ts`,
//  which the forest's worker reads with none of the page's materials.

export * from "./living-birch-shape";

/** The atlas times the vertex colour, which carries the baked light and
 *  shade, with the baked occlusion at 0.4 of the sky's fill, as the
 *  spruces' crowns take theirs (`forest/treeLevels.ts`). */
const birchSurface = definePaintedSurface({
    grain: false,
    occlusion: { indirectIntensity: 0.4 },
});
/** Light through a birch's thin leaves: a pale yellow-green. */
const birchBacklight = "#98a460";
const birchLeaves = defineFoliage({ backlight: birchBacklight });
/** Low has no far level's shadow under the crowns, so each card keeps
 *  half its own normal and the cards turned from the sun shade the crown,
 *  as the spruces' Low leaves do. */
const birchLowLeaves = defineFoliage({
    backlight: birchBacklight,
    crownNormalBlend: 0.5,
});

/** The birch family's one material above Low: its trunk and its sprays
 *  share the atlas, cut by its alpha, so the whole tree is foliage, its
 *  trunk stiff in the wind by its `_WIND`. */
export const livingBirchMaterial: ModelMaterial = (original) =>
    birchLeaves(birchSurface(original));
/** The birch family's one material at Low. */
export const livingBirchLowMaterial: ModelMaterial = (original) =>
    birchLowLeaves(birchSurface(original));

/** Metres past which the birch draws its far level: the kit's 50 m trial,
 *  the stand spruces' switch. */
export const livingBirchFar = 50;

/** The birch's levels past its near one: its far level past
 *  `livingBirchFar` at every quality, casting no shadow. */
export const livingBirchLevels = (material: ModelMaterial): DetailLevel[] => [
    {
        model: models[livingBirchFarModel].path,
        distance: livingBirchFar,
        castShadow: false,
        material,
    },
];
