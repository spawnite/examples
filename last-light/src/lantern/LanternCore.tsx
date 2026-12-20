import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import {
    AdditiveBlending,
    type Camera,
    type Color,
    DataTexture,
    DoubleSide,
    InstancedBufferAttribute,
    InstancedMesh,
    LinearFilter,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    PlaneGeometry,
    Quaternion,
    Vector3,
} from "three";
import { setExposureWeight } from "@spawnite/engine";
import { readNightGlowFactor } from "../effects/heldGlow";
import { flickerLight, readFlicker } from "./PaintedFlame";

//  The carried lantern's light inside its glass: one soft warm core and its
//  glow, with no flame's shape, so at a glance the lantern reads as a lit
//  glass rather than a candle in a cage. Hunt: Showdown's and Red Dead
//  Redemption 2's carried lanterns read as a glowing glass at play distance,
//  their flame too small to draw (from memory). One additive card turned to
//  the camera, held through the frame's exposure.

/** Texels across the core's image, made once in code. */
export const coreTexels = 64;
/** The core's warm white at its middle and the amber at its rim, in linear
 *  light, the amber a step redder than the glass's lit film. */
const coreColor = [1, 0.84, 0.6] as const;
const rimColor = [1, 0.5, 0.18] as const;

/** The core's image, RGBA: a small bright middle over a wide soft glow,
 *  falling to none at the rim alike every way, its colour from warm white
 *  to amber as it falls. Its colour carries its strength, for an additive
 *  draw. */
export function readCoreTexels() {
    const texels = new Uint8Array(coreTexels * coreTexels * 4);
    for (let row = 0; row < coreTexels; row++)
        for (let column = 0; column < coreTexels; column++) {
            const across = ((column + 0.5) / coreTexels) * 2 - 1;
            const up = ((row + 0.5) / coreTexels) * 2 - 1;
            const reach = Math.min(Math.hypot(across, up), 1);
            const rim = 1 - reach;
            //  The middle, a fifth of the card across, and the glow round it,
            //  both none at the rim.
            const core = Math.exp(-((reach / 0.22) ** 2));
            const value = Math.min(1, (0.6 * core + 0.4 * rim * rim) * rim);
            const warmth = Math.min(1, reach / 0.6);
            const at = (row * coreTexels + column) * 4;
            for (let channel = 0; channel < 3; channel++)
                texels[at + channel] = Math.round(
                    255 *
                        value *
                        (coreColor[channel] +
                            (rimColor[channel] - coreColor[channel]) * warmth),
                );
            texels[at + 3] = 255;
        }
    //  Its middle whole, so the strength below reads as the core's.
    const peak = texels.reduce(
        (most, value, at) => (at % 4 === 3 ? most : Math.max(most, value)),
        0,
    );
    for (let at = 0; at < texels.length; at++)
        if (at % 4 !== 3) texels[at] = Math.round((texels[at] * 255) / peak);
    return texels;
}

let coreImage: DataTexture | undefined;
function readCoreImage() {
    if (coreImage) return coreImage;
    coreImage = new DataTexture(readCoreTexels(), coreTexels, coreTexels);
    coreImage.magFilter = LinearFilter;
    coreImage.minFilter = LinearFilter;
    coreImage.needsUpdate = true;
    return coreImage;
}

/** The core's breath at `seconds`, a share of its brightness: two slow
 *  waves, 3.7 s and 8.3 s, so it never pulses on a beat. */
export function readCoreBreath(seconds: number, phase: number) {
    return (
        0.04 * Math.sin((seconds * 2 * Math.PI) / 3.7 + phase) +
        0.02 * Math.sin((seconds * 2 * Math.PI) / 8.3 + phase * 1.9)
    );
}

/** The core's clock after a frame of `deltaSeconds`, a long hitch counted
 *  as a tenth of a second. It never wraps, so the breath never jumps. */
export const advanceCoreClock = (seconds: number, deltaSeconds: number) =>
    seconds + Math.min(deltaSeconds, 0.1);

/** The card, a unit square about its middle. */
const coreCard = new PlaneGeometry(1, 1);

/** The core's card, added over what lies behind it, drawn before the
 *  lantern's lit glass, which writes its depth, so it shows through the pane
 *  in front of it, and held through the frame's exposure. */
export function createLanternCore() {
    const made = new Mesh(coreCard, createCoreMaterial());
    made.name = "lantern-core";
    made.renderOrder = -1;
    made.castShadow = false;
    made.raycast = () => undefined;
    return made;
}

/** The core's material: its image added over what lies behind it, held
 *  through the frame's exposure. */
function createCoreMaterial() {
    const material = new MeshBasicMaterial({
        name: "lantern-core",
        map: readCoreImage(),
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        forceSinglePass: true,
        //  Fog would light the card's black corners and draw its square.
        fog: false,
    });
    setExposureWeight(material, 0);
    return material;
}

/** Many lanterns' cores in one draw: each a card turned to the camera, its
 *  size, tint and strength its own, as `LanternCore` draws one.
 *  The instance colour carries both tint and strength. */
export function createLanternCores(count: number) {
    const made = new InstancedMesh(coreCard, createCoreMaterial(), count);
    made.name = "lantern-cores";
    made.renderOrder = -1;
    made.castShadow = false;
    //  The cards turn to the camera each frame, so no bounds hold them.
    made.frustumCulled = false;
    made.raycast = () => undefined;
    return Object.assign(made, {
        instanceColor: new InstancedBufferAttribute(
            new Float32Array(count * 3),
            3,
        ),
    });
}

export interface LanternCoreProps {
    /** Metres from the object it is mounted under to its middle. */
    position: [number, number, number];
    /** Metres across the card. */
    size: number;
    /** Its middle's brightness, the image's colour times this. */
    intensity: number;
    /** How far the light swings round the intensity the game wrote, a share,
     *  as a flame's flicker swings it. */
    lightFlicker: number;
    /** The light it flickers, such as a `PointLight`'s handle. */
    light?: RefObject<{ intensity: number } | null>;
    /** A tint over the image's colour, linear, such as a deeper amber for a
     *  lamp read from far off; the image's own colour where left out. */
    tint?: Color;
    /** A share of its brightness this frame, such as a fade in with the
     *  lamps' share; 1 where left out. */
    readStrength?: () => number;
}

const cameraAt = new Vector3();
const coreAt = new Vector3();
//  Its matrix and turn are the scratch below, made without another import.
const scratch = new Mesh();

/** Turns `core` to face `target`, from its own and its parent's world
 *  matrices as the scene's last walk left them, as three's `lookAt` turns
 *  it but walking no parent: `lookAt` walks every parent up to the scene,
 *  a carrier's bones too, before it reads them. */
export function faceCoreTo(core: Mesh, target: Vector3) {
    coreAt.setFromMatrixPosition(core.matrixWorld);
    const turn = scratch.matrix.lookAt(target, coreAt, core.up);
    core.quaternion.setFromRotationMatrix(turn);
    if (!core.parent) return;
    turn.extractRotation(core.parent.matrixWorld);
    core.quaternion.premultiply(
        scratch.quaternion.setFromRotationMatrix(turn).invert(),
    );
}

/** Turns `core` to face `camera` as it draws, after the scene's walk, so
 *  its parent's matrix is this frame's, and writes its world matrix with
 *  the turn: what the draw reads next. */
export function faceCoreToCamera(core: Mesh, camera: Camera) {
    faceCoreTo(core, cameraAt.setFromMatrixPosition(camera.matrixWorld));
    core.matrix.compose(core.position, core.quaternion, core.scale);
    if (core.parent)
        core.matrixWorld.multiplyMatrices(core.parent.matrixWorld, core.matrix);
    else core.matrixWorld.copy(core.matrix);
}

/** A lantern core that turns to the camera as it draws, round from every
 *  side and from above. */
export function createFacingLanternCore() {
    const made = createLanternCore();
    made.onBeforeRender = (_renderer, _scene, camera) =>
        faceCoreToCamera(made, camera);
    return made;
}

export function LanternCore({
    position,
    size,
    intensity,
    lightFlicker,
    light,
    tint,
    readStrength,
}: LanternCoreProps) {
    const phase = useMemo(() => Math.random() * Math.PI * 2, []);
    const mesh = useMemo(() => createFacingLanternCore(), []);
    useEffect(() => () => mesh.material.dispose(), [mesh]);
    const [x, y, z] = position;
    useEffect(() => {
        mesh.position.set(x, y, z);
    }, [mesh, x, y, z]);
    //  The light's middle, the intensity the game wrote, and what the
    //  flicker last wrote over it.
    const held = useRef({ middle: 0, written: Number.NaN });
    const clock = useRef(0);
    useFrame((_state, deltaSeconds) => {
        clock.current = advanceCoreClock(clock.current, deltaSeconds);
        const seconds = clock.current;
        const breath = readCoreBreath(seconds, phase);
        //  Tuned under the night's exposure, as every held glow is.
        mesh.material.color.setScalar(
            intensity *
                readNightGlowFactor(0) *
                (1 + breath) *
                (readStrength?.() ?? 1),
        );
        if (tint) mesh.material.color.multiply(tint);
        mesh.scale.setScalar(size * (1 + breath * 0.5));
        const lit = light?.current;
        if (lit)
            flickerLight(
                lit,
                held.current,
                lightFlicker * readFlicker(seconds, phase),
            );
    });
    // eslint-disable-next-line react/no-unknown-property
    return <primitive object={mesh} />;
}

/** One core of `LanternCores`: where its middle stands in the world, its
 *  card's metres across and its middle's brightness. */
export interface LanternCorePlace {
    position: readonly [number, number, number];
    size: number;
    intensity: number;
}

export interface LanternCoresProps {
    cores: readonly LanternCorePlace[];
    /** A tint over every core's colour, linear. */
    tint: Color;
    /** Whether the cores show this frame, such as from the dusk on. */
    readShown: () => boolean;
    /** A share of their light this frame, such as a dip; 1 where left out. */
    readStrength?: () => number;
}

const placed = new Matrix4();
const facing = new Quaternion();
const sized = new Vector3();
const middle = new Vector3();

/** Many still lanterns' cores in one draw, each breathing on its own, for
 *  a run of lanterns that give no light, such as a fort's. */
export function LanternCores({
    cores,
    tint,
    readShown,
    readStrength,
}: LanternCoresProps) {
    const mesh = useMemo(() => createLanternCores(cores.length), [cores]);
    useEffect(
        () => () => {
            mesh.material.dispose();
            mesh.dispose();
        },
        [mesh],
    );
    const clock = useRef(0);
    useFrame(({ camera }, deltaSeconds) => {
        mesh.visible = readShown();
        if (!mesh.visible) return;
        clock.current = advanceCoreClock(clock.current, deltaSeconds);
        const strength = readNightGlowFactor(0) * (readStrength?.() ?? 1);
        //  Faced to the camera's plane: a card a few metres off turns no
        //  edge to it.
        camera.getWorldQuaternion(facing);
        const colors = mesh.instanceColor;
        cores.forEach(({ position, size, intensity }, index) => {
            //  Each its own phase, so a row never breathes as one.
            const breath = readCoreBreath(clock.current, index * 2.399);
            sized.setScalar(size * (1 + breath * 0.5));
            placed.compose(middle.set(...position), facing, sized);
            mesh.setMatrixAt(index, placed);
            const value = intensity * strength * (1 + breath);
            colors.setXYZ(
                index,
                tint.r * value,
                tint.g * value,
                tint.b * value,
            );
        });
        mesh.instanceMatrix.needsUpdate = true;
        colors.needsUpdate = true;
    });
    // eslint-disable-next-line react/no-unknown-property
    return <primitive object={mesh} />;
}
