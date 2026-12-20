import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
    Color,
    DataTexture,
    InstancedMesh,
    LinearFilter,
    Matrix4,
    MeshLambertMaterial,
    PlaneGeometry,
    Quaternion,
    Vector3,
} from "three";
import type { CharPool, GroundHeightReader } from "./burnScatter";
import {
    fillNear,
    hasNearChunkSince,
    markFilled,
    type NearSet,
} from "./nearInstances";

//  The char pools where a log, a stump or a pile of litter burned out:
//  near-black stains 1.5 to 3 m across with a ragged soft edge, laid flat
//  on the ground's slope a few metres apart. They make the burn read at
//  noon from the play camera, where the ground's 4 m cells cannot draw a
//  pool so small. They take the sun's light and shadow on a Lambert
//  material, the cheapest lit one, since a matte black stain needs no more.
//  They lie flat and hide no one, so only those within `poolReach` of the
//  camera draw, refilled as it moves: one draw of a few hundred pools.

/** The char's colour, about a third of the sunlit ash's value. */
const charColour = new Color("#1a1613");

//  ponytail: `<InstancedModel>` takes a model file, not a geometry and a
//  material made in code, and keeps no near-camera fill, so this set and
//  the other near set draw their own InstancedMesh until the engine supports sharing the set.
/** Metres from the camera within which pools draw, metres the camera
 *  moves before the near pools are gathered again, and the most drawn
 *  at once. */
export const poolReach = 90;
const refillAfter = 2;
const shrinkWidth = 15;
export const poolCapacity = 4000;

/** A ragged round stain, opaque in its middle and soft to nothing at its
 *  edge, its rim moved in and out by a few waves so no pool is a disc. */
function createStainTexture(): DataTexture {
    const size = 128;
    const data = new Uint8Array(size * size * 4);
    for (let row = 0; row < size; row++)
        for (let column = 0; column < size; column++) {
            const x = (column + 0.5) / size - 0.5;
            const y = (row + 0.5) / size - 0.5;
            const angle = Math.atan2(y, x);
            const rim =
                0.4 +
                0.05 * Math.sin(angle * 3 + 1.3) +
                0.035 * Math.sin(angle * 7 + 0.4) +
                0.02 * Math.sin(angle * 13 + 2.1);
            const away = Math.hypot(x, y) / rim;
            const alpha = Math.max(0, Math.min(1, (1 - away) / 0.35));
            //  An alpha map is read from its green, so the shape is grey.
            const value = Math.round(alpha ** 1.4 * 255);
            data.set([value, value, value, 255], (row * size + column) * 4);
        }
    const texture = new DataTexture(data, size, size);
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

const matrix = new Matrix4();
const turn = new Quaternion();
const lean = new Quaternion();
const up = new Vector3(0, 1, 0);
const normal = new Vector3();
const size = new Vector3();
const at = new Vector3();

/** What `writePoolMatrix` takes: the pool, the ground under it, and the
 *  16 numbers to write its matrix into. */
export interface PoolMatrixOptions {
    pool: CharPool;
    readHeight: GroundHeightReader;
    matrix: Float32Array;
}

/** Writes a pool's matrix, laid on the ground's slope, 2 cm above it. */
export function writePoolMatrix({
    pool,
    readHeight,
    matrix: target,
}: PoolMatrixOptions) {
    //  Laid on the slope: the ground's normal from its rise half a metre
    //  either way.
    normal
        .set(
            readHeight(pool.x - 0.5, pool.z) - readHeight(pool.x + 0.5, pool.z),
            1,
            readHeight(pool.x, pool.z - 0.5) - readHeight(pool.x, pool.z + 0.5),
        )
        .normalize();
    lean.setFromUnitVectors(up, normal);
    turn.setFromAxisAngle(up, pool.yawRadians).premultiply(lean);
    size.set(pool.width, 1, pool.width * pool.stretch);
    const y = readHeight(pool.x, pool.z) + 0.02;
    matrix.compose(at.set(pool.x, y, pool.z), turn, size);
    matrix.toArray(target);
}

/** What `<BurnCharPools>` takes: the pools laid so far, as a near set
 *  that grows a tile at a time. */
export interface BurnCharPoolsProps {
    set: NearSet;
}

/** The Deep's char pools in `set`, the nearest drawn. */
export function BurnCharPools({ set }: BurnCharPoolsProps) {
    const camera = useThree((state) => state.camera);
    const geometry = useMemo(
        () => new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
        [],
    );
    const material = useMemo(
        () =>
            new MeshLambertMaterial({
                name: "char-pool",
                color: charColour,
                alphaMap: createStainTexture(),
                transparent: true,
                depthWrite: false,
                polygonOffset: true,
                polygonOffsetFactor: -2,
            }),
        [],
    );
    const mesh = useMemo(() => {
        const made = new InstancedMesh(geometry, material, poolCapacity);
        made.count = 0;
        made.receiveShadow = true;
        //  It always stands round the camera, so the camera never culls it.
        made.frustumCulled = false;
        return made;
    }, [geometry, material]);
    useEffect(
        () => () => {
            geometry.dispose();
            material.alphaMap?.dispose();
            material.dispose();
            mesh.dispose();
        },
        [geometry, material, mesh],
    );
    const filledAt = useMemo(() => new Vector3(Infinity, 0, 0), [set]);
    const filledChunksRef = useRef(0);
    const tick = useRef(0);
    useFrame(() => {
        //  The pools refill on odd ticks and the glints on even ones, each
        //  view counting its own, so no frame pays for both.
        if (tick.current++ % 2 === 0) return;
        const { x, z } = camera.position;
        const isLaidNear =
            set.chunks.length !== filledChunksRef.current &&
            hasNearChunkSince(set, {
                since: filledChunksRef.current,
                at: filledAt,
                reach: poolReach + refillAfter,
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
            reach: poolReach,
            shrinkWidth,
            capacity: poolCapacity,
            matrices: mesh.instanceMatrix.array as Float32Array,
        });
        if (mesh.count > 0) markFilled(mesh.instanceMatrix, mesh.count * 16);
    });
    return <primitive object={mesh} />;
}
