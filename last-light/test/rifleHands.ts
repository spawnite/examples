import { Matrix4, Quaternion, Vector3, type Object3D } from "three";
import { expect } from "vitest";
import {
    ClipSlot,
    Hand,
    HoldPlacement,
    PoseState,
    readCurrentClip,
    type PosedModel,
} from "@spawnite/engine";
import {
    CharacterTrait,
    ItemInHandTrait,
    playClip,
    PoseTrait,
    requireAuthority,
    stopClip,
    VelocityTrait,
} from "@spawnite/engine/core";
import { addTraitForTest, setTraitForTest } from "@spawnite/engine/testing";
import type { dressKeeper } from "./keeperPoses";
import { requireKeeperBodyMesh } from "./keeperPoses";
import { readEngineGun } from "./readEngineGun";
import { readPart } from "./weapons/readGunPart";
import { SoupDepth } from "./woodsman/meshDepth";
import { rifleModel, type GunModelPart } from "../src/weapons/gunModels";
import { GunFamily } from "../src/weapons/gunFamily";
import {
    keeperRiflePose,
    readGunSockets,
    readGunSway,
} from "../src/weapons/keeperHolds";
import { weaponData, type WeaponId } from "../src/weapons/arms";
import { readCyclePlay, readReloadPlay } from "../src/weapons/gunClips";
import {
    easeActionShare,
    easeLowReady,
    easeShoulder,
    isGunShouldered,
    placeGun,
    poseArms,
    readArmsRig,
    readEngineHoldShare,
    readHoldFrame,
    type ArmsRig,
    type BodyAxes,
    type GunPose,
    type HoldFrame,
} from "../src/weapons/gunActions";
import {
    bolt,
    readActionBoltTravel,
    readBoltKnob,
    readBoltTurn,
    readCarriedRounds,
    readClipSeat,
} from "../src/weapons/gunParts";
import {
    readKeyFrame,
    sampleKeyPair,
    type Triple,
} from "../src/weapons/gunKeys";
import { readFittedParts, type LongGun } from "../src/weapons/rifleFits";

//  The keeper's two hands against every part a long gun's tier draws, as
//  the page plays the rifle's actions: the gun and the arms handed between
//  the engine's hold and the view's as `HeldGun` hands them, the bolt at
//  its travel and turn, and the stripper clip and its rounds where the view
//  shows them. Each read goes both ways, the hand's skin in the part and the
//  part's surface in the hand's skin, so a stem or a thin wall between two
//  of the hand's vertices still reads.

type Keeper = Awaited<ReturnType<typeof dressKeeper>>;

/** The hands, right then left. */

/** A long gun the helper reads: a rifle with fitted parts. */
export type RifleId = Extract<WeaponId, LongGun>;

export const handSides = ["right", "left"] as const;
export type HandSide = (typeof handSides)[number];

/** A part of the hand, by the bone that weighs its skin most. */
export type HandPart =
    "palm" | "thumb" | "index" | "middle" | "ring" | "little";

const fingerNames = ["thumb", "index", "middle", "ring"] as const;
const readHandPart = (bone: string): HandPart => {
    const name = bone.toLowerCase();
    for (const finger of fingerNames) if (name.includes(finger)) return finger;
    return name.includes("little") || name.includes("pinky")
        ? "little"
        : "palm";
};

/** Metres across the bolt knob's ball, `models/guns_kit.py`'s 12.8 mm
 *  radius. */
const knobRadius = 0.0128;

/** Metres between the surface samples a part reads in the hand. */
const sampleMetres = 0.002;

/** A drawn part's soup in its own axes, its bounds and its surface,
 *  sampled every `sampleMetres`. */
interface Solid {
    name: string;
    depth: SoupDepth;
    low: number[];
    high: number[];
    samples: Float32Array;
}

/** `part`'s soup, about `pivot` where one is given. A zero-area face reads
 *  no depth, so it is left out. */
async function readSolid(part: GunModelPart, pivot?: Vector3): Promise<Solid> {
    const read = await readPart(part);
    const points = new Float32Array(read.length * 3);
    read.forEach(({ at }, index) => {
        const point = pivot ? at.clone().sub(pivot) : at;
        point.toArray(points, index * 3);
    });
    const edge = new Vector3();
    const across = new Vector3();
    const triangles = new Uint32Array(
        read.triangles
            .filter(([a, b, c]) => {
                edge.subVectors(read[b].at, read[a].at);
                across.subVectors(read[c].at, read[a].at);
                return edge.cross(across).lengthSq() > 1e-18;
            })
            .flat(),
    );
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    for (let index = 0; index < points.length; index++) {
        low[index % 3] = Math.min(low[index % 3], points[index]);
        high[index % 3] = Math.max(high[index % 3], points[index]);
    }
    const samples: number[] = [];
    const cells = new Set<string>();
    const corner = (k: number, axis: number) => points[triangles[k] * 3 + axis];
    for (let face = 0; face < triangles.length; face += 3) {
        const span = Math.max(
            ...[1, 2].map((other) =>
                Math.hypot(
                    ...[0, 1, 2].map(
                        (axis) =>
                            corner(face + other, axis) - corner(face, axis),
                    ),
                ),
            ),
        );
        const steps = Math.max(1, Math.ceil(span / sampleMetres));
        for (let u = 0; u <= steps; u++)
            for (let v = 0; u + v <= steps; v++) {
                const at = [0, 1, 2].map(
                    (axis) =>
                        corner(face, axis) * (1 - (u + v) / steps) +
                        corner(face + 1, axis) * (u / steps) +
                        corner(face + 2, axis) * (v / steps),
                );
                const key = at
                    .map((value) => Math.floor(value / sampleMetres))
                    .join(" ");
                if (cells.has(key)) continue;
                cells.add(key);
                samples.push(...at);
            }
    }
    return {
        name: part.model,
        depth: new SoupDepth({ points, triangles }),
        low,
        high,
        samples: new Float32Array(samples),
    };
}

/** The keeper's hands as his skin draws them: each hand's vertices, the
 *  part of the hand each belongs to, and each hand's own soup. */
function readHands(
    mesh: ReturnType<typeof requireKeeperBodyMesh>,
    rig: ArmsRig,
) {
    const isUnder = (node: Object3D | null, top: Object3D): boolean =>
        node !== null && (node === top || isUnder(node.parent, top));
    const bones = mesh.skeleton.bones;
    const sideOf = bones.map((bone) =>
        handSides.findIndex((side) => isUnder(bone, rig.arms[side].hand)),
    );
    const { skinIndex, skinWeight } = mesh.geometry.attributes;
    const parts: HandPart[] = [];
    const vertices: number[][] = handSides.map(() => []);
    for (let vertex = 0; vertex < skinIndex.count; vertex++) {
        let top = 0;
        let most = 0;
        for (let slot = 0; slot < 4; slot++) {
            const weight = skinWeight.getComponent(vertex, slot);
            if (weight > most) {
                most = weight;
                top = skinIndex.getComponent(vertex, slot);
            }
        }
        parts[vertex] = readHandPart(bones[top].name);
        if (sideOf[top] >= 0) vertices[sideOf[top]].push(vertex);
    }
    const index = mesh.geometry.index!.array;
    const triangles = vertices.map((list) => {
        const local = new Map(list.map((vertex, at) => [vertex, at]));
        const kept: number[] = [];
        for (let face = 0; face < index.length; face += 3) {
            const corners = [0, 1, 2].map((k) => local.get(index[face + k]));
            if (corners.every((at) => at !== undefined)) kept.push(...corners);
        }
        return new Uint32Array(kept);
    });
    //  The palm faces down in the bind's T-pose, which turns with the hand.
    const palmNormals = handSides.map((side) => {
        const bone = bones.indexOf(rig.arms[side].hand);
        const bind = new Quaternion().setFromRotationMatrix(
            new Matrix4().copy(mesh.skeleton.boneInverses[bone]).invert(),
        );
        return new Vector3(0, -1, 0).applyQuaternion(bind.invert());
    });
    if ([...vertices, ...triangles].some((list) => list.length === 0))
        throw new Error(
            "A hand weights no skin, so the read has none to read.",
        );
    return { parts, vertices, triangles, palmNormals };
}

/** One part of one hand's deepest read in one drawn part on one frame:
 *  metres, and where in the gun's axes. */
export interface InGunRead {
    part: string;
    side: HandSide;
    hand: HandPart;
    depth: number;
    /** Metres the part's surface stands inside the skin, the reverse of
     *  the skin in the part, which `depth` holds the deeper of. */
    inSkin: number;
    at: Triple;
}

/** What the view draws in the right hand through a reload this frame: how
 *  many rounds it carries from `right`, its point on the gun, and where the
 *  stripper clip stands seated, as `HeldGun` draws them. */
export interface CarriedClip {
    right: Vector3;
    rounds: number;
    seat: Triple | null;
}

/** Builds the read for `id`'s tier on the keeper `keeper` wears. */
export async function createHandInGunRead(keeper: Keeper, id: RifleId) {
    const { scene } = keeper.body.vrm;
    const rig = readKeeperRig(scene);
    const mesh = requireKeeperBodyMesh(scene);
    const hands = readHands(mesh, rig);
    const pivot = new Vector3(...rifleModel.bolt.at);
    const statics = await Promise.all(
        [
            rifleModel.body,
            ...readFittedParts(id).map((part) => rifleModel[part]),
        ].map((part) => readSolid(part)),
    );
    const boltSolid = await readSolid(rifleModel.bolt, pivot);
    const { magazine } = weaponData[id].rounds;
    const span = (magazine - 1) * rifleModel.rounds.step;
    const [topX, topY, topZ] = rifleModel.rounds.fromHand;
    const caseHalf = rifleModel.rounds.caseLength / 2;
    const posed = new Float32Array(mesh.geometry.attributes.position.count * 3);
    const point = new Vector3();
    const toGun = new Quaternion();
    const zAxis = new Vector3(0, 0, 1);
    /** A point in the gun's axes into the bolt's own, and back. */
    const intoBolt = (at: Vector3, travel: number) =>
        at
            .set(
                at.x - pivot.x,
                at.y - pivot.y,
                at.z - pivot.z - travel * bolt.travel,
            )
            .applyAxisAngle(zAxis, -readBoltTurn(travel));
    const outOfBolt = (at: Vector3, travel: number) =>
        at
            .applyAxisAngle(zAxis, readBoltTurn(travel))
            .add(new Vector3(pivot.x, pivot.y, pivot.z + travel * bolt.travel));

    /** Every hand part's deepest read in each drawn part, the gun placed at
     *  `gun`, its bolt at `travel` of its run, the clip as `clip` draws. */
    const read = (gun: GunPose, travel: number, clip?: CarriedClip) => {
        scene.updateMatrixWorld(true);
        toGun.copy(gun.quaternion).invert();
        for (const list of hands.vertices)
            for (const vertex of list) {
                mesh.getVertexPosition(vertex, point)
                    .applyMatrix4(mesh.matrixWorld)
                    .sub(gun.position)
                    .applyQuaternion(toGun)
                    .toArray(posed, vertex * 3);
            }
        //  The clip's rounds and strip, as `HeldRifle` stacks them.
        const cylinders: {
            x: number;
            y: number;
            z: number;
            radius: number;
            half: number;
        }[] = [];
        const boxes: { centre: Triple; half: Triple }[] = [];
        if (clip) {
            const at = clip.right
                .clone()
                .sub(gun.position)
                .applyQuaternion(toGun);
            for (let round = 0; round < clip.rounds; round++) {
                const y = at.y + topY - round * rifleModel.rounds.step;
                cylinders.push(
                    {
                        x: at.x + topX,
                        y,
                        z: at.z + topZ,
                        radius: 0.007,
                        half: caseHalf,
                    },
                    {
                        x: at.x + topX,
                        y,
                        z: at.z + topZ - 0.035,
                        radius: 0.004,
                        half: 0.01,
                    },
                );
            }
            if (clip.rounds > 1 || clip.seat) {
                const [x, y, z] = clip.seat ?? [
                    at.x + topX,
                    at.y + topY,
                    at.z + topZ,
                ];
                boxes.push({
                    centre: [x, y - span / 2, z + caseHalf + 0.0015],
                    half: [0.007, (span + 0.012) / 2, 0.0015],
                });
            }
        }
        const deepest = new Map<string, InGunRead>();
        /** What `deepest` holds of a hand's part in a drawn part. */
        const findRead = (part: string, side: number, hand: HandPart) =>
            deepest.get(`${part} ${handSides[side]} ${hand}`);
        const note = (
            part: string,
            side: number,
            hand: HandPart,
            depth: number,
            x: number,
            y: number,
            z: number,
            isInSkin = false,
        ) => {
            if (depth <= 0) return;
            const key = `${part} ${handSides[side]} ${hand}`;
            const was = deepest.get(key);
            const inSkin = Math.max(was?.inSkin ?? 0, isInSkin ? depth : 0);
            if (!was || depth > was.depth)
                deepest.set(key, {
                    part,
                    side: handSides[side],
                    hand,
                    depth,
                    inSkin,
                    at: [x, y, z],
                });
            else was.inSkin = inSkin;
        };
        const at = new Vector3();
        hands.vertices.forEach((list, side) => {
            const low = [Infinity, Infinity, Infinity];
            const high = [-Infinity, -Infinity, -Infinity];
            for (const vertex of list)
                for (let axis = 0; axis < 3; axis++) {
                    low[axis] = Math.min(low[axis], posed[vertex * 3 + axis]);
                    high[axis] = Math.max(high[axis], posed[vertex * 3 + axis]);
                }
            const isIn = (
                x: number,
                y: number,
                z: number,
                from: number[],
                to: number[],
                margin = 0,
            ) =>
                x > from[0] - margin &&
                y > from[1] - margin &&
                z > from[2] - margin &&
                x < to[0] + margin &&
                y < to[1] + margin &&
                z < to[2] + margin;
            const overlaps = (from: number[], to: number[]) =>
                [0, 1, 2].every(
                    (axis) =>
                        from[axis] < high[axis] + 0.01 &&
                        to[axis] > low[axis] - 0.01,
                );
            //  The hand's skin in each part.
            for (const vertex of list) {
                const [x, y, z] = posed.subarray(vertex * 3, vertex * 3 + 3);
                const hand = hands.parts[vertex];
                for (const solid of statics)
                    if (isIn(x, y, z, solid.low, solid.high))
                        note(
                            solid.name,
                            side,
                            hand,
                            //  Only a depth past the one held changes it.
                            solid.depth.readDepth(
                                x,
                                y,
                                z,
                                findRead(solid.name, side, hand)?.depth,
                            ),
                            x,
                            y,
                            z,
                        );
                intoBolt(at.set(x, y, z), travel);
                if (isIn(at.x, at.y, at.z, boltSolid.low, boltSolid.high))
                    note(
                        boltSolid.name,
                        side,
                        hand,
                        boltSolid.depth.readDepth(
                            at.x,
                            at.y,
                            at.z,
                            findRead(boltSolid.name, side, hand)?.depth,
                        ),
                        x,
                        y,
                        z,
                    );
                for (const round of cylinders) {
                    const along = round.half - Math.abs(z - round.z);
                    const across =
                        round.radius - Math.hypot(x - round.x, y - round.y);
                    if (along > 0 && across > 0)
                        note(
                            "clip rounds",
                            side,
                            hand,
                            Math.min(along, across),
                            x,
                            y,
                            z,
                        );
                }
                for (const { centre, half } of boxes) {
                    const inside = Math.min(
                        ...[x, y, z].map(
                            (value, axis) =>
                                half[axis] - Math.abs(value - centre[axis]),
                        ),
                    );
                    if (inside > 0)
                        note("clip strip", side, hand, inside, x, y, z);
                }
            }
            //  Each part's surface in the hand's skin.
            const points = new Float32Array(list.length * 3);
            list.forEach((vertex, k) =>
                points.set(posed.subarray(vertex * 3, vertex * 3 + 3), k * 3),
            );
            const skin = new SoupDepth({
                points,
                triangles: hands.triangles[side],
            });
            const nearestPart = (x: number, y: number, z: number) => {
                let best = Infinity;
                let part: HandPart = "palm";
                for (const vertex of list) {
                    const distance =
                        (posed[vertex * 3] - x) ** 2 +
                        (posed[vertex * 3 + 1] - y) ** 2 +
                        (posed[vertex * 3 + 2] - z) ** 2;
                    if (distance < best)
                        [best, part] = [distance, hands.parts[vertex]];
                }
                return part;
            };
            const tryPoint = (
                name: string,
                x: number,
                y: number,
                z: number,
            ) => {
                if (!isIn(x, y, z, low, high)) return;
                if (skin.isFarOutside(x, y, z)) return;
                const hand = nearestPart(x, y, z);
                const held = findRead(name, side, hand)?.inSkin;
                const depth = skin.readDepth(x, y, z, held);
                if (depth > 0) note(name, side, hand, depth, x, y, z, true);
            };
            for (const solid of statics) {
                if (!overlaps(solid.low, solid.high)) continue;
                const { samples } = solid;
                for (let k = 0; k < samples.length; k += 3)
                    tryPoint(
                        solid.name,
                        samples[k],
                        samples[k + 1],
                        samples[k + 2],
                    );
            }
            for (let k = 0; k < boltSolid.samples.length; k += 3) {
                outOfBolt(at.fromArray(boltSolid.samples, k), travel);
                tryPoint(boltSolid.name, at.x, at.y, at.z);
            }
            for (const round of cylinders)
                for (
                    let along = -round.half;
                    along <= round.half + 1e-9;
                    along += 0.004
                )
                    for (let turn = 0; turn < 12; turn++) {
                        const angle = (turn / 12) * Math.PI * 2;
                        tryPoint(
                            "clip rounds",
                            round.x + round.radius * Math.cos(angle),
                            round.y + round.radius * Math.sin(angle),
                            round.z + along,
                        );
                    }
            for (const { centre, half } of boxes)
                for (let u = -1; u <= 1; u += 0.25)
                    for (let v = -1; v <= 1; v += 0.1)
                        for (const face of [-1, 1]) {
                            tryPoint(
                                "clip strip",
                                centre[0] + u * half[0],
                                centre[1] + v * half[1],
                                centre[2] + face * half[2],
                            );
                            tryPoint(
                                "clip strip",
                                centre[0] + face * half[0],
                                centre[1] + v * half[1],
                                centre[2] + u * half[2],
                            );
                        }
        });
        return deepest;
    };

    /** Where the bolt knob's ball stands against the right hand, the gun
     *  at `gun` and its bolt at `travel`: `side`, metres the ball's centre
     *  stands on the palm's side of the palm's middle, below 0 on the back
     *  of the hand's side, and `gap`, metres from the ball's surface to the
     *  nearest of the hand's skin, below 0 inside it. */
    const readKnob = (gun: GunPose, travel: number) => {
        scene.updateMatrixWorld(true);
        const ball = readBoltKnob(new Vector3(), travel)
            .applyQuaternion(gun.quaternion)
            .add(gun.position);
        const middle = new Vector3();
        let count = 0;
        const list = hands.vertices[0];
        const points = new Float32Array(list.length * 3);
        list.forEach((vertex, k) => {
            mesh.getVertexPosition(vertex, point).applyMatrix4(
                mesh.matrixWorld,
            );
            point.toArray(points, k * 3);
            if (hands.parts[vertex] !== "palm") return;
            middle.add(point);
            count++;
        });
        middle.divideScalar(count);
        //  The skin's surface, not its vertices: the ball can cross a face
        //  between corners a finger's width apart.
        const skin = new SoupDepth({ points, triangles: hands.triangles[0] });
        const normal = hands.palmNormals[0]
            .clone()
            .applyQuaternion(
                rig.arms.right.hand.getWorldQuaternion(new Quaternion()),
            )
            .normalize();
        return {
            side: ball.clone().sub(middle).dot(normal),
            gap: skin.readSignedDistance(ball.x, ball.y, ball.z) - knobRadius,
        };
    };

    /** Metres from the bolt's surface to each right hand part's nearest
     *  skin, the gun at `gun` and its bolt at `travel`: how far the closed
     *  handle's stem and ball stand off the hand. */
    const readBoltGaps = (gun: GunPose, travel: number) => {
        scene.updateMatrixWorld(true);
        toGun.copy(gun.quaternion).invert();
        const gaps = new Map<HandPart, number>();
        const { samples } = boltSolid;
        const at = new Vector3();
        for (const vertex of hands.vertices[0]) {
            mesh.getVertexPosition(vertex, point)
                .applyMatrix4(mesh.matrixWorld)
                .sub(gun.position)
                .applyQuaternion(toGun);
            intoBolt(at.copy(point), travel);
            let nearest = Infinity;
            for (let k = 0; k < samples.length; k += 3)
                nearest = Math.min(
                    nearest,
                    Math.hypot(
                        at.x - samples[k],
                        at.y - samples[k + 1],
                        at.z - samples[k + 2],
                    ),
                );
            const hand = hands.parts[vertex];
            gaps.set(hand, Math.min(gaps.get(hand) ?? Infinity, nearest));
        }
        return gaps;
    };

    /** The deepest the bolt's surface stands in each refit part the tier
     *  draws, its bolt at `travel` of its run: the handle's sweep against
     *  the scope, the brace, the magazine box, the bridge and the kit. */
    const readBoltInParts = (travel: number) => {
        const deepest = new Map<string, number>();
        const at = new Vector3();
        const { samples } = boltSolid;
        for (let k = 0; k < samples.length; k += 3) {
            outOfBolt(at.fromArray(samples, k), travel);
            for (const solid of statics.slice(1)) {
                const isNear = [at.x, at.y, at.z].every(
                    (value, axis) =>
                        value > solid.low[axis] && value < solid.high[axis],
                );
                if (!isNear) continue;
                const depth = solid.depth.readDepth(at.x, at.y, at.z);
                if (depth > (deepest.get(solid.name) ?? 0))
                    deepest.set(solid.name, depth);
            }
        }
        return deepest;
    };

    return { read, readKnob, readBoltGaps, readBoltInParts };
}

/** The keeper's arms as `gunActions` poses them. */
export const readKeeperRig = (scene: Object3D) =>
    readArmsRig({
        rawRoot: scene,
        rawBone: (name: string) => scene.getObjectByName(name) ?? null,
    } as unknown as PosedModel)!;

/** A rifle action as a page plays it: the bolt after a shot, or a reload
 *  of a count of rounds. */
export interface RiflePlay {
    clip: string;
    start: number;
    speed: number;
    isShot: boolean;
    /** The rounds the reload loads, 0 for the shot. */
    rounds: number;
}

/** Every action `id` plays: its shot's bolt, its reload from empty, and a
 *  top-up of each count. */
export function readRiflePlays(id: RifleId): RiflePlay[] {
    const { magazine } = weaponData[id].rounds;
    const reload = (loaded: number, rounds: number): RiflePlay => {
        const play = readReloadPlay(id, loaded, rounds);
        return { ...play, speed: play.speed ?? 1, isShot: false, rounds };
    };
    return [
        { ...readCyclePlay(id)!, start: 0, isShot: true, rounds: 0 },
        reload(0, magazine),
        ...Array.from({ length: magazine - 1 }, (_, index) =>
            reload(index + 1, magazine - index - 1),
        ),
    ];
}

/** One page frame of a play, as `HeldGun` reads it. */
export interface RifleFrame {
    pageSeconds: number;
    action: string | null;
    seconds: number;
    playSeconds: number;
    engineShare: number;
    fade: number;
    gun: GunPose;
    travel: number;
    clip: CarriedClip;
    /** Whether the right hand holds the knob between two keys on it at the
     *  same place, with the view's arms whole. */
    isOnKnob: boolean;
    /** Whether the right hand's keys move it toward the grip this frame,
     *  from the bolt's knob, or the action has ended and the engine's hold
     *  takes the hand back. */
    isToGrip: boolean;
}

/** Seconds over which the view eases the gun and the right hand from
 *  where they stood as an action starts, `actionFadeSeconds` in
 *  `HeldGun`. */
export const actionFade = 0.2;

const family = GunFamily.Rifle;
const raisedState = keeperRiflePose.raisedState ?? "raised";

/** Puts `id` in the keeper's hand and stands him still in `state`, the
 *  held pose's state, crouched where `state` is the crouch. */
export function holdRifle(keeper: Keeper, id: RifleId, state: string) {
    const { character, body } = keeper;
    const value = { right: id, left: null };
    if (character.has(ItemInHandTrait))
        setTraitForTest(character, ItemInHandTrait, value);
    else addTraitForTest(character, ItemInHandTrait, value);
    body.drawHold(Hand.Right, {
        placement: HoldPlacement.Pose,
        handSockets: readGunSockets(family) ?? undefined,
        sway: readGunSway(family),
    });
    const isRaised = state === raisedState;
    const isCrouched = state === "crouched";
    setTraitForTest(character, VelocityTrait, new Vector3());
    setTraitForTest(character, CharacterTrait, { groundSpeed: 0, isCrouched });
    setTraitForTest(character, PoseTrait, {
        isRaised,
        isAiming: isRaised,
        aimPitchRadians: 0,
        state: isCrouched ? PoseState.CrouchIdle : PoseState.Idle,
        heldPoseState: (keeperRiflePose.states as readonly string[]).indexOf(
            state,
        ),
    });
}

/** Plays `play` of `id` on the keeper, aimed or from the hip, a page frame
 *  at a time from the room's start to `afterSeconds` past the action's
 *  end, and hands each frame to `onFrame` with the view's gun and arms on
 *  the rig. */
export function playRifle(
    keeper: Keeper,
    id: RifleId,
    way: "aimed" | "hip",
    play: RiflePlay,
    afterSeconds: number,
    onFrame: (frame: RifleFrame) => void,
) {
    const { body, character, world } = keeper;
    const { scene } = body.vrm;
    const rig = readKeeperRig(scene);
    const hand = rig.arms.right.hand;
    const { clip, start, speed, isShot } = play;
    const authority = requireAuthority(world);
    const main = readGunSockets(family).main.position;
    const engineGun: GunPose = {
        position: new Vector3(),
        quaternion: new Quaternion(),
    };
    const from: GunPose = {
        position: new Vector3(),
        quaternion: new Quaternion(),
    };
    const gun: GunPose = {
        position: new Vector3(),
        quaternion: new Quaternion(),
    };
    const rightFrom = new Vector3();
    const right = new Vector3();
    const bones = ["upper", "lower", "hand"] as const;
    const engineArms = handSides.map(() => bones.map(() => new Quaternion()));
    const deltaSeconds = 1 / 60;
    holdRifle(keeper, id, way === "aimed" ? raisedState : "lowered");
    body.step(45);
    //  Where the engine stood the gun and the hand as the action starts,
    //  which the view eases from.
    scene.updateMatrixWorld(true);
    readEngineGun(scene, hand, from);
    rightFrom
        .set(...main)
        .applyQuaternion(from.quaternion)
        .add(from.position);
    if (isShot) expect(body.kickShot()).toBe(true);
    playClip(authority, character, clip, {
        slot: ClipSlot.UpperBody,
        start,
        speed,
        hold: true,
    });
    const length = body.clips.get(clip)?.duration ?? 0;
    expect(length).toBeGreaterThan(0);
    //  The page's seconds the action shows for: the bolt's cycle after a
    //  shot, a reload until the room's hold ends its clip at its loaded
    //  mark, its last frame.
    const actionSeconds = isShot
        ? weaponData[id].cycleSeconds
        : (length - start) / speed;
    //  The gun as the view last placed it before the engine's share, which
    //  an action's change eases from, as `HeldGun` keeps it.
    const unswayed: GunPose = {
        position: from.position.clone(),
        quaternion: from.quaternion.clone(),
    };
    right.copy(rightFrom);
    //  The engine holds the gun until the action starts, so the first
    //  frame is a change of action, as on the page.
    let shownAction: string | null = null;
    let actionAt = 0;
    let actionShare = 0;
    let shoulder = way === "aimed" ? 1 : 0;
    let lowReady = way === "aimed" || isShot ? 0 : 1;
    const readAxes = (): BodyAxes => {
        const ahead = new Vector3(0, 0, 1)
            .applyQuaternion(scene.getWorldQuaternion(new Quaternion()))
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
    //  The frame the page keeps the eased-from gun and hand in, from the
    //  frame before the change, so they turn and move with him.
    const holdFrame: HoldFrame = {
        origin: new Vector3(),
        turn: new Quaternion(),
    };
    readHoldFrame(holdFrame, readAxes(), 0, {
        action: null,
        seconds: 0,
        playSeconds: 0,
        draw: 1,
        lowReady,
        shoulder,
        sinceShotSeconds: Infinity,
    });
    const kept: GunPose = {
        position: new Vector3(),
        quaternion: new Quaternion(),
    };
    const rightKept = new Vector3();
    const unturn = new Quaternion();
    for (
        let frame = 1;
        frame * deltaSeconds <= actionSeconds + afterSeconds;
        frame++
    ) {
        const pageSeconds = frame * deltaSeconds;
        if (!isShot && pageSeconds > actionSeconds)
            stopClip(authority, character, { slot: ClipSlot.UpperBody });
        body.step(1);
        const current = readCurrentClip(character, {
            slot: ClipSlot.UpperBody,
        });
        const action = isShot
            ? pageSeconds < actionSeconds
                ? clip
                : null
            : current?.clip === clip
              ? clip
              : null;
        const seconds =
            action === null
                ? 0
                : isShot
                  ? pageSeconds * speed
                  : current!.timeSeconds;
        const sinceShotSeconds = isShot ? pageSeconds : Infinity;
        actionShare = easeActionShare(actionShare, {
            action,
            seconds,
            deltaSeconds,
            sinceShotSeconds,
        });
        const engineShare = readEngineHoldShare({ draw: 1, actionShare });
        const isRaised = way === "aimed" || action !== null;
        shoulder = easeShoulder(
            shoulder,
            isGunShouldered(action, isRaised),
            actionFade,
            deltaSeconds,
        );
        lowReady = easeLowReady(lowReady, {
            isRaised,
            isShot: false,
            raiseSeconds: weaponData[id].aimBlendSeconds,
            deltaSeconds,
        });
        scene.updateMatrixWorld(true);
        readEngineGun(scene, hand, engineGun);
        engineArms.forEach((turns, side) =>
            bones.forEach((bone, k) =>
                turns[k].copy(rig.arms[handSides[side]][bone].quaternion),
            ),
        );
        const axes = readAxes();
        const playSeconds =
            action === "blackwood-rifle-top-up" ? seconds - start : seconds;
        const motion = {
            action,
            seconds,
            playSeconds,
            draw: 1,
            pull: 0,
            lowReady,
            shoulder,
            sinceShotSeconds,
            sinceLooseSeconds: Infinity,
        };
        if (action !== shownAction) {
            //  An action's change, the clip's end too, eases the gun and the
            //  right hand from where they stood, kept in the last frame's
            //  hold frame as `HeldGun` keeps them.
            shownAction = action;
            actionAt = pageSeconds;
            unturn.copy(holdFrame.turn).invert();
            kept.position
                .subVectors(unswayed.position, holdFrame.origin)
                .applyQuaternion(unturn);
            kept.quaternion.copy(unturn).multiply(unswayed.quaternion);
            rightKept
                .subVectors(right, holdFrame.origin)
                .applyQuaternion(unturn);
        }
        readHoldFrame(holdFrame, axes, 0, motion);
        const fade = Math.min(1, (pageSeconds - actionAt) / actionFade);
        if (fade < 1) {
            from.position
                .copy(kept.position)
                .applyQuaternion(holdFrame.turn)
                .add(holdFrame.origin);
            from.quaternion.copy(holdFrame.turn).multiply(kept.quaternion);
            rightFrom
                .copy(rightKept)
                .applyQuaternion(holdFrame.turn)
                .add(holdFrame.origin);
        }
        if (engineShare >= 1) {
            gun.position.copy(engineGun.position);
            gun.quaternion.copy(engineGun.quaternion);
            unswayed.position.copy(gun.position);
            unswayed.quaternion.copy(gun.quaternion);
            right
                .set(...main)
                .applyQuaternion(gun.quaternion)
                .add(gun.position);
        } else {
            placeGun(gun, id, axes, 0, motion);
            if (fade < 1) {
                gun.position.lerpVectors(from.position, gun.position, fade);
                gun.quaternion.slerp(from.quaternion, 1 - fade);
            }
            unswayed.position.copy(gun.position);
            unswayed.quaternion.copy(gun.quaternion);
            if (engineShare > 0) {
                gun.position.lerp(engineGun.position, engineShare);
                gun.quaternion.slerp(engineGun.quaternion, engineShare);
            }
            poseArms(rig, id, gun, axes, motion, {
                right,
                rightFrom: fade < 1 ? rightFrom : null,
                fade,
            });
            if (engineShare > 0)
                engineArms.forEach((turns, side) => {
                    const arm = rig.arms[handSides[side]];
                    bones.forEach((bone, k) =>
                        arm[bone].quaternion.slerp(turns[k], engineShare),
                    );
                    arm.upper.updateWorldMatrix(false, true);
                });
        }
        const keys = action ? readKeyFrame(motion) : null;
        const pair = keys
            ? sampleKeyPair(
                  keys.keys,
                  keys.seconds,
                  (key) => key.right !== undefined,
              )
            : null;
        const isOnKnob =
            pair !== null &&
            pair.from.right === "bolt" &&
            pair.to.right === "bolt" &&
            String(pair.from.rightOffset) === String(pair.to.rightOffset) &&
            fade >= 1 &&
            engineShare === 0;
        const isToGrip =
            action === null ||
            (pair !== null &&
                pair.from.right === "bolt" &&
                pair.to.right === "grip");
        onFrame({
            pageSeconds,
            action,
            seconds,
            playSeconds,
            engineShare,
            fade,
            gun,
            travel: readActionBoltTravel(action, seconds, playSeconds),
            clip: {
                right,
                rounds: readCarriedRounds(
                    action,
                    seconds,
                    play.rounds || weaponData[id].rounds.magazine,
                ),
                seat: readClipSeat(
                    action,
                    seconds,
                    play.rounds || weaponData[id].rounds.magazine,
                ),
            },
            isOnKnob,
            isToGrip,
        });
    }
    stopClip(authority, character, { slot: ClipSlot.UpperBody });
    body.step(1);
}
