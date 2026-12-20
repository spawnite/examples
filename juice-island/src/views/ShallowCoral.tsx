import {
    useActiveQualityLevel,
    useWorld,
    WaterContactFoam,
} from "@spawnite/engine";
import {
    type IslandGround,
    readIslandGround,
    useIslandSurface,
} from "./islandGround";
import { useLayoutEffect, useMemo, useRef } from "react";
import {
    Color,
    IcosahedronGeometry,
    type InstancedMesh,
    Matrix4,
    MeshStandardMaterial,
    Quaternion,
    Vector3,
} from "three";
import { dockZone, isInZone, mooring, trailFootprint } from "../land/layout";
import { lowQualities } from "./lowQuality";
import { hashPoint } from "./scatter";

//  The coral under the shallows round the island: sage green
//  clumps that show through the clear water, each a tight cluster of
//  round, bumpy heads on the bed, all of them one instanced draw. Worked out
//  once, at the first draw, as the rocks are: a room draws nothing and
//  lays none.

/** The bed's heights, under the sea at 0, between which coral grows: deep
 *  enough to stand under the water, shallow enough to show through it. */
const coralBed = [-2.4, -0.4] as const;
/** Metres between two candidate clumps, and the share that grows one. */
const clumpCell = 4.5;
const clumpShare = 0.85;
/** The lumps in a clump, and the metres they spread from its middle. */
const clumpLumps = [8, 14] as const;
const clumpSpread = 1.7;
/** A head's radius across, and its height as a share of that; the metres
 *  of water kept over the tallest, which sinks a head into a shallow bed
 *  rather than flattening it, so the clumps rise near the surface as
 *  round heads. The least metres a head stands above the bed, below which
 *  it is left out. */
const lumpRadius = [0.8, 1.15] as const;
const lumpFlatness = 0.85;
const waterOver = 0.12;
const lowestCap = 0.25;
/** The greens the heads take one of, so a clump is not one flat colour,
 *  each lighter than the frame's pixels, since the water darkens them. */
const coralColours = ["#46907a", "#3b806c", "#559c80", "#327262"];
/** How far each corner of a head is pushed in or out, as a share of its
 *  radius, so its top reads as the frame's bumpy heads. */
const headBumps = 0.24;

interface Lump {
    position: Vector3;
    scale: Vector3;
    turn: number;
    colour: Color;
}

function layCoral(ground: IslandGround): Lump[] {
    const half = ground.size / 2 - clumpCell;
    const lumps: Lump[] = [];
    const point = { x: 0, z: 0 };
    for (let cellX = -half; cellX < half; cellX += clumpCell)
        for (let cellZ = -half; cellZ < half; cellZ += clumpCell) {
            if (hashPoint(cellX, cellZ, 11) > clumpShare) continue;
            point.x = cellX + (hashPoint(cellX, cellZ, 12) - 0.5) * clumpCell;
            point.z = cellZ + (hashPoint(cellX, cellZ, 13) - 0.5) * clumpCell;
            const height = ground.readHeightAt(point);
            if (height < coralBed[0] || height > coralBed[1]) continue;
            //  The boat's water, the dock and the mangrove trail stay clear.
            if (
                isInZone(mooring, point.x, point.z, 3) ||
                isInZone(dockZone, point.x, point.z, 3) ||
                trailFootprint.some((zone) =>
                    isInZone(zone, point.x, point.z, 1.5),
                )
            )
                continue;
            const count =
                clumpLumps[0] +
                Math.floor(
                    hashPoint(cellX, cellZ, 14) *
                        (clumpLumps[1] - clumpLumps[0] + 1),
                );
            for (let lump = 0; lump < count; lump++) {
                const angle = hashPoint(cellX + lump, cellZ, 15) * Math.PI * 2;
                const reach = hashPoint(cellX, cellZ + lump, 16) * clumpSpread;
                const x = point.x + Math.cos(angle) * reach;
                const z = point.z + Math.sin(angle) * reach;
                const bed = ground.readHeightAt({ x, z });
                const across =
                    lumpRadius[0] +
                    hashPoint(x, z, 19) * (lumpRadius[1] - lumpRadius[0]);
                //  Its middle stands a third of its height above the bed,
                //  or sinks into a shallow bed, so it keeps its dome.
                const tall = across * lumpFlatness;
                const middle = Math.min(bed + tall / 3, -waterOver - tall);
                if (middle + tall - bed < lowestCap) continue;
                lumps.push({
                    position: new Vector3(x, middle, z),
                    scale: new Vector3(across, tall, across),
                    turn: hashPoint(x, z, 18) * Math.PI * 2,
                    colour: new Color(
                        coralColours[
                            Math.floor(
                                hashPoint(x, z, 20) * coralColours.length,
                            )
                        ],
                    ),
                });
            }
        }
    return lumps;
}

/** A coral head: a ball of small facets, each corner pushed in or out by
 *  where it lies, so the faces that share it stay joined. */
function buildHead(detail: number) {
    const geometry = new IcosahedronGeometry(1, detail);
    const position = geometry.getAttribute("position");
    for (let index = 0; index < position.count; index++) {
        const x = position.getX(index);
        const y = position.getY(index);
        const z = position.getZ(index);
        const push =
            1 + (hashPoint(x * 9 + y * 5, z * 9 - y * 3, 22) - 0.5) * headBumps;
        position.setXYZ(index, x * push, y * push, z * push);
    }
    geometry.computeVertexNormals();
    return geometry;
}

const laid = new WeakMap<IslandGround, Lump[]>();
const yAxis = new Vector3(0, 1, 0);
const matrix = new Matrix4();
const rotation = new Quaternion();

/** The coral in the shallows, one instanced draw of every lump. The sea
 *  reads its tops, so the clear water over it fades by the depth to the
 *  coral, not to the bed; it crosses no water and takes no foam. */
export function ShallowCoral() {
    const world = useWorld();
    //  Read so a new level's ground lays the coral again.
    useIslandSurface();
    const ground = readIslandGround(world);
    let lumps = laid.get(ground);
    if (!lumps) {
        lumps = layCoral(ground);
        laid.set(ground, lumps);
    }
    const mesh = useRef<InstancedMesh>(null);
    const quality = useActiveQualityLevel();
    //  At a phone's levels a head is a ball of 20 facets rather than 80,
    //  which keeps the opening view at Low under the phone budget's 200,000
    //  triangles. A head stands under water, where it hides no character,
    //  so a coarser one changes only its outline.
    // ponytail: one head for every copy at a level, not a near and a far
    // form; split the batch by distance if the work camera at Low shows
    // facets.
    const detail = lowQualities.has(quality) ? 0 : 1;
    const geometry = useMemo(() => buildHead(detail), [detail]);
    const material = useMemo(
        () => new MeshStandardMaterial({ flatShading: true, roughness: 0.9 }),
        [],
    );
    useLayoutEffect(() => {
        const batch = mesh.current;
        if (!batch) return;
        lumps.forEach((lump, index) => {
            rotation.setFromAxisAngle(yAxis, lump.turn);
            matrix.compose(lump.position, rotation, lump.scale);
            batch.setMatrixAt(index, matrix);
            batch.setColorAt(index, lump.colour);
        });
        batch.instanceMatrix.needsUpdate = true;
        if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
        batch.computeBoundingSphere();
        //  A change of level builds the batch again, with no copies laid.
    }, [lumps, geometry]);
    useLayoutEffect(() => () => geometry.dispose(), [geometry]);
    useLayoutEffect(() => () => material.dispose(), [material]);
    return (
        <WaterContactFoam>
            <instancedMesh
                ref={mesh}
                args={[geometry, material, lumps.length]}
                receiveShadow
            />
        </WaterContactFoam>
    );
}
