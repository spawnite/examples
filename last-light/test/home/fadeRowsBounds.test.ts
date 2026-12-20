// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PieceTrait } from "@spawnite/engine/building";
import { requireAuthority, spawn } from "@spawnite/engine/core";
import { it } from "@spawnite/engine/testing";
import { Box3, Euler, Matrix4, Quaternion, Vector3 } from "three";
import { expect } from "vitest";
import { game } from "../../src/game";
import {
    readRowReach,
    rowReachToleranceMetres,
} from "../../src/home/HomeFadeViews";
import { readHomePieceDraws, swingLeafSpecs } from "../../src/home/pieceDraws";
import { Facing, HomePiece } from "../../src/home/pieces";
import { TableTier } from "../../src/home/table";
import { RoofOwnerTrait, TableTierTrait } from "../../src/home/traits";
import "../../src/models";

interface GltfNode {
    mesh?: number;
    children?: number[];
    matrix?: number[];
    translation?: [number, number, number];
    rotation?: [number, number, number, number];
    scale?: [number, number, number];
}

interface GltfJson {
    scenes?: Array<{ nodes?: number[] }>;
    scene?: number;
    nodes?: GltfNode[];
    meshes?: Array<{
        primitives: Array<{ attributes: { POSITION?: number } }>;
    }>;
    accessors?: Array<{ min?: number[]; max?: number[] }>;
}

/** Reads one shipped `.glb` model's exact posed bounding box seated at y = 0. */
function readSeatedGlbBox(assetsDir: string, model: string): Box3 {
    const glbPath = resolve(assetsDir, `${model}.glb`);
    const buf = readFileSync(glbPath);
    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(
        buf.subarray(20, 20 + jsonLen).toString("utf8"),
    ) as GltfJson;

    const modelBox = new Box3();
    const corner = new Vector3();
    const nodes = gltf.nodes ?? [];
    const meshes = gltf.meshes ?? [];
    const accessors = gltf.accessors ?? [];

    const visit = (nodeIndex: number, parentMat: Matrix4) => {
        const node = nodes[nodeIndex];
        if (!node) return;
        const local = new Matrix4();
        if (node.matrix) {
            local.fromArray(node.matrix);
        } else {
            const pos = node.translation
                ? new Vector3(...node.translation)
                : new Vector3();
            const quat = node.rotation
                ? new Quaternion(...node.rotation)
                : new Quaternion();
            const scl = node.scale
                ? new Vector3(...node.scale)
                : new Vector3(1, 1, 1);
            local.compose(pos, quat, scl);
        }
        const worldMat = new Matrix4().multiplyMatrices(parentMat, local);
        if (node.mesh !== undefined) {
            const mesh = meshes[node.mesh];
            for (const prim of mesh?.primitives ?? []) {
                const posIdx = prim.attributes.POSITION;
                const acc =
                    posIdx !== undefined ? accessors[posIdx] : undefined;
                if (!acc?.min || !acc.max) continue;
                for (const cx of [acc.min[0], acc.max[0]]) {
                    for (const cy of [acc.min[1], acc.max[1]]) {
                        for (const cz of [acc.min[2], acc.max[2]]) {
                            corner.set(cx, cy, cz).applyMatrix4(worldMat);
                            modelBox.expandByPoint(corner);
                        }
                    }
                }
            }
        }
        for (const child of node.children ?? []) visit(child, worldMat);
    };

    const sceneIdx = gltf.scene ?? 0;
    const rootNodes = gltf.scenes?.[sceneIdx]?.nodes ?? [];
    const identity = new Matrix4();
    for (const root of rootNodes) visit(root, identity);
    return modelBox;
}

/** Reads the exact posed world-space bounding box of a shipped `.glb` model by
 *  walking its GLTF node hierarchy and accessor POSITION bounds, then seating
 *  its base at y = 0 and applying `draw`'s transform, matching `<ModelView>`.
 *  For swinging leaf kinds (`Door`, `Gate`), unions both closed and open leaf
 *  poses matching `readRowReach`'s conservative bound. */
function readPosedGlbReach(
    piece: HomePiece,
    draws: ReturnType<typeof readHomePieceDraws>,
    yawRadians: number,
): number {
    const assetsDir = resolve(import.meta.dirname, "../../public/assets");
    const totalBox = new Box3();
    const corner = new Vector3();
    const drawEuler = new Euler();
    const turnAxis = new Vector3(0, 1, 0);

    for (const draw of draws) {
        const modelBox = readSeatedGlbBox(assetsDir, draw.model);

        //  Seat the model at y = 0 (matching `<ModelView>`), then apply draw
        //  scale, rotation, position, and piece yaw.
        const xs = [modelBox.min.x, modelBox.max.x];
        const ys = [0, modelBox.max.y - modelBox.min.y];
        const zs = [modelBox.min.z, modelBox.max.z];
        if (draw.rotation) {
            drawEuler.set(
                draw.rotation[0],
                draw.rotation[1],
                draw.rotation[2],
                "XYZ",
            );
        }
        for (const cx of xs) {
            for (const cy of ys) {
                for (const cz of zs) {
                    corner.set(cx, cy, cz);
                    if (draw.scale) {
                        corner.x *= draw.scale[0];
                        corner.y *= draw.scale[1];
                        corner.z *= draw.scale[2];
                    }
                    if (draw.rotation) corner.applyEuler(drawEuler);
                    if (draw.position) {
                        corner.x += draw.position[0];
                        corner.y += draw.position[1];
                        corner.z += draw.position[2];
                    }
                    if (yawRadians !== 0) {
                        corner.applyAxisAngle(turnAxis, yawRadians);
                    }
                    totalBox.expandByPoint(corner);
                }
            }
        }
    }
    const leaf = swingLeafSpecs[piece];
    if (leaf) {
        const leafBox = readSeatedGlbBox(assetsDir, leaf.model);
        const xs = [leafBox.min.x, leafBox.max.x];
        const ys = [leaf.y, leaf.y + (leafBox.max.y - leafBox.min.y)];
        const zs = [leafBox.min.z, leafBox.max.z];
        for (const swing of [0, Math.PI / 2]) {
            for (const cx of xs) {
                for (const cy of ys) {
                    for (const cz of zs) {
                        corner.set(cx, cy, cz - leaf.hingeZ);
                        if (swing !== 0) corner.applyAxisAngle(turnAxis, swing);
                        corner.z += leaf.hingeZ;
                        if (yawRadians !== 0) {
                            corner.applyAxisAngle(turnAxis, yawRadians);
                        }
                        totalBox.expandByPoint(corner);
                    }
                }
            }
        }
    }
    return Math.max(
        Math.hypot(totalBox.min.x, totalBox.min.z),
        Math.hypot(totalBox.max.x, totalBox.min.z),
        Math.hypot(totalBox.min.x, totalBox.max.z),
        Math.hypot(totalBox.max.x, totalBox.max.z),
    );
}

it("keeps manifest-box row reach within rowReachToleranceMetres of posed GLB mesh reach for every row-drawn home piece kind", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins: game.plugins });
    const writer = requireAuthority(made.world);
    const at = { x: 10, y: 0, z: 0 };

    const rowKinds = Object.values(HomePiece);
    expect(rowKinds.length).toBe(18);

    let maxDelta = 0;
    for (const piece of rowKinds) {
        const tiers =
            piece === HomePiece.CraftingTable
                ? [TableTier.One, TableTier.Two, TableTier.Three]
                : [TableTier.One];
        for (const tier of tiers) {
            const entity = spawn(writer, {
                position: [at.x, at.y, at.z],
                traits: [
                    PieceTrait({
                        piece,
                        x: 5,
                        y: 0,
                        z: 0,
                        quarterTurns: 0,
                        variant: Facing.Wood,
                        placedBy: "ada",
                        isStored: false,
                        storedBy: "",
                    }),
                    ...(piece === HomePiece.GableRoof
                        ? [RoofOwnerTrait({ owner: "ada" })]
                        : []),
                    ...(piece === HomePiece.CraftingTable
                        ? [TableTierTrait({ tier })]
                        : []),
                ],
            });
            const draws = readHomePieceDraws(piece, {
                record: {
                    x: 5,
                    y: 0,
                    z: 0,
                    quarterTurns: 0,
                    variant: Facing.Wood,
                    placedBy: "ada",
                },
                roofOwner: "ada",
                tableTier: tier,
            });
            const manifestReach = readRowReach(entity, at);
            const posedReach = readPosedGlbReach(piece, draws, 0);
            const delta = Math.abs(manifestReach - posedReach);
            if (delta > maxDelta) maxDelta = delta;
            expect(
                delta,
                `${piece} tier=${tier}: manifest=${manifestReach.toFixed(5)} posed=${posedReach.toFixed(5)}`,
            ).toBeLessThanOrEqual(rowReachToleranceMetres);
        }
    }
    expect(maxDelta).toBeLessThanOrEqual(rowReachToleranceMetres);
});
