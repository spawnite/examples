import { gameTime } from "@spawnite/engine/nodes";
import { type Material, type Object3D, Vector4 } from "three";
import {
    float,
    materialEmissive,
    max,
    objectGroup,
    positionWorld,
    smoothstep,
    uniform,
    vec2,
    vec3,
} from "three/tsl";
import type { Node } from "three/webgpu";
import { readSmokeFractal } from "../register/noise";

//  How a home piece dissolves in a night's sweep, after the creatures'
//  death: each fragment stands or is gone by its distance from the
//  lantern's foot against the edge, roughened by a smoke noise, and a band
//  of the fragments still standing glows as embers. One material twin of
//  each of a piece's materials, swapped in while an edge passes it, so a
//  standing home keeps drawing in the engine's static merge.

/** One look of the sweep: the band of embers, the roughness of the edge,
 *  and the embers' colour and light. */
export interface FadeLook {
    /** Metres of standing fragments behind the edge that glow. */
    band: number;
    /** Metres the noise moves the edge either way. */
    roughness: number;
    /** Metres across one swirl of the noise. */
    grain: number;
    /** The embers' colour, linear, and their light. */
    colour: readonly [number, number, number];
    light: number;
    /** The share of the band that breaks into separate sparks, 0 for a
     *  solid line. */
    sparks: number;
}

/** The looks the play link offers, the chosen first: `?homeFade=` picks
 *  another by its key. */
export const fadeLooks = {
    /** Chosen: a thin line of embers, warmer and wider than a creature's
     *  death and broken into sparks along it, so it reads as wood
     *  burning away rather than a body unravelling. */
    embers: {
        band: 0.3,
        roughness: 0.7,
        grain: 1.4,
        colour: [1, 0.28, 0.03],
        light: 0.7,
        sparks: 0.55,
    },
    /** A wide glowing rim, no sparks: the whole edge smoulders. */
    smoulder: {
        band: 0.8,
        roughness: 0.9,
        grain: 0.9,
        colour: [1, 0.3, 0.02],
        light: 0.9,
        sparks: 0,
    },
    /** The creatures' own death edge at the home's size, for comparison. */
    death: {
        band: 0.24,
        roughness: 0.5,
        grain: 2.75,
        colour: [1, 0.32, 0.0015],
        light: 2.8,
        sparks: 0,
    },
} as const satisfies Record<string, FadeLook>;

export type FadeLookKey = keyof typeof fadeLooks;

/** The look a page draws: the address's `?homeFade=` key, the chosen one
 *  where it names none or an unknown one. */
export function readFadeLookKey(search: string): FadeLookKey {
    const key = new URLSearchParams(search).get("homeFade") ?? "";
    return Object.hasOwn(fadeLooks, key) ? (key as FadeLookKey) : "embers";
}

/** The key under which a drawn mesh carries the sweep it draws in. */
export const fadeKey = "homeFadeSweep";

/** A sweep as a mesh draws in it: the lantern's foot's x and z, the
 *  edge's metres from it, and 1 while it draws. */
export type SweepVector = Vector4;

/** What a mesh outside every sweep reads: no edge, so every fragment
 *  stands. */
export const noSweep = new Vector4(0, 0, -1e4, 0);

/** The sweep the object drawing now stands in, set as each object
 *  draws, so pieces under two lanterns' sweeps share one program. */
const drawnSweep = uniform(new Vector4())
    .setGroup(objectGroup)
    .onObjectUpdate(
        ({ object }) =>
            ((object as Object3D | undefined)?.userData[fadeKey] as
                SweepVector | undefined) ?? noSweep,
    );

/** The fragment's place past the edge of the sweep the object drawing
 *  now stands in, in metres roughened by `look`'s noise: under 0 is
 *  gone. */
export function readPastEdge(look: FadeLook) {
    const noise = readSmokeFractal(positionWorld.mul(1 / look.grain));
    const distance = positionWorld.xz
        .sub(vec2(drawnSweep.x, drawnSweep.y))
        .length();
    return distance
        .add(noise.sub(0.5).mul(look.roughness * 2))
        .sub(drawnSweep.z);
}

/** Copies onto `twin` every node `material` holds in a slot of its own,
 *  as the engine's program key reads them, and its `uniforms` bag:
 *  `Material.clone()` copies neither from a classic material, such as a
 *  home paint's `colorNode`. The mask and the emissive are left to the
 *  twin's own composition. */
function copyOwnNodes(material: Material, twin: Material) {
    const from = material as unknown as Record<string, unknown>;
    const to = twin as unknown as Record<string, unknown>;
    for (const slot of Object.getOwnPropertyNames(material)) {
        if (slot.startsWith("_") || composedSlots.has(slot)) continue;
        const value = from[slot] as { isNode?: unknown } | null | undefined;
        if (value?.isNode === true) to[slot] = value;
    }
    if (from.uniforms !== undefined) to.uniforms = from.uniforms;
}

/** The slots `createFadingTwin` composes from the source's own. */
const composedSlots = new Set(["maskNode", "emissiveNode"]);

/** `material`'s twin in `look`'s sweep: the same surface, cut where the
 *  edge has passed, its band of embers glowing. */
export function createFadingTwin(material: Material, look: FadeLook): Material {
    const twin = material.clone() as Material & {
        maskNode?: Node | null;
        emissiveNode?: Node | null;
    };
    copyOwnNodes(material, twin);
    const own = (material as { maskNode?: Node | null }).maskNode;
    const past = readPastEdge(look);
    const kept = past.greaterThan(0);
    twin.maskNode = own ? (own as Node<"bool">).and(kept) : kept;
    //  The band behind the edge, brightest at it.
    const band = float(1).sub(smoothstep(0, look.band, past));
    //  Sparks: a finer noise that drifts up, so the line breaks and flickers.
    const flicker = readSmokeFractal(
        positionWorld.mul(4.5).add(vec3(0, gameTime.mul(-1.6), 0)),
    );
    const sparks = smoothstep(
        float(look.sparks * 0.6),
        float(look.sparks * 0.6 + 0.25),
        flicker,
    );
    const glow =
        look.sparks > 0
            ? band.mul(max(sparks, band.mul(band).mul(band)))
            : band;
    const [r, g, b] = look.colour;
    //  A material with no emissive colour of its own, as a basic one,
    //  glows from none: the renderer reads that colour where the node
    //  asks for it.
    const base =
        (material as { emissiveNode?: Node | null }).emissiveNode ??
        ("emissive" in material ? materialEmissive : vec3(0, 0, 0));
    twin.emissiveNode = (base as Node<"vec3">).add(
        vec3(r, g, b).mul(glow.mul(look.light)),
    );
    twin.name = `${material.name} sweep`;
    twin.needsUpdate = true;
    return twin;
}

const twins = new WeakMap<Material, Material>();

/** `material`'s twin in `look`'s sweep, made once and shared by every
 *  mesh that wears it. */
export function readFadingTwin(material: Material, look: FadeLook): Material {
    let twin = twins.get(material);
    if (!twin) {
        twin = createFadingTwin(material, look);
        twins.set(material, twin);
    }
    return twin;
}
