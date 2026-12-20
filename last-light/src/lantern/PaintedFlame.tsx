import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import {
    type BufferGeometry,
    DoubleSide,
    Mesh,
    MeshBasicMaterial,
    PlaneGeometry,
    SRGBColorSpace,
    type Texture,
    TextureLoader,
    Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

//  A lamp's flame as a painted card: one of three painted frames of a
//  teardrop with a dark root and a pale heart, `scripts/props/paint_flame.py`
//  writes them, the card turned about its upright to the camera, stepping
//  through the frames as it flickers. The engine's `Flame` shades one
//  teardrop that blooms whole into a pale ball at 5 m; here the heart
//  passes the bloom threshold and the root never does, so the flame keeps
//  its shape. A texture on three's own unlit material, no shader of its
//  own, so it draws under either renderer.

const flameFile = "assets/props/painted-flame.webp";
/** The frames side by side in the image. */
export const frameCount = 3;
/** A frame's width over its height, as the image paints it. */
const frameAspect = 0.5;

let atlas: Texture | undefined;
/** The flame's frames side by side, loaded once for every flame. */
export function readFlameAtlas() {
    if (atlas) return atlas;
    atlas = new TextureLoader().load(flameFile);
    atlas.colorSpace = SRGBColorSpace;
    return atlas;
}

export interface PaintedFlameProps {
    /** Metres from the object it is mounted under to the flame's foot. */
    position: [number, number, number];
    /** Metres tall. */
    height: number;
    /** Metres wide: a lamp's narrow flame at half its height, a torch's
     *  open flame wider. Left out, half its height. */
    width?: number;
    /** Its brightness: the painted colour times this, so the heart blooms
     *  past the look's threshold. */
    intensity: number;
    /** How far its height and its light swing as it flickers, a share. */
    flicker: number;
    /** Frames it steps through a second. */
    framesPerSecond?: number;
    /** A row of flames fixed across the sill of a firebox. */
    hearth?: boolean;
    /** A light whose intensity flickers with it, around the intensity the
     *  game last wrote, such as a `PointLight`'s handle. */
    light?: RefObject<{ intensity: number } | null>;
}

/** A torch's open flame: the lantern's teardrop, twice as tall and
 *  wider. At the lantern's half-height width its dark root vanished on
 *  the dark and only its pale tip showed, a gold needle. */
export const torchFlame = {
    height: 0.34,
    width: 0.22,
    intensity: 2.8,
    flicker: 0.07,
    framesPerSecond: 9,
} as const satisfies Omit<PaintedFlameProps, "position">;

/** A flicker's value at `seconds`, -1 to 1: three quick waves and a slow
 *  one at periods no two share, so two flames flicker apart. */
export function readFlicker(seconds: number, phase: number) {
    return (
        0.35 * Math.sin(seconds * 2 * Math.PI * 7.3 + phase) +
        0.25 * Math.sin(seconds * 2 * Math.PI * 11.1 + phase * 1.7) +
        0.15 * Math.sin(seconds * 2 * Math.PI * 13.9 + phase * 2.3) +
        0.25 * Math.sin(seconds * 2 * Math.PI * 1.7 + phase * 0.6)
    );
}

/** One card a unit square, its foot at the origin, a frame's UVs on it:
 *  one geometry a frame, shared by every flame, so a step to the next
 *  frame swaps the geometry and uploads no buffer. */
const frameCards = Array.from({ length: frameCount }, (_, frame) => {
    const card = new PlaneGeometry(1, 1);
    card.translate(0, 0.5, 0);
    const uv = card.attributes.uv;
    const left = frame / frameCount;
    const right = (frame + 1) / frameCount;
    //  PlaneGeometry's corners: top left, top right, bottom left, bottom
    //  right.
    uv.setXY(0, left, 1);
    uv.setXY(1, right, 1);
    uv.setXY(2, left, 0);
    uv.setXY(3, right, 0);
    return card;
});

// Stagger the painted frames and heights across the coal bed. Each
// frame shares one geometry across all kilns, so a mouth takes one draw.
const hearthCards = frameCards.map((center, frame) => {
    const left = frameCards[(frame + 1) % frameCount];
    const right = frameCards[(frame + 2) % frameCount];
    return mergeGeometries([
        right.clone().scale(0.7, 0.46, 1).translate(-0.8, 0, -0.045),
        left.clone().scale(0.9, 0.78, 1).translate(-0.43, 0, -0.012),
        center,
        right.clone().scale(0.94, 0.64, 1).translate(0.42, 0, -0.012),
        left.clone().scale(0.65, 0.52, 1).translate(0.79, 0, -0.045),
    ]);
});

/** A flame's card, its first frame on it, cut at the outline's half. */
export function createFlameCard(geometry: BufferGeometry = frameCards[0]) {
    const material = new MeshBasicMaterial({
        name: "painted-flame",
        map: readFlameAtlas(),
        alphaTest: 0.5,
        side: DoubleSide,
    });
    const made = new Mesh(geometry, material);
    made.name = "flame";
    made.castShadow = false;
    made.raycast = () => undefined;
    return made;
}

/** Swings `light` round the intensity the game last wrote by `wave`, a
 *  share, and keeps in `held` that middle and what it wrote over it, so a
 *  new write by the game moves the middle and its own write does not. */
export function flickerLight(
    light: { intensity: number },
    held: { middle: number; written: number },
    wave: number,
) {
    if (light.intensity !== held.written) held.middle = light.intensity;
    light.intensity = held.middle * (1 + wave);
    held.written = light.intensity;
}

const cameraAt = new Vector3();
const flameAt = new Vector3();

export function PaintedFlame({
    position,
    height,
    width = height * frameAspect,
    intensity,
    flicker,
    framesPerSecond = 7,
    hearth = false,
    light,
}: PaintedFlameProps) {
    const phase = useMemo(() => Math.random() * Math.PI * 2, []);
    const cards = hearth ? hearthCards : frameCards;
    const mesh = useMemo(() => createFlameCard(cards[0]), [cards]);
    useEffect(
        //  The frame cards are shared and stay.
        () => () => mesh.material.dispose(),
        [mesh],
    );
    useEffect(() => {
        mesh.material.color.setScalar(intensity);
    }, [mesh, intensity]);
    const [x, y, z] = position;
    useEffect(() => {
        mesh.position.set(x, y, z);
    }, [mesh, x, y, z]);
    //  The light's middle, the intensity the game wrote, and what the
    //  flame last wrote over it.
    const swing = useRef({ middle: 0, written: Number.NaN });
    const clock = useRef(0);
    useFrame(({ camera }, deltaSeconds) => {
        clock.current = (clock.current + Math.min(deltaSeconds, 0.1)) % 1000;
        const seconds = clock.current;
        const wave = flicker * readFlicker(seconds, phase);
        mesh.scale.set(width * (1 + wave * 0.5), height * (1 + wave), 1);
        // A billboard would turn the ends of the fire into the clay.
        if (!hearth) {
            camera.getWorldPosition(cameraAt);
            mesh.getWorldPosition(flameAt);
            mesh.lookAt(cameraAt.x, flameAt.y, cameraAt.z);
        }
        const frame =
            Math.floor(seconds * framesPerSecond + phase) % frameCount;
        mesh.geometry = cards[frame];
        const lit = light?.current;
        //  The light swings with the flame's own flicker.
        if (lit) flickerLight(lit, swing.current, wave);
    });
    //  A fiber element, whose props are three's, not the DOM's.
    return (
        <>
            {/* Fiber elements, whose props are three's, not the DOM's. */}
            {/* eslint-disable-next-line react/no-unknown-property */}
            <primitive object={mesh} />
        </>
    );
}
