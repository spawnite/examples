import { QualityLevel, setExposureWeight } from "@spawnite/engine";
import {
    AdditiveBlending,
    Color,
    DoubleSide,
    Mesh,
    MeshBasicMaterial,
    PlaneGeometry,
    type ColorRepresentation,
    type Texture,
} from "three";
import { Side } from "../../rules/sides";
import { courtColors } from "../court/courtMaterials";

//  What the court's effects share: each side's colour as a glow, its value
//  past 1 for the bloom, the additive card every flat glow draws with, and
//  which quality levels draw the cheaper effects.

/** How much deeper a glow's hue is than its paint: each linear channel
 *  is raised to this power, so the frame's tone curve, which pales a bright
 *  colour toward white, leaves it reading as the side's. */
const glowDepth = 1.25;

/** `color`, deepened for a glow, as a new linear colour. */
export function readGlowHue(color: ColorRepresentation): Color {
    const hue = new Color(color);
    return hue.setRGB(
        hue.r ** glowDepth,
        hue.g ** glowDepth,
        hue.b ** glowDepth,
    );
}

/** Each side's glow hue. */
const sideLinear = {
    [Side.Orange]: readGlowHue(courtColors.orange),
    [Side.Blue]: readGlowHue(courtColors.blue),
} as const;

/** Writes into `out` the side's colour times `intensity`, lifted toward
 *  white by `heat` from 0 to 1, so a hot core keeps its side's hue. */
export function writeSideGlow(
    out: Color,
    side: Side,
    intensity: number,
    heat = 0,
): Color {
    return out
        .copy(sideLinear[side])
        .lerp(white, heat)
        .multiplyScalar(intensity);
}

const white = new Color(1, 1, 1);

/** An additive card's material on `map`, held through the frame's
 *  exposure so it glows as authored at any hour, drawn from both faces. */
export function createGlowMaterial(map: Texture): MeshBasicMaterial {
    const material = new MeshBasicMaterial({
        map,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        toneMapped: false,
        //  Both faces in one submission, as the engine's particles draw.
        forceSinglePass: true,
    });
    setExposureWeight(material, 0);
    return material;
}

/** A hidden glow card `size` metres square on `map`, facing +z, drawn in
 *  `renderOrder` among the court's transparent marks and never culled,
 *  since its owner moves and scales it each frame. */
export function createGlowCard(
    map: Texture,
    { renderOrder, size = 1 }: { renderOrder: number; size?: number },
) {
    const mesh = new Mesh(
        new PlaneGeometry(size, size),
        createGlowMaterial(map),
    );
    mesh.renderOrder = renderOrder;
    mesh.frustumCulled = false;
    mesh.visible = false;
    return mesh;
}

/** Whether `level` draws the cheaper effects. */
export function isLowQuality(level: QualityLevel) {
    return level === QualityLevel.Low || level === QualityLevel.Minimum;
}
