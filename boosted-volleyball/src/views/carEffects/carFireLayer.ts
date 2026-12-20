import { inverseExposure } from "@spawnite/engine/nodes";
import {
    BufferAttribute,
    BufferGeometry,
    CustomBlending,
    Mesh,
    OneFactor,
    OneMinusSrcAlphaFactor,
    Quaternion,
    Vector3,
    type Camera,
} from "three";
import { positionWorld, saturate, texture, vec4, vertexColor } from "three/tsl";
import { MeshBasicNodeMaterial } from "three/webgpu";
import { readLick, type Burst, type DrawnLick } from "./carBursts";
import { readFireLick } from "./carFireSprite";

//  Every car's bursts of fire in one mesh, one draw for them all, drawn
//  only while a lick burns: each lick a card facing the camera. A card is
//  drawn nearer the camera by its size, at the same size on the screen, as
//  Unreal's camera offset draws a sprite, to keep a tyre or the body beside
//  it from cutting it along a hard line, and it fades out as it nears the
//  floor, which would cut it the same way.
//
//  ponytail: the bursts draw their own cards, since the engine's particles
//  age a burst by a whole frame before they draw it, which a fire of
//  0.05 s cannot spare. A burst aged from its first draw would replace
//  them.

let fireMaterial: MeshBasicNodeMaterial | undefined;

/** The height over the court's floor, at y 0, under which a card fades
 *  out, metres: short, so a jump's skirt along the floor keeps its fire. */
const floorFade = 0.06;

/** How much of what is behind it a lick covers, where it covers whole: the
 *  rest of its light adds, so it glows over the sand as burning gas does
 *  and never dulls it to a brown, while an added glow alone would pale to
 *  white over it. */
const fireCover = 0.85;
/** How far past white a lick's hottest texels burn, which the bloom takes:
 *  its blue, near its heat, squared and times this. */
const coreBurn = 3;

/** Burning gas, with a white-hot core, that holds its light at any hour. */
function readFireMaterial() {
    if (!fireMaterial) {
        fireMaterial = new MeshBasicNodeMaterial({
            transparent: true,
            depthWrite: false,
            toneMapped: false,
            name: "Car fire",
        });
        //  Its colour comes premultiplied by its cover, and only
        //  `fireCover` of that cover takes away what is behind it.
        fireMaterial.blending = CustomBlending;
        fireMaterial.blendSrc = OneFactor;
        fireMaterial.blendDst = OneMinusSrcAlphaFactor;
        fireMaterial.blendSrcAlpha = OneFactor;
        fireMaterial.blendDstAlpha = OneMinusSrcAlphaFactor;
        const map = texture(readFireLick());
        const tint = vertexColor();
        //  A lick that has cooled burns no core: its blue has gone.
        const hot = map.b.mul(tint.b);
        const cover = map.a
            .mul(tint.a)
            .mul(saturate(positionWorld.y.div(floorFade)));
        fireMaterial.colorNode = vec4(
            map.rgb
                .mul(tint.rgb)
                .mul(hot.mul(hot).mul(coreBurn).add(1))
                .mul(inverseExposure)
                .mul(cover),
            cover.mul(fireCover),
        );
    }
    return fireMaterial;
}

/** A one-card copy of the fire's mesh for the loading screen to build its
 *  shader with, drawing with the shared material, which it keeps. */
export function createCarFireCopy() {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(4 * 3), 3),
    );
    geometry.setAttribute(
        "color",
        new BufferAttribute(new Float32Array(4 * 4), 4),
    );
    geometry.setAttribute(
        "uv",
        new BufferAttribute(new Float32Array(4 * 2), 2),
    );
    geometry.setIndex(
        new BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1),
    );
    return new Mesh(geometry, readFireMaterial());
}

/** Each corner of a lick's card, as its sides from the middle. */
const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
] as const;

/** The cards a layer is first made for, four cars' worth of today's
 *  bursts at their most amount; it grows past them. */
const firstCards = 4 * 380;

//  Scratch, written in place each frame.
const facing = new Quaternion();
const unfacing = new Quaternion();
const flight = new Vector3();
const eye = new Vector3();
const toEye = new Vector3();
const middle = new Vector3();
const across = new Vector3();
const up = new Vector3();
const corner = new Vector3();
const drawn: DrawnLick = {
    place: new Vector3(),
    size: 0,
    red: 0,
    green: 0,
    blue: 0,
    alpha: 0,
};

/** One car's bursts in a fire layer. */
export interface LaidFires {
    /** Takes the car's bursts out of the layer. */
    remove: () => void;
}

/** Every car's bursts in one hidden mesh, and the call that draws the ones
 *  burning facing a camera. */
export function createCarFireLayer() {
    const cars = new Set<readonly Burst[]>();
    const geometry = new BufferGeometry();
    const mesh = new Mesh(geometry, readFireMaterial());
    mesh.name = "car fire";
    mesh.frustumCulled = false;
    mesh.visible = false;
    let capacity = 0;
    let place = new BufferAttribute(new Float32Array(0), 3);
    let color = new BufferAttribute(new Float32Array(0), 4);
    /** Makes room for `cards` cards. */
    const holdCards = (cards: number) => {
        if (cards <= capacity) return;
        capacity = Math.max(cards, capacity * 2, firstCards);
        place = new BufferAttribute(new Float32Array(capacity * 4 * 3), 3);
        color = new BufferAttribute(new Float32Array(capacity * 4 * 4), 4);
        const uv = new BufferAttribute(new Float32Array(capacity * 4 * 2), 2);
        const index =
            capacity * 4 > 0xffff
                ? new Uint32Array(capacity * 6)
                : new Uint16Array(capacity * 6);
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
    const readCards = () => {
        let cards = 0;
        for (const bursts of cars)
            for (const burst of bursts) cards += burst.licks.length;
        return cards;
    };
    holdCards(firstCards);

    /** Draws every burning lick facing `camera`; answers the cards
     *  drawn. */
    const draw = (camera: Camera) => {
        facing.copy(camera.quaternion);
        unfacing.copy(facing).invert();
        eye.setFromMatrixPosition(camera.matrixWorld);
        let card = 0;
        for (const bursts of cars)
            for (const burst of bursts)
                for (let index = 0; index < burst.count; index++) {
                    const lick = burst.licks[index];
                    if (!lick) break;
                    const { alpha, red, green, blue, size } = readLick(
                        drawn,
                        burst,
                        lick,
                    );
                    if (alpha === 0) continue;
                    //  Its size nearer the eye, or a tyre's width, never
                    //  past it, and shrunk by as much, so it covers the same.
                    toEye.subVectors(eye, drawn.place);
                    const far = toEye.length();
                    const pull = Math.min(Math.max(size, leastPull), far / 2);
                    middle
                        .copy(drawn.place)
                        .addScaledVector(toEye, far > 0 ? pull / far : 0);
                    const drawnSize = far > 0 ? (size * (far - pull)) / far : 0;
                    //  A stretched lick is drawn long along its flight
                    //  as the screen sees it, by how much of it crosses
                    //  the screen.
                    let turn = lick.turn;
                    let long = 1;
                    const { stretch = 0 } = burst.look;
                    flight.copy(lick.velocity).applyQuaternion(unfacing);
                    const speed = flight.length();
                    if (stretch > 0 && speed > 0) {
                        turn = Math.atan2(-flight.x, flight.y);
                        long +=
                            (stretch * Math.hypot(flight.x, flight.y)) / speed;
                    }
                    const cos = (Math.cos(turn) * drawnSize) / 2;
                    const sin = (Math.sin(turn) * drawnSize) / 2;
                    across.set(cos, sin, 0).applyQuaternion(facing);
                    up.set(-sin * long, cos * long, 0).applyQuaternion(facing);
                    for (const [at, [x, y]] of corners.entries()) {
                        corner
                            .copy(middle)
                            .addScaledVector(across, x)
                            .addScaledVector(up, y);
                        place.setXYZ(
                            card * 4 + at,
                            corner.x,
                            corner.y,
                            corner.z,
                        );
                        color.setXYZW(card * 4 + at, red, green, blue, alpha);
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
        /** Adds a car's `bursts` to the layer. */
        addCar(bursts: readonly Burst[]): LaidFires {
            cars.add(bursts);
            holdCards(readCards());
            return {
                remove() {
                    cars.delete(bursts);
                },
            };
        },
    };
}

/** A layer of every car's fire, as `createCarFireLayer` makes it. */
export type CarFireLayer = ReturnType<typeof createCarFireLayer>;

/** How much nearer the eye a lick's card is drawn at the least, metres: a
 *  rear tyre's width, so a lick a jump throws out through a tyre draws in
 *  front of it and is never cut into slivers by it. */
export const leastPull = 0.22;
