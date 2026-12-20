import { measureLength } from "@spawnite/engine/core";
import type { LightMaskOptions } from "@spawnite/engine";
import { useEffect, useLayoutEffect, useMemo } from "react";
import { DataTexture, LinearFilter, RedFormat } from "three";
import type { ArenaNumbers } from "../../arena/dimensions";
import { matchLight } from "./matchLight";
import { useAppliedArena } from "../court/useAppliedArena";

//  The floodlights' reach as a light mask: the court and a margin round it
//  take the key light whole, and past it the light falls to the beach light
//  over the dunes and the sea. Painted again when the arena is rebuilt.

/** Metres the mask spans along x and along z, centred on the court: the
 *  largest court the sliders build, with room round it. */
const maskSize = 320;
/** Texels along each side: 1.25 m a texel. */
const maskTexels = 256;
/** Metres past the walls that stay lit whole: short of the dunes behind
 *  the end walls, which lit would match the ball's brightness where it
 *  crosses the net wall. */
const margin = 3;
/** Metres over which the light then falls off. */
const falloff = 14;

function paintMask(texture: DataTexture, { length, width }: ArenaNumbers) {
    const litHalf = { x: length / 2 + margin, z: width / 2 + margin };
    const data = texture.image.data as Uint8Array;
    for (let row = 0; row < maskTexels; row++)
        for (let column = 0; column < maskTexels; column++) {
            const x = ((column + 0.5) / maskTexels - 0.5) * maskSize;
            const z = ((row + 0.5) / maskTexels - 0.5) * maskSize;
            const outX = Math.max(Math.abs(x) - litHalf.x, 0);
            const outZ = Math.max(Math.abs(z) - litHalf.z, 0);
            const away = measureLength(outX, outZ) / falloff;
            const light = Math.max(1 - away, 0);
            data[row * maskTexels + column] = Math.round(
                light * light * (3 - 2 * light) * 255,
            );
        }
    texture.needsUpdate = true;
}

/** The court's light mask, for its `Landscape`, following the arena's
 *  record. */
export function useCourtLightMask(): LightMaskOptions {
    const numbers = useAppliedArena();
    const texture = useMemo(() => {
        const mask = new DataTexture(
            new Uint8Array(maskTexels * maskTexels),
            maskTexels,
            maskTexels,
            RedFormat,
        );
        mask.magFilter = LinearFilter;
        mask.minFilter = LinearFilter;
        return mask;
    }, []);
    useLayoutEffect(() => {
        if (numbers) paintMask(texture, numbers);
    }, [texture, numbers]);
    useEffect(() => () => texture.dispose(), [texture]);
    return useMemo(
        () => ({
            texture,
            size: [maskSize, maskSize],
            //  The floodlights' share over the dunes and the sea.
            sun: 0.12,
            sky: 0.6,
            fog: {
                tint: matchLight.sunlit ? matchLight.air : "#5a6a8c",
                density: 1.4,
            },
        }),
        [texture],
    );
}
