import { MaskChannel, type BodyColorParts } from "@spawnite/engine";

//  The parts of the lantern-keeper's coat an outfit colours, each a channel
//  of a mask on his colour map's UVs, which
//  `scripts/outfits/keeper-outfit-masks.py` bakes from his file. The check
//  takes its squares' share from the coat, so the two add to one. The
//  collar's fleece is its own. A part an
//  outfit leaves out draws as the file paints it.

/** A part of the keeper's coat an outfit colours. */
export enum CoatPart {
    /** The waxed canvas of his coat, where the check leaves it. */
    Coat = "coat",
    /** The sheepskin collar. */
    Collar = "collar",
    /** The darker squares of a check across the coat, laid out on his
     *  body as it stands at rest, so the pattern runs on across the map's
     *  islands. */
    Check = "check",
}

/** The keeper's one material, as his file names it, which an outfit's
 *  surface dresses whole. */
export const keeperMaterial =
    "tripo_material_f1a9be45-1e77-4166-ba4b-7a2fa08d2370";

/** The mask of the coat and the collar, one a channel. */
const coatMask = "assets/forest/keeper-outfit-coat.webp";
/** The mask of the check, in its red channel, the others alike. */
const checkMask = "assets/forest/keeper-outfit-check.webp";

/** The canvas's ochre and the fleece's cream as the file paints them at
 *  the 98th percentile of each part's light, which the masks' bake
 *  prints, so nearly every texel draws on the darker side of its base,
 *  where an outfit's colour keeps its hue, rather than toward white. */
const canvasBase = "#cc8d4d";
const fleeceBase = "#d9b999";

/** The keeper's coat parts, as his avatar's registration names them. */
export const keeperColorParts: BodyColorParts = [
    { name: CoatPart.Coat, mask: coatMask, baseColor: canvasBase },
    {
        name: CoatPart.Collar,
        mask: coatMask,
        channel: MaskChannel.Green,
        baseColor: fleeceBase,
    },
    { name: CoatPart.Check, mask: checkMask, baseColor: canvasBase },
];
