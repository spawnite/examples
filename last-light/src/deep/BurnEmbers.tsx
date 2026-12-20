import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
    BufferGeometry,
    Color,
    DoubleSide,
    Float32BufferAttribute,
    InstancedBufferAttribute,
    InstancedMesh,
    Matrix4,
    Quaternion,
    Vector3,
} from "three";
import { setExposureWeight, useWorld } from "@spawnite/engine";
import { createGroundGlow } from "../effects/groundGlow";
import {
    NightPhase,
    nightSeconds,
    readLightNightShare,
    readNightClock,
    type NightClock,
} from "../night/clock";
import { nightScreenExposure } from "../scenes/forestLooks";
import type { EmberGlint, GroundHeightReader } from "./burnScatter";
import {
    fillNear,
    hasNearChunkSince,
    markFilled,
    type NearSet,
} from "./nearInstances";

//  The embers left in the Deep's char: small glints in the lantern's
//  colour family, in the char pools and on the charred limbs, steady and
//  dying down through the night, so a player reads the burn past the line
//  at night from 20 m.
//  They glow in the picture and light nothing, held through the hour's
//  exposure, so Low draws what High does and no light slot is spent.
//  Decoration: each glint is a few centimetres, too small to hide anyone.
//  Only the glints within `glintReach` of the camera draw, refilled as it
//  moves, so the field costs one draw of a few hundred glints.
//  An ember coal a shade drops is a pickup with a model, a bright pool and
//  sparks; a glint is a bare point in a char pool, so the two never read
//  alike. The glints are one draw, so they hold steady: one pulse would
//  beat them all in step.

/** A glint's colour at its whole, an ember orange with its blue near 0,
 *  so a grade that spares only near-pure colours keeps it orange. */
const glintColour = new Color("#ff7400");
/** The share of a glint's strength left by day, when the sun drowns it,
 *  and the share it has died to by the night's end, before the dawn takes
 *  the rest (estimates, to read in the night shots). */
const dayShare = 0.12;
const dawnShare = 0.35;

/** How strongly the embers glow at `clock`, 0 to 1: rising with the
 *  dark at dusk, whole as the night falls, dying down through it to
 *  `dawnShare` by its end, and out with the dawn to the day's share. */
export function readEmberShare(clock: NightClock | undefined): number {
    if (!clock) return 1;
    const dark = readLightNightShare(clock);
    const spent =
        clock.phase === NightPhase.Night
            ? clock.phaseSeconds / nightSeconds
            : clock.phase === NightPhase.Dawn
              ? 1
              : 0;
    const night = 1 - (1 - dawnShare) * spent;
    return dayShare + (night - dayShare) * dark;
}

//  ponytail: `<InstancedModel>` takes a model file, not a geometry and a
//  material made in code, and keeps no near-camera fill, so this set and
//  the other near set draw their own InstancedMesh until the engine supports sharing the set.
/** Metres from the camera within which glints draw, metres the camera
 *  moves before the near glints are gathered again, and the most drawn
 *  at once. */
export const glintReach = 90;
const refillAfter = 2;
const shrinkWidth = 15;
export const glintCapacity = 6000;

/** One glint's shape, a soft round point of glow a few centimetres
 *  across: two crossed upright cards, which a player at eye height sees
 *  side on, each mapped to the round falloff. The upright cards' middle
 *  stands a little above the ash, so the whole disc shows and none reads
 *  as a cone. */
export function createGlintGeometry(): BufferGeometry {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const card = (corners: [number, number, number][]) => {
        const start = positions.length / 3;
        for (const corner of corners) positions.push(...corner);
        uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
        indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
    };
    const [half, low, high] = [0.05, 0.01, 0.11];
    card([
        [-half, low, 0],
        [half, low, 0],
        [half, high, 0],
        [-half, high, 0],
    ]);
    card([
        [0, low, -half],
        [0, low, half],
        [0, high, half],
        [0, high, -half],
    ]);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    return geometry;
}

/** The glints' material, added over the picture and held through the
 *  frame's exposure. */
function createGlintMaterial() {
    const material = createGroundGlow("ember-glint", glintColour);
    material.side = DoubleSide;
    setExposureWeight(material, 0);
    return material;
}

const matrix = new Matrix4();
const turn = new Quaternion();
const up = new Vector3(0, 1, 0);
const at = new Vector3();
const size = new Vector3();

/** What `writeGlint` takes: the glint, the ground under it, and the 16
 *  numbers of its matrix and 3 of its colour to write. */
export interface GlintWriteOptions {
    glint: EmberGlint;
    readHeight: GroundHeightReader;
    matrix: Float32Array;
    colour: Float32Array;
}

/** Writes a glint's matrix and colour, on the ground, turned and sized by
 *  its own hash, its brightness its colour. */
export function writeGlint({
    glint,
    readHeight,
    matrix: target,
    colour,
}: GlintWriteOptions) {
    turn.setFromAxisAngle(
        up,
        (glint.x * 12.9898 + glint.z * 78.233) % (Math.PI * 2),
    );
    size.setScalar(0.8 + 0.5 * glint.brightness);
    const y = readHeight(glint.x, glint.z) + glint.lift;
    matrix.compose(at.set(glint.x, y, glint.z), turn, size);
    matrix.toArray(target);
    colour.fill(glint.brightness);
}

/** What `<BurnEmbers>` takes: the glints laid so far, as a near set that
 *  grows a tile at a time. */
export interface BurnEmbersProps {
    set: NearSet;
}

/** The Deep's ember glints in `set`, the nearest drawn. */
export function BurnEmbers({ set }: BurnEmbersProps) {
    const world = useWorld();
    const camera = useThree((state) => state.camera);
    const geometry = useMemo(() => createGlintGeometry(), []);
    const material = useMemo(() => createGlintMaterial(), []);
    const mesh = useMemo(() => {
        const made = new InstancedMesh(geometry, material, glintCapacity);
        made.instanceColor = new InstancedBufferAttribute(
            new Float32Array(glintCapacity * 3),
            3,
        );
        made.count = 0;
        //  It always stands round the camera, so the camera never culls it.
        made.frustumCulled = false;
        made.renderOrder = 1;
        return made;
    }, [geometry, material]);
    useEffect(
        () => () => {
            geometry.dispose();
            material.dispose();
            mesh.dispose();
        },
        [geometry, material, mesh],
    );
    const filledAt = useMemo(() => new Vector3(Infinity, 0, 0), [set]);
    const strength = useMemo(() => new Color(), []);
    const filledChunksRef = useRef(0);
    const tick = useRef(0);
    useFrame(() => {
        material.color.copy(
            strength
                .copy(glintColour)
                .multiplyScalar(
                    readEmberShare(readNightClock(world)) * nightScreenExposure,
                ),
        );
        //  The glints refill on even ticks and the pools on odd ones.
        if (tick.current++ % 2 === 1) return;
        const { x, z } = camera.position;
        const isLaidNear =
            set.chunks.length !== filledChunksRef.current &&
            hasNearChunkSince(set, {
                since: filledChunksRef.current,
                at: filledAt,
                reach: glintReach + refillAfter,
            });
        filledChunksRef.current = set.chunks.length;
        if (
            !isLaidNear &&
            Math.hypot(x - filledAt.x, z - filledAt.z) < refillAfter
        )
            return;
        filledAt.set(x, 0, z);
        mesh.count = fillNear({
            set,
            x,
            z,
            reach: glintReach,
            shrinkWidth,
            capacity: glintCapacity,
            matrices: mesh.instanceMatrix.array as Float32Array,
            colours: mesh.instanceColor!.array as Float32Array,
        });
        //  Static buffers, so a refill uploads its glints once: three's node
        //  renderer uploads a dynamic buffer whole at every render call.
        if (mesh.count === 0) return;
        markFilled(mesh.instanceMatrix, mesh.count * 16);
        markFilled(mesh.instanceColor!, mesh.count * 3);
    });
    return <primitive object={mesh} />;
}
