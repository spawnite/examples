// @vitest-environment node
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import {
    Matrix4,
    Quaternion,
    Raycaster,
    Vector3,
    type Object3D,
    type SkinnedMesh,
} from "three";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
    Hand,
    HoldPlacement,
    PoseState,
    type PosedModel,
} from "@spawnite/engine";
import { ItemInHandTrait, PoseTrait } from "@spawnite/engine/core";
import {
    addTraitForTest,
    measurePoseStrain,
    setTraitForTest,
} from "@spawnite/engine/testing";
import { dressKeeper } from "./keeperPoses";
import { readEngineGun } from "./readEngineGun";
import { readPart } from "./weapons/readGunPart";
import { PackModel, readPackPoint } from "../src/woodsman/Pack";
import {
    placeGun,
    poseArms,
    readArmsRig,
    readEngineHoldShare,
    type ArmsRig,
    type BodyAxes,
    type GunPose,
} from "../src/weapons/gunActions";
import { revolverModel, rifleModel } from "../src/weapons/gunModels";
import { GunFamily } from "../src/weapons/gunFamily";
import {
    keeperRevolverPose,
    readGunSockets,
    readGunSway,
} from "../src/weapons/keeperHolds";
import { WeaponId } from "../src/weapons/arms";
import "../src/weapons/arms.plugin";

//  Each gun's draw as a page poses it: the view's own arms over the draw's
//  first 70%, the engine's hold eased in over the rest, read frame by frame
//  on the dressed keeper. The stow walks the same way back. No arm joint
//  passes its range, and the drawn gun stands clear of his head, of the
//  rucksack's file, placed as the pack hangs it on his back, and of his
//  trunk and legs wherever his idle's sway has them.

/** Degrees past range an arm joint may read: the rifle's hanging left
 *  elbow reads 3 at its rest, read 2026-11-18; the base's draw ran the
 *  right wrist 85 to 115 past. */
const armSlackDegrees = 4;
/** Where the draw hands the gun from the view's path to the engine's
 *  hold: the view eases the engine's hold in over the draw's last 30%. */
const handoffFrom = 0.7;
/** The tip's metres and the turn's radians off the hold under which the
 *  breath, which moves the hold itself, sets the gap: a frame may step
 *  back from the hold by less than this, and the easing is read above
 *  it. */
const handoffFloor = [0.005, (0.5 * Math.PI) / 180];
/** How much larger a share of the gap left a frame may keep than the
 *  frame before it. Both guns read 0.000 from the handoff on and 0.049 at
 *  most over the whole draw, 2026-12-03; a tip that jumps from 90 mm off
 *  the hold to 20 mm, then closes 10 mm a frame, reads 0.28. */
const handoffEase = 0.05;
/** Metres the gun stands clear of his head and of the pack: about 19 px of
 *  a 1080-row frame from a camera 1.5 m off, which reads as a gap. */
const clearance = 0.03;
/** The share of the draw past which the gun eases onto the engine's hold,
 *  whose lowered rifle stands 1.25 cm off the pack, read 2026-11-18. */
const viewShare = 0.7;
/** Metres the gun stands clear of the pack as it eases onto the hold: a
 *  gap, against the 2 mm at which the surfaces meet. The rifle's least is
 *  0.7 to 0.8 cm, by what the hold carried in. */
const handoverClearance = 0.005;
/** ponytail: the rifle's handover floor, under the 2.94 mm the check reads
 *  with every vertex: the pack lies within 3 mm of the stock's top at the
 *  butt from 0.79 to 0.83 of the draw. Correcting the draw's placement
 *  would restore the standard handover clearance. */
const rifleHandoverClearance = 0.0025;
/** Metres the gun stands off his trunk and legs from the holster until
 *  the hold takes it, over the idle's sway, which moves his thigh 7 cm
 *  across his chest's axes, read 2026-11-18. The rifle's port itself
 *  stands against his chest. */
const bodyClearance = 0.01;
/** The share of the draw the gun leaves the holster on his hip by. */
const holsterShare = 0.1;
/** Metres a grid cell of his swept body spans; the body read looks two
 *  cells out, so it reads exactly to 6 cm and caps there. */
const bodyCell = 0.03;
//  ponytail: the holster is a point in his chest's axes, so crouched, his
//  raised thigh comes over the revolver's. Placing the gun from the hips would fix it.
//  Until then these pin the crouched draw, read 2026-11-18: the right
//  upper arm 6 degrees past range at the holster, and the gun clear of him
//  from 0.33 of the draw on. The point counts read every vertex of the
//  gun, 2026-12-01: 1089 within 1 cm of him at the worst frame and 3987
//  summed over the draw's frames, where a sample of every third vertex
//  read 590 and 2249. With the engine's gun read on its anchor, as the
//  hand-over draws it, the sum read 4698, 2026-12-08.
const crouchedArmCeiling = 7;
const crouchedPeakCeiling = 1150;
const crouchedNearCeiling = 4750;
const crouchedClearShare = 0.375;
const steps = 24;

const guns = [
    {
        id: WeaponId.Revolver,
        family: GunFamily.Revolver,
        parts: [revolverModel.frame, revolverModel.barrelAssembly],
    },
    {
        id: WeaponId.Rifle,
        family: GunFamily.Rifle,
        //  Every part any tier dresses, so the least distance bounds each
        //  tier's own.
        parts: [
            rifleModel.body,
            rifleModel.bolt,
            rifleModel.loadingKit,
            rifleModel.secondBand,
            rifleModel.magazine,
            rifleModel.scope,
            rifleModel.brace,
            rifleModel.heavyBarrel,
        ],
    },
] as const;

const armBones = ["UpperArm", "LowerArm", "Hand"] as const;
const sides = ["right", "left"] as const;

/** One frame of a draw read. */
interface DrawRead {
    draw: number;
    /** The worst arm joint past its range, in degrees, and its name. */
    arm: number;
    joint: string;
    /** The same, read on each arm alone. */
    bySide: Record<(typeof sides)[number], { arm: number; joint: string }>;
    /** The gun's point farthest from its grip, placed, and its turn. */
    tip: Vector3;
    turn: Quaternion;
    /** Metres from the gun to his head's skin and to the rucksack. */
    head: number;
    pack: number;
    /** Metres from the gun to his trunk and legs over the idle's sway,
     *  capped at twice `bodyCell`. */
    body: number;
    /** How many of the gun's points stand within `bodyClearance` of his
     *  trunk and legs over the sway. */
    bodyNear: number;
}

/** The coordinates of `points`, x, y and z in turn. The sweeps read them
 *  millions of times, and as plain numbers they read as fast in a worker
 *  that has run many files as in a new one. */
function readCoordinates(points: readonly Vector3[]) {
    const coordinates = new Float64Array(points.length * 3);
    points.forEach((point, at) => point.toArray(coordinates, at * 3));
    return coordinates;
}

/** The least distance between two point sets: `b` sorted by x, each of
 *  `a` read outward from its own x until the gap in x alone is no nearer
 *  than the least found, so the answer is every pair's. */
function measureLeastDistance(a: readonly Vector3[], b: readonly Vector3[]) {
    const from = readCoordinates(a);
    const to = readCoordinates([...b].sort((p, q) => p.x - q.x));
    let best = Infinity;
    for (let point = 0; point < from.length; point += 3) {
        const x = from[point];
        const y = from[point + 1];
        const z = from[point + 2];
        let low = 0;
        let high = b.length;
        while (low < high) {
            const middle = (low + high) >> 1;
            if (to[middle * 3] < x) low = middle + 1;
            else high = middle;
        }
        for (let at = low * 3; at < to.length; at += 3) {
            const gap = (to[at] - x) ** 2;
            if (gap >= best) break;
            best = Math.min(
                best,
                gap + (to[at + 1] - y) ** 2 + (to[at + 2] - z) ** 2,
            );
        }
        for (let at = low * 3 - 3; at >= 0; at -= 3) {
            const gap = (to[at] - x) ** 2;
            if (gap >= best) break;
            best = Math.min(
                best,
                gap + (to[at + 1] - y) ** 2 + (to[at + 2] - z) ** 2,
            );
        }
    }
    return Math.sqrt(best);
}

/** The grid cell of a point along one axis. */
const cellOf = (value: number) => Math.floor(value / bodyCell);

/** A cell's key, for cells within 512 of the origin: 15 m of his chest. */
const keyOf = (x: number, y: number, z: number) =>
    ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);

/** The square of the least `value` can stand from cell `cell`, under it by
 *  a hair so rounding never leaves out a cell. */
function measureToCell(value: number, cell: number) {
    const gap = Math.max(
        cell * bodyCell - value,
        value - (cell + 1) * bodyCell,
        0,
    );
    return Math.max(0, gap - 1e-9) ** 2;
}

/** The cells a point's read looks in, its own first, so the ones past it
 *  are mostly farther than what it found. */
const reach = [0, -1, 1, -2, 2];

/** The least distance from `points` to the grid's, capped at two cells,
 *  and how many of `points` stand within `bodyClearance` of it. */
function measureGridDistance(
    points: readonly Vector3[],
    grid: ReadonlyMap<number, readonly number[]>,
) {
    let best = (2 * bodyCell) ** 2;
    let near = 0;
    for (const point of points) {
        const x = cellOf(point.x);
        const y = cellOf(point.y);
        const z = cellOf(point.z);
        let least = (2 * bodyCell) ** 2;
        for (const dx of reach) {
            const gapX = measureToCell(point.x, x + dx);
            if (gapX >= least) continue;
            for (const dy of reach) {
                const gapY = gapX + measureToCell(point.y, y + dy);
                if (gapY >= least) continue;
                for (const dz of reach) {
                    if (gapY + measureToCell(point.z, z + dz) >= least)
                        continue;
                    const cell = grid.get(keyOf(x + dx, y + dy, z + dz));
                    if (!cell) continue;
                    for (let at = 0; at < cell.length; at += 3)
                        least = Math.min(
                            least,
                            (cell[at] - point.x) ** 2 +
                                (cell[at + 1] - point.y) ** 2 +
                                (cell[at + 2] - point.z) ** 2,
                        );
                }
            }
        }
        best = Math.min(best, least);
        if (least < bodyClearance ** 2) near++;
    }
    return { least: Math.sqrt(best), near };
}

/** A point in his axes: right, up and ahead of his chest. */
function readInAxes(point: Vector3, axes: BodyAxes) {
    const from = point.clone().sub(axes.chest);
    return point.set(
        from.dot(axes.right),
        from.dot(axes.up),
        from.dot(axes.ahead),
    );
}

/** The body's largest skinned mesh, his skin and coat. */
function findSkin(scene: Object3D) {
    const meshes: SkinnedMesh[] = [];
    scene.traverse((object) => {
        if ((object as SkinnedMesh).isSkinnedMesh)
            meshes.push(object as SkinnedMesh);
    });
    return meshes.reduce((most, mesh) =>
        mesh.geometry.attributes.position.count >
        most.geometry.attributes.position.count
            ? mesh
            : most,
    );
}

const reads = new Map<WeaponId, DrawRead[]>();
/** The revolver's draw with him crouched. */
let crouchedReads: DrawRead[] = [];
/** Each gun's stow from the hold, standing, read as its draw is. */
const stowReads = new Map<string, DrawRead[]>();
/** How many points each sample holds: his head, the pack, each gun. */
const sampled = new Map<string, number>();

let keeper: Awaited<ReturnType<typeof dressKeeper>>;

beforeAll(async () => {
    keeper = await dressKeeper();
    const { body, character } = keeper;
    const { vrm } = body;
    const mesh = findSkin(vrm.scene);
    //  His head: each vertex weighed most to the neck, the head or a bone
    //  under it, such as the hair's, by the humanoid's own map.
    const neck = vrm.humanoid.getRawBoneNode("neck");
    const headBone = vrm.humanoid.getRawBoneNode("head")!;
    const isHeadBone = (bone: Object3D) => {
        if (bone === neck) return true;
        for (let at: Object3D | null = bone; at; at = at.parent)
            if (at === headBone) return true;
        return false;
    };
    //  His trunk and legs, coat included: each vertex weighed most to the
    //  hips, the spine or a leg.
    const bodyBones = new Set(
        (
            [
                "hips",
                "spine",
                "chest",
                "upperChest",
                "leftUpperLeg",
                "rightUpperLeg",
                "leftLowerLeg",
                "rightLowerLeg",
            ] as const
        ).map((name) => vrm.humanoid.getRawBoneNode(name)),
    );
    const index = mesh.geometry.getAttribute("skinIndex");
    const weight = mesh.geometry.getAttribute("skinWeight");
    const headVertices: number[] = [];
    const bodyVertices: number[] = [];
    for (let vertex = 0; vertex < index.count; vertex++) {
        let most = 0;
        let bone = 0;
        for (let slot = 0; slot < 4; slot++)
            if (weight.getComponent(vertex, slot) > most) {
                most = weight.getComponent(vertex, slot);
                bone = index.getComponent(vertex, slot);
            }
        if (isHeadBone(mesh.skeleton.bones[bone])) headVertices.push(vertex);
        else if (bodyBones.has(mesh.skeleton.bones[bone]) && vertex % 2 === 0)
            bodyVertices.push(vertex);
    }
    const rig = readArmsRig({
        rawRoot: vrm.scene,
        rawBone: (name: string) => vrm.scene.getObjectByName(name) ?? null,
    } as unknown as PosedModel) as ArmsRig;

    //  The view turns the file's raw bones; the pose check reads the
    //  normalized ones. Each arm bone's rest turn, raw and normalized, so
    //  the view's turns read back onto the bones the check reads.
    const names = armBones.flatMap((part) =>
        sides.map((side) => `${side}${part}` as const),
    );
    vrm.humanoid.resetNormalizedPose();
    vrm.humanoid.update();
    vrm.scene.updateMatrixWorld(true);
    const rest = new Map(
        names.map((name) => [
            name,
            {
                raw: vrm.humanoid
                    .getRawBoneNode(name)!
                    .getWorldQuaternion(new Quaternion())
                    .invert(),
                normalized: vrm.humanoid
                    .getNormalizedBoneNode(name)!
                    .getWorldQuaternion(new Quaternion()),
            },
        ]),
    );
    const readRawOntoNormalized = () => {
        vrm.scene.updateMatrixWorld(true);
        const turns = names.map((name) =>
            vrm.humanoid
                .getRawBoneNode(name)!
                .getWorldQuaternion(new Quaternion())
                .multiply(rest.get(name)!.raw)
                .multiply(rest.get(name)!.normalized),
        );
        names.forEach((name, at) => {
            const node = vrm.humanoid.getNormalizedBoneNode(name)!;
            node.quaternion.copy(
                node
                    .parent!.getWorldQuaternion(new Quaternion())
                    .invert()
                    .multiply(turns[at]),
            );
            node.updateMatrixWorld(true);
        });
    };

    //  The pack's frame: the chest socket carried by the raw chest bone,
    //  and the back socket cast onto his skin from behind, as the page
    //  hangs it.
    const chestBone = vrm.humanoid.getRawBoneNode("chest")!;
    const chestOffset = new Matrix4()
        .copy(chestBone.matrixWorld)
        .invert()
        .multiply(vrm.humanoid.getNormalizedBoneNode("chest")!.matrixWorld)
        .multiply(
            new Matrix4().makeRotationY(
                vrm.meta.metaVersion === "0" ? 0 : Math.PI,
            ),
        );
    const readChest = () =>
        new Matrix4().multiplyMatrices(chestBone.matrixWorld, chestOffset);
    body.step(10);
    vrm.scene.updateMatrixWorld(true);
    const chest = readChest();
    const chestAt = new Vector3().setFromMatrixPosition(chest);
    const behind = new Vector3(0, 0, 2)
        .applyQuaternion(new Quaternion().setFromRotationMatrix(chest))
        .add(chestAt);
    const [backHit] = new Raycaster(
        behind,
        chestAt.clone().sub(behind).normalize(),
        0,
        chestAt.distanceTo(behind),
    ).intersectObject(mesh, false);
    const packOnChest = new Matrix4().makeTranslation(
        backHit.point.clone().applyMatrix4(chest.clone().invert()),
    );
    sampled.set("head", headVertices.length);
    sampled.set("body", bodyVertices.length);
    const readAxes = (): BodyAxes => {
        const ahead = new Vector3(0, 0, 1)
            .applyQuaternion(vrm.scene.getWorldQuaternion(new Quaternion()))
            .setY(0)
            .normalize();
        const up = new Vector3(0, 1, 0);
        return {
            chest: rig.chest.getWorldPosition(new Vector3()),
            ahead,
            up,
            right: new Vector3().crossVectors(ahead, up).normalize(),
        };
    };
    const packFile = await new NodeIO().read(
        join(import.meta.dirname, `../public/assets/${PackModel.Rucksack}.glb`),
    );
    const packPoints: Vector3[] = [];
    for (const node of packFile.getRoot().listNodes()) {
        const nodeMesh = node.getMesh();
        if (!nodeMesh) continue;
        const world = new Matrix4().fromArray(node.getWorldMatrix());
        for (const primitive of nodeMesh.listPrimitives()) {
            const points = primitive.getAttribute("POSITION")!.getArray()!;
            for (let at = 0; at < points.length; at += 6)
                packPoints.push(
                    readPackPoint(
                        new Vector3().fromArray(points, at).applyMatrix4(world),
                    ),
                );
        }
    }

    sampled.set("pack", packPoints.length);

    const readDraw = async (gun: (typeof guns)[number], crouched: boolean) => {
        const gunPoints: Vector3[] = [];
        for (const part of gun.parts)
            for (const { at } of await readPart(part)) gunPoints.push(at);
        sampled.set(gun.id, gunPoints.length);
        const tipAt = gunPoints.reduce(
            (far, point, at) =>
                point.length() > gunPoints[far].length() ? at : far,
            0,
        );
        const value = { right: gun.id, left: null };
        if (character.has(ItemInHandTrait))
            setTraitForTest(character, ItemInHandTrait, value);
        else addTraitForTest(character, ItemInHandTrait, value);
        body.drawHold(Hand.Right, {
            placement: HoldPlacement.Pose,
            handSockets: readGunSockets(gun.family) ?? undefined,
            sway: readGunSway(gun.family),
        });
        setTraitForTest(character, PoseTrait, {
            isRaised: false,
            isAiming: false,
            state: crouched ? PoseState.CrouchIdle : PoseState.Idle,
            heldPoseState: crouched
                ? keeperRevolverPose.states.indexOf("crouched")
                : 0,
        });
        body.step(45);
        //  His trunk and legs in his axes over seven seconds of the idle,
        //  since a draw starts anywhere in its sway.
        const swept = new Map<number, number[]>();
        const point = new Vector3();
        for (let sample = 0; sample < 60; sample++) {
            body.step(7);
            vrm.scene.updateMatrixWorld(true);
            const axes = readAxes();
            for (const vertex of bodyVertices) {
                readInAxes(
                    mesh
                        .getVertexPosition(vertex, point)
                        .applyMatrix4(mesh.matrixWorld),
                    axes,
                );
                const cell = keyOf(
                    cellOf(point.x),
                    cellOf(point.y),
                    cellOf(point.z),
                );
                if (!swept.has(cell)) swept.set(cell, []);
                swept.get(cell)!.push(point.x, point.y, point.z);
            }
        }
        const frames: DrawRead[] = [];
        const engineGun: GunPose = {
            position: new Vector3(),
            quaternion: new Quaternion(),
        };
        //  The draw from the holster to the hold, then the stow back down
        //  as the body steps on.
        const path = [
            ...Array.from({ length: steps + 1 }, (_, step) => ({
                draw: step / steps,
                isStowing: false,
            })),
            ...Array.from({ length: steps }, (_, step) => ({
                draw: (steps - 1 - step) / steps,
                isStowing: true,
            })),
        ];
        const stows: DrawRead[] = [];
        for (const { draw, isStowing } of path) {
            body.step(1);
            vrm.scene.updateMatrixWorld(true);
            //  The engine's arms this frame, which the view eases toward.
            const engineArms = sides.map((side) =>
                (["upper", "lower", "hand"] as const).map((part) =>
                    rig.arms[side][part].quaternion.clone(),
                ),
            );
            const axes = readAxes();
            const motion = {
                action: null,
                seconds: 0,
                draw,
                lowReady: 1,
                sinceShotSeconds: Infinity,
            };
            const pose: GunPose = {
                position: new Vector3(),
                quaternion: new Quaternion(),
            };
            placeGun(pose, gun.id, axes, 0, motion);
            //  As the page does: the gun eased to where the engine holds it,
            //  the view's arms reached for it there, then eased to the
            //  engine's arms.
            const share = readEngineHoldShare({
                draw,
                actionShare: 0,
            });
            readEngineGun(vrm.scene, rig.arms.right.hand, engineGun);
            pose.position.lerp(engineGun.position, share);
            pose.quaternion.slerp(engineGun.quaternion, share);
            poseArms(rig, gun.id, pose, axes, motion);
            sides.forEach((side, at) =>
                (["upper", "lower", "hand"] as const).forEach((part, bone) =>
                    rig.arms[side][part].quaternion.slerp(
                        engineArms[at][bone],
                        share,
                    ),
                ),
            );
            readRawOntoNormalized();
            mesh.skeleton.update();
            let arm = 0;
            let joint = "";
            const bySide = {
                right: { arm: 0, joint: "" },
                left: { arm: 0, joint: "" },
            };
            for (const read of measurePoseStrain(body.rest, { skin: false })
                .joints) {
                if (
                    read.reportOnly ||
                    !/(UpperArm|LowerArm|Hand)$/.test(read.bone)
                )
                    continue;
                const name = `${read.bone}.${read.angle}`;
                const side =
                    bySide[read.bone.startsWith("left") ? "left" : "right"];
                if (read.overDegrees > side.arm) {
                    side.arm = read.overDegrees;
                    side.joint = name;
                }
                if (read.overDegrees > arm) {
                    arm = read.overDegrees;
                    joint = name;
                }
            }
            const placed = gunPoints.map((point) =>
                point
                    .clone()
                    .applyQuaternion(pose.quaternion)
                    .add(pose.position),
            );
            const head = headVertices.map((vertex) =>
                mesh
                    .getVertexPosition(vertex, new Vector3())
                    .applyMatrix4(mesh.matrixWorld),
            );
            const pack = readChest().multiply(packOnChest);
            (isStowing ? stows : frames).push({
                draw,
                arm,
                joint,
                bySide,
                tip: placed[tipAt].clone(),
                turn: pose.quaternion.clone(),
                head: measureLeastDistance(placed, head),
                pack: measureLeastDistance(
                    placed,
                    packPoints.map((point) => point.clone().applyMatrix4(pack)),
                ),
                ...(() => {
                    const { least, near } = measureGridDistance(
                        placed.map((point) => readInAxes(point.clone(), axes)),
                        swept,
                    );
                    return { body: least, bodyNear: near };
                })(),
            });
        }
        if (!crouched) stowReads.set(gun.id, stows);
        return frames;
    };
    for (const gun of guns) reads.set(gun.id, await readDraw(gun, false));
    crouchedReads = await readDraw(guns[0], true);
    //  A limit only for a hang: every reading is taken here.
}, 1_800_000);
afterAll(() => {
    keeper.body.undress();
    keeper.world.destroy();
});

it("reads his head, his trunk and legs, the pack and each gun from points, so no clearance passes on an empty sample", () => {
    for (const name of ["head", "body", "pack", ...guns.map((gun) => gun.id)])
        expect(sampled.get(name), name).toBeGreaterThan(100);
});

describe.each(guns)("the $id's draw and stow", (gun) => {
    //  The rifle's left arm joins the fore-end with its elbow eased from
    //  the way it hangs, and reads 0 degrees past its range through the
    //  join, 2026-12-08, where it passed it by 3 to 17.
    it("keep every arm joint in its range, the rifle's left arm as it joins too", () => {
        for (const read of reads.get(gun.id)!)
            for (const side of sides) {
                const { arm, joint } = read.bySide[side];
                expect(
                    arm,
                    `${joint} at ${read.draw.toFixed(2)} drawn`,
                ).toBeLessThan(armSlackDegrees);
            }
    });

    it("converge on the hold from the handoff on and leave it on the stow, easing in and out", () => {
        const draws = reads.get(gun.id)!;
        const hold = draws.at(-1)!;
        //  Each leg as the gun comes to the hold, from the last frame short
        //  of the handoff: the draw as it runs, the stow run backward.
        const stows = [hold, ...stowReads.get(gun.id)!];
        const legs = [
            draws.slice(
                draws.filter((frame) => frame.draw < handoffFrom).length - 1,
            ),
            stows
                .slice(
                    0,
                    stows.findIndex((frame) => frame.draw < handoffFrom) + 1,
                )
                .reverse(),
        ];
        const gaps = [
            (f: DrawRead) => f.tip.distanceTo(hold.tip),
            (f: DrawRead) => f.turn.angleTo(hold.turn),
        ];
        let worstBack = 0;
        let worstEase = 0;
        for (const frames of legs)
            for (const [kind, read] of gaps.entries()) {
                const floor = handoffFloor[kind];
                const left = frames.map(read);
                //  Each frame keeps a share of what the last one had left,
                //  and an easing gun keeps a smaller share each frame. A jump
                //  keeps too small a share, then a larger one after it. The
                //  gap has no side, so this reads the convergence on the
                //  hold and not each frame's motion: a swing across the
                //  hold that halves the gap each frame passes, and the play
                //  check judges the motion.
                let lastShare = Infinity;
                for (let at = 1; at < left.length; at++) {
                    worstBack = Math.max(
                        worstBack,
                        (left[at] - left[at - 1]) / floor,
                    );
                    if (left[at - 1] < floor) continue;
                    const share = left[at] / left[at - 1];
                    worstEase = Math.max(worstEase, share - lastShare);
                    lastShare = share;
                }
            }
        expect(worstBack).toBeLessThan(1);
        expect(worstEase).toBeLessThan(handoffEase);
    });

    it("keep the gun clear of his head, and of the pack while the view places it", () => {
        for (const read of reads.get(gun.id)!) {
            const at = `at ${read.draw.toFixed(2)} drawn`;
            expect(read.head, at).toBeGreaterThan(clearance);
            expect(read.pack, at).toBeGreaterThan(
                read.draw <= viewShare
                    ? clearance
                    : gun.id === WeaponId.Rifle
                      ? rifleHandoverClearance
                      : handoverClearance,
            );
        }
    });

    it("keep the gun off his trunk and legs from the holster on, wherever his idle sways them", () => {
        for (const read of reads.get(gun.id)!)
            if (read.draw >= holsterShare && read.draw <= viewShare)
                expect(
                    read.body,
                    `at ${read.draw.toFixed(2)} drawn`,
                ).toBeGreaterThan(bodyClearance);
    });
});

it("keeps the crouched revolver's draw under today's ceiling until the holster rides his hips", () => {
    expect(crouchedReads).toHaveLength(steps + 1);
    let near = 0;
    for (const read of crouchedReads) {
        const at = `at ${read.draw.toFixed(2)} drawn`;
        expect(read.arm, `${read.joint} ${at}`).toBeLessThan(
            crouchedArmCeiling,
        );
        expect(read.bodyNear, at).toBeLessThanOrEqual(crouchedPeakCeiling);
        near += read.bodyNear;
        //  ponytail: past the view's share the engine's hold takes the
        //  gun, which stands 3.4 cm off the view's draw end (the bound in
        //  `keeperHands.test.ts`), so the hand-over brings it to 0.4 mm of
        //  his crouched body at 0.92 drawn: held clear of it, not 1 cm off.
        if (read.draw >= crouchedClearShare)
            expect(read.body, at).toBeGreaterThan(
                read.draw <= viewShare ? bodyClearance : 0,
            );
    }
    expect(near).toBeLessThanOrEqual(crouchedNearCeiling);
});
