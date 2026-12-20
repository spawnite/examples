import {
    AdditiveBlending,
    Color,
    DataTexture,
    LinearFilter,
    MeshBasicMaterial,
    PlaneGeometry,
    type ColorRepresentation,
} from "three";

//  The warm pool an ember lays on the ground round it: a square laid flat,
//  a round falloff added over the ground, so it reads as heat and lights
//  nothing. It draws the same at every quality level, as a cue does.

/** A round falloff, white at the middle and none at the rim. */
function createRoundGlow(): DataTexture {
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    for (let row = 0; row < size; row++)
        for (let column = 0; column < size; column++) {
            const across = Math.hypot(
                (column + 0.5) / size - 0.5,
                (row + 0.5) / size - 0.5,
            );
            const value = Math.round(Math.max(1 - across * 2, 0) ** 2.2 * 255);
            data.set([value, value, value, 255], (row * size + column) * 4);
        }
    const texture = new DataTexture(data, size, size);
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

const roundGlow = createRoundGlow();

/** The square a ground glow lies on, a metre across, shared by every
 *  glow: scale it to the pool's size and lay it flat. */
export const groundGlowSquare = new PlaneGeometry(1, 1);

/** A ground glow's material in `color`, added over the ground. Make one
 *  per kind of glow, at module scope. */
export function createGroundGlow(
    name: string,
    color: ColorRepresentation,
): MeshBasicMaterial {
    return new MeshBasicMaterial({
        name,
        color: new Color(color),
        map: roundGlow,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        //  Fog would light the square's black corners and draw its edge.
        fog: false,
    });
}
