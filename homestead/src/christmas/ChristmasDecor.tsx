import type { PixelTexture } from "@spawnite/engine";
import { KitMesh, type KitGlow } from "../kits/diorama-village/kitMesh";
import type { TexturedPart } from "../kits/diorama-village/meshes";
import { bark, pineNeedles } from "../kits/diorama-village/painters/nature";
import {
    BulbColor,
    bulbColors,
    candleFlame,
    garland,
    lightWire,
    star,
    wraps,
    wreath,
} from "./paint";
import { stringBulbs, treeBulbs } from "./shapes";

//  The season's pieces as views. A bulb, a star and a flame glow by their
//  emissive masks alone, brighter by night as the kit's lit windows do:
//  no piece adds a light.

/** How each glowing texture glows: a bulb faint by day and bright by
 *  night, a star and a candle's flame. */
const glows = new Map<PixelTexture, KitGlow>([
    [
        stringBulbs,
        {
            color: bulbColors[BulbColor.Warm].glow,
            night: 2.6,
            day: 0.35,
        },
    ],
    ...Object.values(BulbColor).map(
        (color) =>
            [
                treeBulbs[color],
                { color: bulbColors[color].glow, night: 2.6, day: 0.35 },
            ] as const,
    ),
    [star, { color: "#ffd25a", night: 2, day: 0.4 }],
    [candleFlame, { color: "#ffb35c", night: 2.6, day: 0.8 }],
]);

/** The cards, cut out where their texture is clear. */
const cutouts = new Set<PixelTexture>([
    wreath,
    garland,
    star,
    lightWire,
    stringBulbs,
]);

/** The pieces that cast a shadow: the pines and the presents, which
 *  stand on the ground. A bulb, a bauble, a wreath or a candle is too
 *  small for its shadow to read, so it costs the shadow pass nothing. */
const shadowCasters = new Set<PixelTexture>([
    bark,
    pineNeedles,
    ...Object.values(wraps),
]);

/** What `DecorParts` takes: a builder's parts. */
export interface DecorPartsProps {
    parts: readonly TexturedPart[];
}

/** A builder's parts, each texture one draw, glowing or cut out as its
 *  texture asks. */
export function DecorParts({ parts }: DecorPartsProps) {
    return parts.map(({ texture, geometry }) => (
        <KitMesh
            key={texture.name}
            texture={texture}
            geometry={geometry}
            glow={glows.get(texture)}
            cutout={cutouts.has(texture)}
            castShadow={shadowCasters.has(texture)}
        />
    ));
}
