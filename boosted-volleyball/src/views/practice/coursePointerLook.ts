import {
    BufferGeometry,
    Color,
    CylinderGeometry,
    DoubleSide,
    AdditiveBlending,
    ExtrudeGeometry,
    ShapeGeometry,
    IcosahedronGeometry,
    BoxGeometry,
    Shape,
    Vector2,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
    abs,
    clamp,
    dot,
    float,
    mix,
    normalView,
    normalize,
    positionLocal,
    positionViewDirection,
    pow,
    uniform,
    vec3,
} from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import type { CoursePad } from "../../practice/activity";
import {
    bodyBevel,
    bodyDepth,
    pointerOutline,
    readTurnRoundOutline,
    rimBack,
    rimGrowth,
    type PointerPoint,
} from "./coursePointer";
import { deckLampHeight, readDeckLamps } from "./courseDecks";

//  How the course's pointer, the landing deck's beacon and its lamps are
//  drawn: an arrow with a body, a column of feathered light, and a lit
//  edge with a lamp at each corner.

/** An extruded body of `outline`, its middle at the origin in depth too,
 *  so it turns about its own middle. */
function makeBody(outline: readonly PointerPoint[]) {
    const shape = new Shape(outline.map(({ x, y }) => new Vector2(x, y)));
    const geometry = new ExtrudeGeometry(shape, {
        depth: bodyDepth,
        bevelEnabled: true,
        bevelThickness: bodyBevel,
        bevelSize: bodyBevel,
        bevelSegments: 2,
        curveSegments: 1,
    });
    return geometry.translate(0, 0, -bodyDepth / 2);
}

/** The pointer's bodies and their rims: the arrow, and the turn round
 *  glyph with its head to either side. */
export function makePointerBodies() {
    const outlines = [
        pointerOutline,
        readTurnRoundOutline(1),
        readTurnRoundOutline(-1),
    ];
    return new Map(
        outlines.map((outline) => {
            const body = makeBody(outline);
            const rim = new ShapeGeometry(
                new Shape(outline.map(({ x, y }) => new Vector2(x, y))),
            )
                .scale(rimGrowth, rimGrowth, 1)
                .translate(0, 0, -rimBack);
            return [outline, { body, rim }] as const;
        }),
    );
}

/** The arrow's colour leading to a ring, and to the landing deck: the
 *  finish's light check, one solid colour so its outline stays whole. */
const pointerGold = new Color("#ffc65c");
const landingCream = new Color("#fff6e4").multiplyScalar(1.3);
const rimColor = new Color("#24170a");
/** How much of the scene the soft rim hides. */
const rimOpacity = 0.5;

/** The pointer's body: lit from over the camera's left so its bevel's
 *  faces shade apart as a wedge, gold to a ring and cream to the landing
 *  deck. `landing` is 1 for the landing deck's arrow. */
export function makePointerMaterial() {
    const landing = uniform(0);
    const material = new MeshBasicNodeMaterial({ fog: false });
    const light = normalize(vec3(-0.35, 0.6, 0.72));
    //  A high floor keeps the faces turned from the light near the body's
    //  colour, so a light colour never greys.
    const shade = float(0.62).add(clamp(dot(normalView, light), 0, 1).mul(0.5));
    const gold = vec3(pointerGold.r, pointerGold.g, pointerGold.b);
    const cream = vec3(landingCream.r, landingCream.g, landingCream.b);
    material.colorNode = mix(gold, cream, landing).mul(shade);
    material.toneMapped = false;
    return { material, landing };
}

/** The soft dark rim behind the pointer's body, a flat outline that
 *  shows the scene through it, so the body reads on sky and sand. */
export function makePointerRimMaterial() {
    const material = new MeshBasicNodeMaterial({
        fog: false,
        transparent: true,
        opacity: rimOpacity,
        depthWrite: false,
    });
    material.colorNode = vec3(rimColor.r, rimColor.g, rimColor.b);
    material.toneMapped = false;
    return material;
}

/** The share of the column's height over which its foot fades in. */
const footShare = 0.05;

/** A column of light 1 tall and 1 across from its foot, its sides open. */
export function makeBeaconColumn() {
    return new CylinderGeometry(1, 1, 1, 24, 6, true).translate(0, 0.5, 0);
}

/** The column's light: soft at its edges, where the eye looks along its
 *  surface, bright at the foot and gone at the top, scaled by `strength`
 *  as the camera nears the deck. */
export function makeBeaconMaterial(color: Color) {
    const strength = uniform(1);
    const material = new MeshBasicNodeMaterial({
        fog: false,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        side: DoubleSide,
        //  Added light sums the same in any order: one pass for both faces.
        forceSinglePass: true,
    });
    const facing = pow(abs(dot(normalView, positionViewDirection)), 2.2);
    const fall = pow(float(1).sub(clamp(positionLocal.y, 0, 1)), 1.6).mul(
        //  Its foot rises from nothing, so it leaves no edge on the deck.
        clamp(positionLocal.y.div(footShare), 0, 1),
    );
    material.colorNode = vec3(color.r, color.g, color.b)
        .mul(facing)
        .mul(fall)
        .mul(strength);
    material.toneMapped = false;
    return { material, strength };
}

/** Each corner lamp's radius, metres. */
const lampRadius = 0.32;

/** The lit trim round the top of the deck `pad`'s edge, and a lamp on a
 *  short post over each corner, as one geometry about the deck's middle. */
export function makeDeckTrim(pad: CoursePad) {
    const [x, y, z] = pad.center;
    const [width, depth] = pad.size;
    const strip = 0.2;
    const lift = 0.04;
    const parts: BufferGeometry[] = [
        new BoxGeometry(width + strip, lift, strip).translate(0, 0, depth / 2),
        new BoxGeometry(width + strip, lift, strip).translate(0, 0, -depth / 2),
        new BoxGeometry(strip, lift, depth).translate(width / 2, 0, 0),
        new BoxGeometry(strip, lift, depth).translate(-width / 2, 0, 0),
    ];
    for (const [lx, ly, lz] of readDeckLamps(pad)) {
        parts.push(
            new BoxGeometry(0.12, deckLampHeight, 0.12).translate(
                lx - x,
                ly - y - deckLampHeight / 2,
                lz - z,
            ),
            new IcosahedronGeometry(lampRadius, 1).translate(
                lx - x,
                ly - y,
                lz - z,
            ),
        );
    }
    const merged = mergeGeometries(parts.map((part) => part.toNonIndexed()));
    for (const part of parts) part.dispose();
    return merged;
}
