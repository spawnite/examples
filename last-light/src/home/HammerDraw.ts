import { BackSide, Color } from "three";
import {
    abs,
    clamp,
    dot,
    float,
    fract,
    mix,
    normalLocal,
    normalView,
    positionLocal,
    positionViewDirection,
    pow,
    screenCoordinate,
    step,
    uniform,
} from "three/tsl";
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from "three/webgpu";

//  The hammer's preview materials. `HomeTool` fetches this module when the
//  hammer first comes out, so three's WebGPU build and its node library
//  stay out of the first load.

/** One look of the preview: its colour, its edge's colour, how much of it
 *  shows, its glow, its edge's strength and whether it is hatched. */
export interface PreviewLook {
    color: Color;
    rim: Color;
    opacity: number;
    glow: number;
    hatch: number;
    edge: number;
}

/** Pixels across one dark and one light stripe of the hatching. */
const hatchPixels = 14;

/** How much of the preview shows where something stands in front of
 *  it, such as the ground on a rise, grass or a placed piece. */
const throughShare = 0.4;

/** Where the preview is drawn: over the scene as it stands, or through
 *  everything in front of it. */
export interface PreviewPass {
    /** Drawn through whatever stands in front, at `throughShare` of its
     *  strength, so a piece sunk in a slope or grass still shows. */
    isThrough?: boolean;
}

/** The see-through material every model of the preview wears: a colour,
 *  a glow, how much shows, and diagonal stripes across the screen where
 *  `hatch` is 1, so a refusal reads apart from a free spot without its
 *  colour. Its depth is pulled toward the eye, so it wins over a placed
 *  piece in the same place, as a refused preview or the take-down's tint
 *  over the piece it marks, rather than flickering against it. */
export function makePreviewMaterial({ isThrough = false }: PreviewPass = {}) {
    const alpha = uniform(0.5);
    const hatch = uniform(0);
    const edge = uniform(0);
    const glow = uniform(0);
    const tint = uniform(new Color());
    const rimTint = uniform(new Color());
    const stripe = step(
        0.5,
        fract(screenCoordinate.x.add(screenCoordinate.y).div(hatchPixels)),
    );
    //  Bright where a face turns away from the eye, so the piece's outline
    //  and each log's round read through the wash.
    const rim = pow(
        float(1).sub(abs(dot(normalView, positionViewDirection))),
        float(2.5),
    );
    const material = new MeshStandardNodeMaterial({
        transparent: true,
        depthWrite: false,
    });
    material.opacityNode = clamp(
        alpha
            .mul(mix(float(1), stripe.mul(0.7).add(0.3), hatch))
            .add(rim.mul(edge))
            .mul(isThrough ? throughShare : 1),
        0,
        1,
    );
    material.emissiveNode = tint
        .mul(glow)
        .add(rimTint.mul(rim.mul(edge).mul(1.6)));
    material.polygonOffset = true;
    material.polygonOffsetFactor = -2;
    material.polygonOffsetUnits = -2;
    if (isThrough) material.depthTest = false;
    const wear = (look: PreviewLook) => {
        material.color.copy(look.color);
        tint.value.copy(look.color);
        rimTint.value.copy(look.rim);
        glow.value = look.glow;
        edge.value = look.edge;
        alpha.value = look.opacity;
        hatch.value = look.hatch;
    };
    return { material, wear };
}

/** Metres the take-down's outline stands out from the piece. */
const outlineMetres = 0.04;

/** The take-down's outline in `color`: the aimed piece's models drawn
 *  again from behind, pushed out along their normals, so only a bright
 *  band round the piece's edge shows past its own faces. */
export function makeOutlineMaterial(color: Color) {
    const material = new MeshBasicNodeMaterial({ side: BackSide });
    material.color = new Color(color);
    material.positionNode = positionLocal.add(normalLocal.mul(outlineMetres));
    return material;
}
