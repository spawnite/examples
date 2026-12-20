import {
    BufferAttribute,
    BufferGeometry,
    Color,
    Mesh,
    Quaternion,
    Vector3,
    type Camera,
    type MeshBasicMaterial,
} from "three";
import { bellyGlow } from "./bellyGlow";
import { createGlowMaterial } from "../effects/effectLook";
import { readGlow } from "../effects/effectSprites";
import { createSceneLayers } from "./sceneLayers";

//  Every car's belly glow in one mesh, one draw for them all however many
//  cars flip or jump at once, drawn only while a glow is lit: each lit glow
//  a card facing the camera, its colour the glow's amber by its brightness.
//  A skin's steady glow under its sills, as Night Tide's, is a card of its
//  own colour laid flat on the sand in the same mesh.

/** One car's glow as the layer draws it, which the car writes each
 *  frame. */
export interface BellyGlowLight {
    isShown: boolean;
    /** The card's middle in the world. */
    place: Vector3;
    brightness: number;
    /** The light's own colour in place of the glow's amber. */
    color?: Color;
    /** The card's half sizes across and up, in the world, where it lies
     *  along them, such as flat on the sand, in place of facing the
     *  camera at the glow's size. */
    halves?: { across: Vector3; up: Vector3 };
}

/** The cards a layer is first made for, four cars' worth; it grows past
 *  them. */
const firstCards = 4;

/** Each corner of a card, as its sides from the middle. */
const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
] as const;

//  Scratch, written in place each frame.
const facing = new Quaternion();
const across = new Vector3();
const up = new Vector3();
const corner = new Vector3();
const amber = new Color();

let glowMaterial: MeshBasicMaterial | undefined;

/** The glow's additive material, drawing each card's vertex colour: one
 *  for every scene's layer, which a layer taken down leaves standing, as
 *  the fire layer's is. */
function readBellyGlowMaterial() {
    if (!glowMaterial) {
        glowMaterial = createGlowMaterial(readGlow());
        glowMaterial.vertexColors = true;
        glowMaterial.name = "Belly glow";
    }
    return glowMaterial;
}

/** Every car's belly glow in one hidden mesh, and the call that draws the
 *  lit ones facing a camera. */
export function createBellyGlowLayer() {
    const lights = new Set<BellyGlowLight>();
    const geometry = new BufferGeometry();
    const mesh = new Mesh(geometry, readBellyGlowMaterial());
    mesh.name = "belly glow";
    mesh.frustumCulled = false;
    mesh.visible = false;
    //  Among the court's transparent marks, as the glow cards are.
    mesh.renderOrder = 3;
    let capacity = 0;
    let place = new BufferAttribute(new Float32Array(0), 3);
    let color = new BufferAttribute(new Float32Array(0), 3);
    /** Makes room for `cards` cards. */
    const holdCards = (cards: number) => {
        if (cards <= capacity) return;
        capacity = Math.max(cards, capacity * 2, firstCards);
        place = new BufferAttribute(new Float32Array(capacity * 4 * 3), 3);
        color = new BufferAttribute(new Float32Array(capacity * 4 * 3), 3);
        const uv = new BufferAttribute(new Float32Array(capacity * 4 * 2), 2);
        const index = new Uint16Array(capacity * 6);
        for (let card = 0; card < capacity; card++) {
            const first = card * 4;
            for (const [at, [x, y]] of corners.entries())
                uv.setXY(first + at, (x + 1) / 2, (y + 1) / 2);
            index.set(
                [first, first + 1, first + 2, first, first + 2, first + 3],
                card * 6,
            );
        }
        geometry.dispose();
        geometry.setAttribute("position", place);
        geometry.setAttribute("color", color);
        geometry.setAttribute("uv", uv);
        geometry.setIndex(new BufferAttribute(index, 1));
        geometry.setDrawRange(0, 0);
    };
    holdCards(firstCards);

    /** Draws every lit glow facing `camera`; answers the cards drawn. */
    const draw = (camera: Camera) => {
        camera.getWorldQuaternion(facing);
        across.set(bellyGlow.width / 2, 0, 0).applyQuaternion(facing);
        up.set(0, bellyGlow.height / 2, 0).applyQuaternion(facing);
        let card = 0;
        for (const light of lights) {
            if (!light.isShown) continue;
            if (light.color) amber.copy(light.color);
            else amber.setRGB(...bellyGlow.color);
            amber.multiplyScalar(light.brightness);
            const cardAcross = light.halves?.across ?? across;
            const cardUp = light.halves?.up ?? up;
            for (const [at, [x, y]] of corners.entries()) {
                corner
                    .copy(light.place)
                    .addScaledVector(cardAcross, x)
                    .addScaledVector(cardUp, y);
                place.setXYZ(card * 4 + at, corner.x, corner.y, corner.z);
                color.setXYZ(card * 4 + at, amber.r, amber.g, amber.b);
            }
            card++;
        }
        mesh.visible = card > 0;
        geometry.setDrawRange(0, card * 6);
        if (mesh.visible) {
            place.needsUpdate = true;
            color.needsUpdate = true;
        }
        return card;
    };

    return {
        mesh,
        draw,
        /** Adds a car's `light` to the layer. */
        addCar(light: BellyGlowLight) {
            lights.add(light);
            holdCards(lights.size);
            return {
                remove() {
                    lights.delete(light);
                },
            };
        },
    };
}

/** A layer of every car's belly glow, as `createBellyGlowLayer` makes
 *  it. */
export type BellyGlowLayer = ReturnType<typeof createBellyGlowLayer>;

/** A one-card copy of the glow's mesh for the loading screen to build its
 *  shader with, drawing with the shared material, which it keeps. */
export function createBellyGlowCopy() {
    const layer = createBellyGlowLayer();
    layer.mesh.visible = true;
    layer.mesh.geometry.setDrawRange(0, 6);
    return layer.mesh;
}

/** Each scene's one layer of belly glows, which every car's glows and a
 *  skin's sill glows join. */
export const bellyGlowLayers = createSceneLayers(createBellyGlowLayer);
