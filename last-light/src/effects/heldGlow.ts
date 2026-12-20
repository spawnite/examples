import type { MeshBasicMaterial, MeshStandardMaterial } from "three";
import { setExposureWeight } from "@spawnite/engine";
import { nightScreenExposure } from "../scenes/forestLooks";

//  A glow the game tuned under the night's exposure, held through the
//  frame's: the engine's exposure weight, and its colour scaled once so the
//  night shows it as it was tuned.

/** The factor a glow's colour takes so it draws at night as when it was
 *  tuned exposed: the night's screen exposure over what `weight` still
 *  lets of it through, `1 + weight × (exposure − 1)`, as the engine blends
 *  the held and the exposed glow in linear light. */
export const readNightGlowFactor = (weight: number) =>
    nightScreenExposure / (1 + weight * (nightScreenExposure - 1));

/** Holds `glow`'s colour, an unlit material's whole colour or a lit one's
 *  emission, through the frame's exposure by `weight`, from 0, as at an
 *  exposure of 1 at every hour, to 1, exposed as before, and scales it so
 *  the night shows the look it was tuned to. Call it once, where the
 *  material is made. */
export function holdNightGlow<
    Glow extends MeshBasicMaterial | MeshStandardMaterial,
>(glow: Glow, weight = 0): Glow {
    const factor = readNightGlowFactor(weight);
    if ("emissive" in glow) glow.emissive.multiplyScalar(factor);
    else glow.color.multiplyScalar(factor);
    setExposureWeight(glow, weight);
    return glow;
}

/** A colour as an effect file holds it. */
interface FileColor {
    r: number;
    g: number;
    b: number;
    a: number;
}

/** A system's start colour as an effect file holds it: one colour, or a
 *  range between two. */
interface FileStartColor {
    type: string;
    color?: FileColor;
    a?: FileColor;
    b?: FileColor;
}

/** A node of an effect file, an emitter's with its system. */
interface FileNode {
    ps?: { material: string; startColor: FileStartColor };
    children?: readonly FileNode[];
}

/** An effect file, as far as a held glow reads it. */
interface FileEffect {
    materials: readonly { uuid: string; userData?: Record<string, unknown> }[];
    object: FileNode;
}

/** An effect file whose every material gives its exposure weight. */
type HeldEffect<Effect extends FileEffect> = Omit<Effect, "materials"> & {
    materials: (Effect["materials"][number] & {
        userData: Record<string, unknown>;
    })[];
};

/** How `holdNightEffect` holds an effect. */
interface HoldNightEffectOptions {
    /** The weight of every material `weights` does not name.
     *  @defaultValue `0` */
    weight?: number;
    /** A material's own weight, by its uuid in the file. */
    weights?: Readonly<Record<string, number>>;
}

/** `effect`, a file, with every material held through the frame's
 *  exposure by its weight and each start colour scaled by its material's
 *  weight so the night shows the look it was tuned to, as `holdNightGlow`
 *  holds a material: a new record, the imported file left as it is.
 *  Refuses a start colour other than one colour or a range, which it
 *  cannot scale. */
export function holdNightEffect<Effect extends FileEffect>(
    effect: Effect,
    { weight = 0, weights = {} }: HoldNightEffectOptions = {},
): HeldEffect<Effect> {
    const readWeight = (material: string) => weights[material] ?? weight;
    const scale = (color: FileColor | undefined, factor: number) =>
        color && {
            ...color,
            r: color.r * factor,
            g: color.g * factor,
            b: color.b * factor,
        };
    const scaleStart = (
        start: FileStartColor,
        factor: number,
    ): FileStartColor => {
        if (start.type === "ConstantColor")
            return { ...start, color: scale(start.color, factor) };
        if (start.type === "ColorRange")
            return {
                ...start,
                a: scale(start.a, factor),
                b: scale(start.b, factor),
            };
        throw new Error(
            `holdNightEffect scales a ConstantColor or a ColorRange start colour, and an emitter's is a ${start.type}: give it one of those, or scale it in the file.`,
        );
    };
    const hold = (node: FileNode): FileNode => ({
        ...node,
        ...(node.ps && {
            ps: {
                ...node.ps,
                startColor: scaleStart(
                    node.ps.startColor,
                    readNightGlowFactor(readWeight(node.ps.material)),
                ),
            },
        }),
        ...(node.children && { children: node.children.map(hold) }),
    });
    return {
        ...effect,
        materials: effect.materials.map((material) => ({
            ...material,
            userData: {
                ...material.userData,
                exposureWeight: readWeight(material.uuid),
            },
        })),
        object: hold(effect.object),
    };
}
