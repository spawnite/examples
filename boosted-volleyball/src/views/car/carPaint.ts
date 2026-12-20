import {
    BufferAttribute,
    type BufferGeometry,
    Color,
    type MeshStandardMaterial,
    type Object3D,
    type Texture,
} from "three";
import { mix, objectGroup, texture, uniform } from "three/tsl";
import type { Node } from "three/webgpu";

/** The rally hatch's three paint zones, in linear colour, each tinted on
 *  its own: the body, the trim and the decal. */
export interface CarPaint {
    body: Color;
    trim: Color;
    decal: Color;
}

/** Writes each vertex's colour from the model's `_tint` attribute, which
 *  marks the body's paint in red, the trim in green and the
 *  decal in blue, and leaves every other vertex white, so the texture's
 *  own colour shows there. The material multiplies the texture by these
 *  colours, so one material draws every car in its own paint. A geometry
 *  with no tint is left alone. */
export function paintCar(geometry: BufferGeometry, paint: CarPaint) {
    const tint = geometry.getAttribute("_tint");
    if (!tint) return;
    let colour = geometry.getAttribute("color");
    if (!(colour instanceof BufferAttribute) || colour.itemSize !== 3) {
        colour = new BufferAttribute(new Float32Array(tint.count * 3), 3);
        geometry.setAttribute("color", colour);
    }
    for (let index = 0; index < tint.count; index++) {
        const zone =
            tint.getX(index) > 0.5
                ? paint.body
                : tint.getY(index) > 0.5
                  ? paint.trim
                  : tint.getZ(index) > 0.5
                    ? paint.decal
                    : null;
        if (zone) colour.setXYZ(index, zone.r, zone.g, zone.b);
        else colour.setXYZ(index, 1, 1, 1);
    }
    colour.needsUpdate = true;
}

/** Whether a geometry's `_tint` marks any vertex for paint: an exported
 *  part with every channel zero, such as a wheel, draws in its texture's
 *  own colours and can stay shared. */
export function isPainted(geometry: BufferGeometry): boolean {
    const tint = geometry.getAttribute("_tint");
    if (!tint) return false;
    for (let index = 0; index < tint.count; index++)
        if (
            tint.getX(index) > 0.5 ||
            tint.getY(index) > 0.5 ||
            tint.getZ(index) > 0.5
        )
            return true;
    return false;
}

/** A standard material whose colour node three's types leave out. */
type NodeColour = MeshStandardMaterial & { colorNode?: Node | null };

/** Tints a paint's map by its colour only where the map's alpha keeps the
 *  paint, and lets the map's own colour show where the alpha falls: a
 *  chipped edge shows bare steel and caught dust shows sand, whatever
 *  the side's colour. A map with full alpha tints as `color` times `map`
 *  does. A material with no map is left alone. */
export function keepOwnColour(material: NodeColour) {
    const map = material.map;
    if (!map) return material;
    let coat = coats.get(map);
    if (!coat) {
        const own = texture(map);
        //  three's types read a colour uniform apart from a vec3.
        const paint = coatColour as unknown as Node<"vec3">;
        coat = mix(own.rgb, paint.mul(own.rgb), own.a);
        coats.set(map, coat);
    }
    material.colorNode = coat;
    return material;
}

//  The engine keys a material's program by the keys of its node slots, and
//  a uniform's key is its own id, so a node made for each car would build
//  each car's program anew as it joins. One node serves every car's copy,
//  and a value that differs by car is read at each draw. The marks, the
//  heated trim, the blob, the lift plate, the plume and the reflections
//  share theirs too. Each car keeps its own material copies, since the
//  copy holds the values the shared node reads, such as the coat's colour.
//  ponytail: the engine reads a value per draw only for `<Shader>`'s own
//  unlit material, so each of these files keeps its cars' values in a map
//  of its own. A public helper for a lit material's node slots would
//  replace those maps.
const coats = new WeakMap<Texture, Node<"vec3">>();

const white = new Color(1, 1, 1);

/** The bare colour of the material `object` draws with, which three's
 *  materialColor would square with the map: read at each draw, so the
 *  shadow's pass and a faded copy, which draw the same mesh, read the
 *  car's own coat. */
function readOwnColour(object: Object3D | null | undefined): Color {
    const material: unknown = (object as { material?: unknown } | null)
        ?.material;
    return material &&
        typeof material === "object" &&
        "color" in material &&
        material.color instanceof Color
        ? material.color
        : white;
}

const coatColour = uniform(new Color(1, 1, 1))
    .setGroup(objectGroup)
    .onObjectUpdate(({ object }) => readOwnColour(object));
