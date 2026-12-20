import {
    Color,
    DataTexture,
    NearestFilter,
    RGBAFormat,
    SRGBColorSpace,
    UnsignedByteType,
} from "three";
import { setFixedAnisotropy } from "@spawnite/engine";

//  A gun part drawn in one material lights its resin in place: the bake,
//  `models/gun_bake.py`, moves each lit face onto its region of a strip
//  down the right edge of the part's maps, a 32nd of their width, and the
//  material's emission map lights that region alone. Each tier wears its
//  own map, so one file glows as each tier needs.

/** The strip's share of a part's maps across, as the bake's `glow_strip`. */
const stripShare = 1 / 32;

/** Where the bake puts each lit face's corners, in the file's UVs, whose v
 *  runs down where Blender's runs up: the resin of the bead and the grip's
 *  inlay on the seam's, and the dark recesses a refit sets with resin on
 *  the inlay's, as the bake's `glow_rows`. */
export const gunGlowUvs = {
    seam: [1 - stripShare / 2, 0.75],
    inlay: [1 - stripShare / 2, 0.25],
} as const;

/** What a part's resin glows, in linear colour, held through the night's
 *  exposure as `holdNightGlow` holds it: the seam's on every tier, and the
 *  inlay's where a refit lights its recesses. */
export interface GunGlow {
    seam: Color;
    inlay?: Color;
}

/** An sRGB byte of `linear`, a share from 0 to 1. */
const toByte = (linear: number) =>
    Math.round(new Color(linear, 0, 0).convertLinearToSRGB().r * 255);

/** The emission map that lights `glow` on its regions of the strip, and
 *  the strength the material's emission takes, which the map's bytes cannot
 *  hold past 1: the brighter glow's. One texel a region, read nearest with
 *  no mipmaps, so a region draws one flat glow at every distance and none
 *  of it reaches the faces beside the strip. */
export function createGunGlowMap(glow: GunGlow): {
    map: DataTexture;
    strength: number;
} {
    const width = Math.round(1 / stripShare);
    const height = 2;
    const strength = Math.max(
        ...[glow.seam, glow.inlay].flatMap((color) =>
            color ? [color.r, color.g, color.b] : [],
        ),
    );
    const data = new Uint8Array(width * height * 4);
    for (let index = 0; index < width * height; index++)
        data[index * 4 + 3] = 255;
    for (const region of ["seam", "inlay"] as const) {
        const color = glow[region];
        if (!color) continue;
        const [u, v] = gunGlowUvs[region];
        const at = (Math.floor(v * height) * width + Math.floor(u * width)) * 4;
        data[at] = toByte(color.r / strength);
        data[at + 1] = toByte(color.g / strength);
        data[at + 2] = toByte(color.b / strength);
    }
    const map = new DataTexture(
        data,
        width,
        height,
        RGBAFormat,
        UnsignedByteType,
    );
    map.colorSpace = SRGBColorSpace;
    map.magFilter = NearestFilter;
    map.minFilter = NearestFilter;
    map.generateMipmaps = false;
    map.needsUpdate = true;
    //  A nearest map takes no anisotropy, whatever the quality level's.
    setFixedAnisotropy(map, 1);
    return { map, strength };
}
