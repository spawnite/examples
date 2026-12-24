import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
// eslint-disable-next-line @nx/enforce-module-boundaries -- the measure decodes the hatchet's Draco as the bake does, as fittedHolds.test.ts does
import { decodeDracoPrimitives } from "@spawnite/bake";
import {
    Matrix4,
    Quaternion,
    Ray,
    Raycaster,
    Vector3,
    type Object3D,
    type SkinnedMesh,
} from "three";
import { ClipSlot, Hand, HoldPlacement, PoseState } from "@spawnite/engine";
import {
    CharacterTrait,
    ItemInHandTrait,
    PoseTrait,
    TransformTrait,
    VelocityTrait,
    playClip,
    requireAuthority,
} from "@spawnite/engine/core";
import { addTraitForTest, setTraitForTest } from "@spawnite/engine/testing";
import {
    easeStrapLift,
    isCrouchedPose,
    lanternHookSeat,
    PackModel,
    readCrouchSeat,
    readPackPoint,
    readStrapLift,
    stepCrouchShare,
} from "../../src/woodsman/Pack";
import { GunFamily } from "../../src/weapons/gunFamily";
import {
    keeperRevolverPose,
    keeperRiflePose,
    readGunSockets,
    readGunSway,
} from "../../src/weapons/keeperHolds";
import { WeaponId } from "../../src/weapons/arms";
import {
    type GunModelPart,
    revolverModel,
    rifleModel,
} from "../../src/weapons/gunModels";
import { readFittedParts } from "../../src/weapons/rifleFits";
import { readPart } from "../weapons/readGunPart";
import {
    keeperClipSpeeds,
    keeperCrouchDirections,
} from "../../src/woodsman/forestAvatars";
import { Tool } from "../../src/gathering/tool";
import { keeperToolItemHolds } from "../../src/woodsman/toolPose";
import { toolModels } from "../../src/woodsman/toolModels";
import { dressKeeper, requireKeeperBodyMesh } from "../keeperPoses";
import { readAxeFrame } from "./heldAxe";
import { SoupDepth, type TriangleSoup } from "./meshDepth";

//  How far the keeper's arms pass into his body, his pack and his lantern
//  over each gait he plays, read off the drawn meshes in Node: his skin
//  posed by the game's own pose stack, the pack's and the lantern's files
//  placed as `woodsman/Pack.tsx` and `lantern/PackLantern.tsx` hang them.
//  Each arm vertex's depth inside a mesh is read past its own depth in his
//  standing idle, where the sleeves already meet the coat and the pack's
//  sides, so a sleeve resting against the coat reads 0. A hand against his
//  body is read whole instead, the idle's own included: the deeper of its
//  depth inside his closed body and how far the coat's cloth stands out
//  past it, read along a level line out from his middle, so a hand under
//  the coat's open skirt reads as deep as it is hidden.
//  ponytail: the lantern hangs plumb under its hook and the pack rides with
//  no sway, where a page swings the lantern up to 20 degrees and the pack
//  3 mm; the socket springs stepped here would read the swing too.

/** The keeper's held carry a gait is read under. */
export enum Carry {
    Empty = "empty",
    Revolver = "revolver",
    Rifle = "rifle",
    /** The hatchet in his right hand, under its carry. */
    Axe = "axe",
}

/** A part of an arm whose depth is read: the hand with its fingers, the
 *  forearm, or the upper arm's half at the elbow or at the shoulder. The
 *  shoulder's half wears the pack's strap. */
export enum ArmPart {
    Hand = "hand",
    Forearm = "forearm",
    Elbow = "elbow",
    Shoulder = "shoulder",
    /** The held gun's drawn parts, read as the right hand's. */
    Gun = "gun",
    /** The held tool's drawn model, read as the right hand's. */
    Tool = "tool",
}

/** The part a carry's held item reads as: the hatchet's model as a tool,
 *  a gun's parts as a gun. */
export const readItemPart = (carry: Carry) =>
    carry === Carry.Axe ? ArmPart.Tool : ArmPart.Gun;

/** Whether `side`'s arm parts are read under `carry`. The hatchet's carry
 *  poses his right arm alone: his left swings as his empty hand's does. */
export const isArmRead = (carry: Carry, side: Side) =>
    carry !== Carry.Axe || side === "right";

/** Metres a second `clip`'s feet plant at on him, 0 for an idle. */
const readStrideSpeed = (clip: string) =>
    Object.entries(keeperClipSpeeds).find(([name]) => name === clip)?.[1] ?? 0;

/** The way `clip` steps by its name, in the world's axes he faces -z in:
 *  x to his right and z behind him. */
function readStrideWay(clip: string) {
    const x = Number(clip.includes("right")) - Number(clip.includes("left"));
    if (clip.includes("back")) return { x, z: 1 };
    return { x, z: x === 0 || clip.includes("forward") ? -1 : 0 };
}

/** What an arm passes into: his own body and coat, the rucksack, a load
 *  slung on it, or the lantern on its hook. */
export enum Target {
    Body = "body",
    Pack = "pack",
    Load = "load",
    Lantern = "lantern",
    /** The held gun's drawn parts: an arm passing into the gun it holds. */
    Gun = "gun",
}

export type Side = "left" | "right";

/** One arm vertex's side and part. */
interface ArmVertex {
    side: Side;
    part: ArmPart;
}

/** A gait and its held state, or a stroke played once over the settled
 *  stance. The look's pitch in degrees under the camera's lock is level
 *  where it names none. */
export interface GaitCase {
    clip: string;
    state: "lowered" | "sprinting" | "raised" | "crouched";
    /** Play the full body clip once and measure its first seconds. */
    strokeSeconds?: number;
    pitchDegrees?: number;
}

/** The deepest one arm part passed into one target over a gait's loop. */
export interface PassThroughRead extends ArmVertex {
    clip: string;
    carry: Carry;
    target: Target;
    /** Metres past the part's depth in his standing idle, at its deepest;
     *  a hand against his body reads whole, from none. */
    depth: number;
    /** The loop's time of the deepest frame, in seconds. */
    seconds: number;
    /** Where the deepest vertex stood then, in metres in his axes: x to
     *  his left, y up, z behind him. */
    point: [number, number, number];
    /** Frames past `countedDepth`, of `frames`. */
    framesIn: number;
    frames: number;
    /** The case's look pitch in degrees, where it names one. */
    pitchDegrees?: number;
}

/** One read frame as `measurePassThrough` hands it to `onFrame`: the
 *  posed skin, the placed props, and whether an arm vertex is past
 *  `countedDepth` in any target. */
export interface PassThroughFrame {
    clip: string;
    carry: Carry;
    frame: number;
    skin: TriangleSoup;
    isArm: (vertex: number) => boolean;
    isIn: (vertex: number) => boolean;
    props: { target: Target; soup: TriangleSoup }[];
    /** The held gun's points read, placed, or empty with no gun. */
    gun: Float32Array;
}

/** What `measurePassThrough` takes. */
export interface MeasurePassThroughOptions {
    carries?: readonly Carry[];
    cases?: readonly GaitCase[];
    /** Forward bends to check together, in radians. Only the plumb
     *  lantern moves relative to the keeper as he bends. */
    leanRadians?: readonly number[];
    /** Seconds between the frames read. */
    frameSeconds?: number;
    onFrame?: (frame: PassThroughFrame) => void;
}

/** His standing idle, the gaits and the crouch, each under the held state
 *  the game gives a gun while it plays: the sprint's own, the raised gun's
 *  on the aimed walks, and the crouch's. A
 *  carried tool's walks are the same clips, which he plays as he starts,
 *  stops or moves slowly. */
export const gaitCases: readonly GaitCase[] = [
    { clip: "idle", state: "lowered" },
    { clip: "jog", state: "lowered" },
    { clip: "run", state: "sprinting" },
    { clip: "strafe-left", state: "lowered" },
    { clip: "strafe-right", state: "lowered" },
    { clip: "backpedal", state: "lowered" },
    { clip: "walk", state: "raised" },
    { clip: "walk-strafe-left", state: "raised" },
    { clip: "walk-strafe-right", state: "raised" },
    { clip: "walk-backpedal", state: "raised" },
    { clip: "crouch-idle", state: "crouched" },
    { clip: "crouch-walk", state: "crouched" },
    //  Every other way he crouch-walks, so a direction registered later is
    //  measured with no edit here.
    ...Object.keys(keeperCrouchDirections).map((clip) => ({
        clip,
        state: "crouched" as const,
    })),
];

const guns = {
    [Carry.Revolver]: {
        id: WeaponId.Revolver,
        family: GunFamily.Revolver,
        pose: keeperRevolverPose,
        parts: [
            revolverModel.frame,
            revolverModel.barrelAssembly,
            revolverModel.hammer,
        ],
    },
    [Carry.Rifle]: {
        id: WeaponId.Rifle,
        family: GunFamily.Rifle,
        pose: keeperRiflePose,
        //  The tier the keeper carries, with each part its refits add.
        parts: [
            rifleModel.body,
            rifleModel.bolt,
            ...readFittedParts(WeaponId.Rifle).map((part) => rifleModel[part]),
        ],
    },
} as const;

/** The model parts the measure reads for `carry`'s gun. */
export const carriedParts = (
    carry: Carry.Revolver | Carry.Rifle,
): readonly GunModelPart[] => guns[carry].parts;

/** How deep a point in `carry`'s gun's own axes stands inside its drawn
 *  parts, in metres: the deepest of each part's read, since a part's
 *  outward face near the point would hide its depth in another part
 *  read as one soup. A part's zero-area faces are left out, since one
 *  read NaN and hid the other parts' depth. */
export async function readGunDepth(carry: Carry.Revolver | Carry.Rifle) {
    const edge = new Vector3();
    const across = new Vector3();
    const parts = await Promise.all(
        guns[carry].parts.map(async (part) => {
            const read = await readPart(part);
            const points: number[] = [];
            for (const { at } of read) points.push(at.x, at.y, at.z);
            const faces = read.triangles.filter(([a, b, c]) => {
                edge.subVectors(read[b].at, read[a].at);
                across.subVectors(read[c].at, read[a].at);
                return edge.cross(across).lengthSq() > 1e-18;
            });
            return {
                name: part.model,
                depth: new SoupDepth({
                    points: new Float32Array(points),
                    triangles: new Uint32Array(faces.flat()),
                }),
            };
        }),
    );
    return (x: number, y: number, z: number) => {
        let deepest = 0;
        for (const { name, depth } of parts) {
            const read = depth.readDepth(x, y, z);
            if (!Number.isFinite(read))
                throw new Error(
                    `The gun part ${name} read no depth at ${x}, ${y}, ${z}.`,
                );
            deepest = Math.max(deepest, read);
        }
        return deepest;
    };
}

/** Metres a depth must pass to count its frame in. */
export const countedDepth = 0.01;
/** Metres from a limb bone's own segment at the bind within which a vertex
 *  weighted most to it is the sleeve rather than the coat: his rig weights
 *  much of the coat's chest and sides to the shoulders and upper arms. */
const sleeveRadius = 0.1;
const handRadius = 0.15;
/** Metres between the arm vertices read, at the bind: about one in nine
 *  of the sleeve's and the hand's. */
const probeMetres = 0.02;
/** Metres a level line out from his middle through a hand vertex reaches
 *  for the coat's cloth past it, and the metres round each wrist whose
 *  faces it tries. */
const clothReach = 0.15;
const clothSearch = 0.35;

/** The pack's models a read places, by target: the rucksack, and the
 *  loads it slings, all at once, so any load's place is read. */
const packModels = {
    [Target.Pack]: [PackModel.Rucksack],
    [Target.Load]: [PackModel.Timber, PackModel.Ember],
} as const;
const lanternModels = ["hand-lantern", "hand-lantern-bail", "lantern-hood"];

/** A model file's triangles in its own axes, each node's transform laid
 *  on. */
async function readModel(name: string): Promise<TriangleSoup> {
    const document = await new NodeIO().read(
        join(import.meta.dirname, `../../public/assets/${name}.glb`),
    );
    const points: number[] = [];
    const triangles: number[] = [];
    const point = new Vector3();
    for (const node of document.getRoot().listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        const world = new Matrix4().fromArray(node.getWorldMatrix());
        for (const primitive of mesh.listPrimitives()) {
            const positions = primitive.getAttribute("POSITION")!.getArray()!;
            const first = points.length / 3;
            const count = positions.length / 3;
            const indices =
                primitive.getIndices()?.getArray() ??
                Array.from({ length: count }, (_, index) => index);
            for (const index of indices) triangles.push(first + index);
            for (let offset = 0; offset < positions.length; offset += 3) {
                point.fromArray(positions, offset).applyMatrix4(world);
                points.push(point.x, point.y, point.z);
            }
        }
    }
    return {
        points: new Float32Array(points),
        triangles: new Uint32Array(triangles),
    };
}

/** The points of the tool model `file` in its own axes, one a
 *  `probeMetres` cell. Its file packs its geometry with Draco. */
async function readToolPoints(file: string) {
    const bytes = await decodeDracoPrimitives(
        new Uint8Array(
            readFileSync(join(import.meta.dirname, `../../public/${file}`)),
        ),
    );
    const document = await new NodeIO()
        .registerExtensions(ALL_EXTENSIONS)
        .readBinary(bytes);
    const cells = new Set<string>();
    const kept: number[] = [];
    const point = new Vector3();
    for (const node of document.getRoot().listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        const world = new Matrix4().fromArray(node.getWorldMatrix());
        for (const primitive of mesh.listPrimitives()) {
            const positions = primitive.getAttribute("POSITION")!.getArray()!;
            for (let offset = 0; offset < positions.length; offset += 3) {
                point.fromArray(positions, offset).applyMatrix4(world);
                const key = point
                    .toArray()
                    .map((value) => Math.floor(value / probeMetres))
                    .join(" ");
                if (cells.has(key)) continue;
                cells.add(key);
                kept.push(point.x, point.y, point.z);
            }
        }
    }
    return new Float32Array(kept);
}

/** The name of the joint that weighs `vertex` of `mesh` most, a forearm's
 *  twist nodes summed as the forearm whose weight they split, so the part
 *  a vertex belongs to stays the rig's whichever way it is skinned. */
function readDominantJoint(mesh: SkinnedMesh, vertex: number) {
    const boneIndex = mesh.geometry.getAttribute("skinIndex");
    const weight = mesh.geometry.getAttribute("skinWeight");
    const joints = new Map<string, number>();
    const add = (joint: string, share: number) =>
        joints.set(joint, (joints.get(joint) ?? 0) + share);
    for (let slot = 0; slot < 4; slot++) {
        const bone = mesh.skeleton.bones[boneIndex.getComponent(vertex, slot)];
        const share = weight.getComponent(vertex, slot);
        //  An elbow's half-bend node took its weight half from the upper
        //  arm and half from the forearm (scripts/woodsman/halfBend.ts), so
        //  it gives it back for the part's name.
        if (bone.name.endsWith("HalfBend") && bone.parent) {
            add(bone.parent.name, share / 2);
            add(bone.name.replace(/HalfBend$/, ""), share / 2);
        } else add(bone.name.replace(/Twist\w*$/, ""), share);
    }
    let heaviest = "";
    for (const [joint, share] of joints)
        if (share > (joints.get(heaviest) ?? -1)) heaviest = joint;
    return heaviest;
}

/** Each vertex's arm side and part by the bone that weighs it most and
 *  how near that bone's segment it stands at the bind, or null for the
 *  body, the coat weighted to an arm included. */
function readArmVertices(mesh: SkinnedMesh): (ArmVertex | null)[] {
    const { skeleton, geometry } = mesh;
    const position = geometry.getAttribute("position");
    const bindAt = (name: string) => {
        //  A forearm whose twist nodes took its weight leaves the skeleton:
        //  its first twist node stands at the elbow.
        const named = skeleton.bones.findIndex((each) => each.name === name);
        const bone =
            named >= 0
                ? named
                : skeleton.bones.findIndex(
                      (each) => each.name === `${name}Twist0`,
                  );
        return new Vector3().setFromMatrixPosition(
            new Matrix4().copy(skeleton.boneInverses[bone]).invert(),
        );
    };
    const joints = Object.fromEntries(
        ["Left", "Right"].map((side) => [
            side,
            {
                shoulder: bindAt(`${side}Arm`),
                elbow: bindAt(`${side}ForeArm`),
                wrist: bindAt(`${side}Hand`),
            },
        ]),
    );
    const at = new Vector3();
    /** How far along the segment from `from` to `to` the vertex stands, 0
     *  to 1, and its distance from the segment. */
    const readSegment = (from: Vector3, to: Vector3) => {
        const way = to.clone().sub(from);
        const along = Math.min(
            1,
            Math.max(0, at.clone().sub(from).dot(way) / way.lengthSq()),
        );
        return {
            along,
            off: at.distanceTo(from.clone().addScaledVector(way, along)),
        };
    };
    return Array.from({ length: position.count }, (_, vertex) => {
        const match = /^(Left|Right)(Hand|ForeArm|Arm)/.exec(
            readDominantJoint(mesh, vertex),
        );
        if (!match) return null;
        const [, sideName, kind] = match;
        const side: Side = sideName === "Left" ? "left" : "right";
        const { shoulder, elbow, wrist } = joints[sideName];
        at.fromBufferAttribute(position, vertex);
        if (kind === "Hand")
            return at.distanceTo(wrist) < handRadius
                ? { side, part: ArmPart.Hand }
                : null;
        if (kind === "ForeArm")
            return readSegment(elbow, wrist).off < sleeveRadius
                ? { side, part: ArmPart.Forearm }
                : null;
        const { along, off } = readSegment(shoulder, elbow);
        if (off >= sleeveRadius) return null;
        return {
            side,
            part: along > 0.5 ? ArmPart.Elbow : ArmPart.Shoulder,
        };
    });
}

/** Reads one loop of each gait or the given length of a stroke, and answers
 *  each arm part's deepest pass into each target past his standing idle.
 *  Each loop is read from its start after one loop played to settle the
 *  held pose and the straps, a frame each `frameSeconds`. */
export async function measurePassThrough(
    options: MeasurePassThroughOptions = {},
): Promise<PassThroughRead[]> {
    const keeper = await dressKeeper();
    try {
        return await readPassThrough(keeper, options);
    } finally {
        keeper.body.undress();
        keeper.world.destroy();
    }
}

async function readPassThrough(
    { body, character, world }: Awaited<ReturnType<typeof dressKeeper>>,
    {
        carries = Object.values(Carry),
        cases = gaitCases,
        leanRadians = [0],
        frameSeconds = 1 / 60,
        onFrame,
    }: MeasurePassThroughOptions,
): Promise<PassThroughRead[]> {
    const { vrm } = body;
    const mesh = requireKeeperBodyMesh(vrm.scene);
    const armVertices = readArmVertices(mesh);
    const count = armVertices.length;
    const allTriangles = Uint32Array.from(mesh.geometry.getIndex()!.array);
    const isBody = (vertex: number) => armVertices[vertex] === null;
    const bodyTriangles = allTriangles.filter((_, offset) => {
        const face = offset - (offset % 3);
        return [0, 1, 2].every((corner) => isBody(allTriangles[face + corner]));
    });
    //  The body's faces the cloth ray tries: none weighted most to a hand
    //  or finger bone, since a fingertip past `handRadius` is no arm vertex
    //  and a ray out from the palm met its own fingers at up to 15 cm.
    const isHandSkin = (vertex: number) =>
        /^(Left|Right)Hand/.test(readDominantJoint(mesh, vertex));
    const clothTriangles = bodyTriangles.filter((_, offset) => {
        const face = offset - (offset % 3);
        return [0, 1, 2].every(
            (corner) => !isHandSkin(bodyTriangles[face + corner]),
        );
    });
    //  One arm vertex read in each cell of `probeMetres` at the bind, so a
    //  dense hand is not read more than a sleeve.
    const bind = mesh.geometry.getAttribute("position");
    const taken = new Set<string>();
    const probes: number[] = [];
    armVertices.forEach((arm, vertex) => {
        if (!arm) return;
        const key = [
            arm.side,
            arm.part,
            ...[0, 1, 2].map((axis) =>
                Math.floor(bind.getComponent(vertex, axis) / probeMetres),
            ),
        ].join(" ");
        if (taken.has(key)) return;
        taken.add(key);
        probes.push(vertex);
    });

    const listArmProbes = (carry: Carry) =>
        probes.filter((vertex) => isArmRead(carry, armVertices[vertex]!.side));

    //  The chest socket's frame from the raw chest bone, as
    //  `views/character/humanoidSockets.ts` hangs it: the normalized bone's
    //  frame at rest carried by the raw bone, turned to the character's
    //  front.
    const chestBone = vrm.humanoid.getRawBoneNode("chest")!;
    const normalizedChest = vrm.humanoid.getNormalizedBoneNode("chest")!;
    vrm.scene.updateMatrixWorld(true);
    const chestOffset = new Matrix4()
        .copy(chestBone.matrixWorld)
        .invert()
        .multiply(normalizedChest.matrixWorld)
        .multiply(
            new Matrix4().makeRotationY(
                vrm.meta.metaVersion === "0" ? 0 : Math.PI,
            ),
        );
    const readChest = () =>
        new Matrix4().multiplyMatrices(chestBone.matrixWorld, chestOffset);

    const hold = (
        carry: Carry,
        state: GaitCase["state"],
        pitchDegrees?: number,
    ) => {
        const gun =
            carry === Carry.Empty || carry === Carry.Axe ? null : guns[carry];
        const isAxe = carry === Carry.Axe;
        const value = {
            right: isAxe ? Tool.Axe : (gun?.id ?? null),
            left: null,
        };
        if (character.has(ItemInHandTrait))
            setTraitForTest(character, ItemInHandTrait, value);
        else addTraitForTest(character, ItemInHandTrait, value);
        //  The hatchet hangs from his grip by its hold, its carry the held
        //  pose, as `WoodsmanTool` mounts it.
        body.drawHold(
            Hand.Right,
            isAxe
                ? keeperToolItemHolds[Tool.Axe]
                : gun && {
                      placement: HoldPlacement.Pose,
                      handSockets: readGunSockets(gun.family) ?? undefined,
                      sway: readGunSway(gun.family),
                  },
        );
        const states: readonly string[] = gun?.pose.states ?? [];
        const isRaised = gun !== null && state === "raised";
        setTraitForTest(character, PoseTrait, {
            isRaised,
            isAiming: isRaised,
            //  A pitch leans his chest under the camera's lock, as a page
            //  holds it on him; the trait's default, unlocked, otherwise.
            strafe: pitchDegrees !== undefined,
            aimPitchRadians: ((pitchDegrees ?? 0) * Math.PI) / 180,
            heldPoseState: Math.max(0, states.indexOf(state)),
        });
    };
    //  The gait of `clip` as he walks it at the clip's own planted speed, or
    //  his stand for an idle: what the game lays a held pose over. The clip
    //  played on the full body would push the held pose out by its weight,
    //  and leave his pose state, which the pack's crouched seat follows,
    //  standing. `travel` carries him along it, so his planted
    //  feet stay where they stand.
    const velocity = new Vector3();
    const rootAt = new Vector3();
    const stride = (clip: string) => {
        const speed = readStrideSpeed(clip);
        const isCrouched = clip.startsWith("crouch");
        const { x, z } = readStrideWay(clip);
        velocity.set(x, 0, z).setLength(speed);
        setTraitForTest(character, VelocityTrait, velocity);
        setTraitForTest(character, CharacterTrait, {
            groundSpeed: speed,
            isCrouched,
        });
        setTraitForTest(character, PoseTrait, {
            strafe: true,
            state: speed
                ? isCrouched
                    ? PoseState.CrouchWalk
                    : PoseState.Run
                : isCrouched
                  ? PoseState.CrouchIdle
                  : PoseState.Idle,
        });
    };
    const travel = (seconds: number) => {
        rootAt.addScaledVector(velocity, seconds);
        setTraitForTest(character, TransformTrait, {
            ...character.get(TransformTrait)!,
            position: rootAt.clone(),
        });
    };

    //  The skin's points as posed now, in his axes.
    const posed = new Float32Array(count * 3);
    //  Each vertex's four bones and weights and its bind place, read once,
    //  and skinned on each frame as three's shader skins it: each bone's
    //  matrix over its inverse bind, weighted, under the bind matrix and
    //  the mesh's world matrix.
    const skinBones = Uint16Array.from({ length: count * 4 }, (_, slot) =>
        mesh.geometry
            .getAttribute("skinIndex")
            .getComponent(slot >> 2, slot & 3),
    );
    const skinWeights = Float32Array.from({ length: count * 4 }, (_, slot) =>
        mesh.geometry
            .getAttribute("skinWeight")
            .getComponent(slot >> 2, slot & 3),
    );
    const bindPoints = Float32Array.from({ length: count * 3 }, (_, slot) =>
        mesh.geometry
            .getAttribute("position")
            .getComponent(Math.floor(slot / 3), slot % 3),
    );
    const boneMatrices = new Float32Array(mesh.skeleton.bones.length * 16);
    const boneMatrix = new Matrix4();
    const poseSkin = () => {
        mesh.updateMatrixWorld(true);
        const toWorld = new Matrix4()
            .copy(mesh.matrixWorld)
            .multiply(mesh.bindMatrixInverse);
        mesh.skeleton.bones.forEach((bone, index) =>
            boneMatrix
                .multiplyMatrices(toWorld, bone.matrixWorld)
                .multiply(mesh.skeleton.boneInverses[index])
                .multiply(mesh.bindMatrix)
                .toArray(boneMatrices, index * 16),
        );
        for (let vertex = 0; vertex < count; vertex++) {
            const x = bindPoints[vertex * 3],
                y = bindPoints[vertex * 3 + 1],
                z = bindPoints[vertex * 3 + 2];
            let skinnedX = 0,
                skinnedY = 0,
                skinnedZ = 0;
            for (let slot = vertex * 4; slot < vertex * 4 + 4; slot++) {
                const weight = skinWeights[slot];
                if (weight === 0) continue;
                const matrix = skinBones[slot] * 16;
                const m = boneMatrices;
                skinnedX +=
                    weight *
                    (m[matrix] * x +
                        m[matrix + 4] * y +
                        m[matrix + 8] * z +
                        m[matrix + 12]);
                skinnedY +=
                    weight *
                    (m[matrix + 1] * x +
                        m[matrix + 5] * y +
                        m[matrix + 9] * z +
                        m[matrix + 13]);
                skinnedZ +=
                    weight *
                    (m[matrix + 2] * x +
                        m[matrix + 6] * y +
                        m[matrix + 10] * z +
                        m[matrix + 14]);
            }
            posed[vertex * 3] = skinnedX;
            posed[vertex * 3 + 1] = skinnedY;
            posed[vertex * 3 + 2] = skinnedZ;
        }
    };

    //  The back socket, cast once from his standing idle as the page casts
    //  it at the pack's first ask: from 2 m behind the chest along its own
    //  back to the chest, onto his skin (`hangBackSocket`).
    hold(Carry.Empty, "lowered");
    stride("idle");
    body.step(1, frameSeconds);
    const chest = readChest();
    const chestAt = new Vector3().setFromMatrixPosition(chest);
    const chestTurn = new Quaternion().setFromRotationMatrix(chest);
    const start = new Vector3(0, 0, 2).applyQuaternion(chestTurn).add(chestAt);
    const [hit] = new Raycaster(
        start,
        chestAt.clone().sub(start).normalize(),
        0,
        chestAt.distanceTo(start),
    ).intersectObject(mesh, false);
    if (!hit) throw new Error("No back to hang the pack on.");
    const socketOnChest = new Matrix4().makeTranslation(
        hit.point.clone().applyMatrix4(chest.clone().invert()),
    );

    //  Each pack model in the back socket's axes, and each lantern part in
    //  the hook's, turned half round as `ModelView` turns a model.
    const props: { target: Target; soup: TriangleSoup; isOnBack: boolean }[] =
        [];
    const point = new Vector3();
    for (const [target, names] of Object.entries(packModels) as [
        Target,
        readonly PackModel[],
    ][])
        for (const name of names) {
            const soup = await readModel(name);
            for (let offset = 0; offset < soup.points.length; offset += 3)
                readPackPoint(point.fromArray(soup.points, offset)).toArray(
                    soup.points,
                    offset,
                );
            props.push({ target, soup, isOnBack: true });
        }
    //  The root bends about -x onto a low stone. In his axes the lantern
    //  turns the other way about the hook. Read the deepest of the bends
    //  against each pose without skinning the keeper again.
    const across = new Vector3(1, 0, 0);
    for (const name of lanternModels) {
        const { points, triangles } = await readModel(name);
        for (const lean of leanRadians) {
            const soup = { points: points.slice(), triangles };
            for (let offset = 0; offset < points.length; offset += 3) {
                point.set(
                    -points[offset],
                    points[offset + 1],
                    -points[offset + 2],
                );
                point.applyAxisAngle(across, lean).toArray(soup.points, offset);
            }
            props.push({ target: Target.Lantern, soup, isOnBack: false });
        }
    }
    const propDepths = props.map(({ soup }) => new SoupDepth(soup));

    //  Each gun's drawn parts in its own axes, one point a `probeMetres`
    //  cell, placed each frame on the frame the item stage writes for the
    //  right hand's item: the body's right anchor, the first of the two
    //  anchors `dressBody` hangs under the body with no children
    //  (`views/character/roomPoseStepper.ts`).
    const gunPoints = new Map<Carry, Float32Array>();
    //  Each gun's drawn faces in its own axes, which an arm vertex is read
    //  into on the gun's frame.
    const gunDepthsOf = new Map<
        Carry,
        Awaited<ReturnType<typeof readGunDepth>>
    >();
    for (const [carry, gun] of Object.entries(guns) as [
        Carry,
        (typeof guns)[keyof typeof guns],
    ][]) {
        const cells = new Set<string>();
        const kept: number[] = [];
        for (const part of gun.parts) {
            for (const { at: partPoint } of await readPart(part)) {
                const key = partPoint
                    .toArray()
                    .map((value) => Math.floor(value / probeMetres))
                    .join(" ");
                if (cells.has(key)) continue;
                cells.add(key);
                kept.push(partPoint.x, partPoint.y, partPoint.z);
            }
        }
        gunPoints.set(carry, new Float32Array(kept));
        gunDepthsOf.set(
            carry,
            await readGunDepth(carry as Carry.Revolver | Carry.Rifle),
        );
    }
    gunPoints.set(Carry.Axe, await readToolPoints(toolModels[Tool.Axe]));
    const anchors = vrm.scene.children.filter(
        (child) =>
            child.type === "Group" &&
            !child.matrixAutoUpdate &&
            child.children.length === 0,
    );
    if (anchors.length !== 2)
        throw new Error(
            `Found ${anchors.length} hand anchors under the keeper's body, not 2.`,
        );
    const rightHand = vrm.humanoid.getRawBoneNode("rightHand")!;
    const handAt = new Vector3();
    const anchorAt = new Vector3();
    /** The right hand's item frame: of the two anchors, the one nearer the
     *  right hand, whatever order the body hangs them in. */
    const readRightAnchor = () => {
        rightHand.getWorldPosition(handAt);
        const distance = (anchor: Object3D) => {
            anchor.updateMatrixWorld(true);
            return anchorAt
                .setFromMatrixPosition(anchor.matrixWorld)
                .distanceTo(handAt);
        };
        return distance(anchors[0]) <= distance(anchors[1])
            ? anchors[0]
            : anchors[1];
    };

    const itemFrame = new Matrix4();
    const readItemFrame = (carry: Carry) =>
        carry === Carry.Axe
            ? readAxeFrame(character, itemFrame)
            : readRightAnchor().matrixWorld;

    const leftUpperArm = vrm.humanoid.getRawBoneNode("leftUpperArm")!;
    const rightUpperArm = vrm.humanoid.getRawBoneNode("rightUpperArm")!;
    let strapLift = 0;
    let crouchShare = 0;
    const local = new Vector3();
    /** The pack's frame on the frame posed now, the straps' lift eased
     *  over `seconds` toward the upper arms' rise and the crouch's seat by
     *  his pose, as `Pack` eases both after each pose, and the lantern's
     *  hook in the same axes. */
    const placePack = (seconds: number) => {
        const socket = readChest().multiply(socketOnChest);
        const unsocket = socket.clone().invert();
        const height = (bone: Object3D) =>
            local.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(unsocket)
                .y;
        strapLift = easeStrapLift(
            strapLift,
            readStrapLift(height(leftUpperArm), height(rightUpperArm)),
            seconds,
        );
        crouchShare = stepCrouchShare(
            crouchShare,
            isCrouchedPose(character.get(PoseTrait)),
            seconds,
        );
        const pack = socket.multiply(
            new Matrix4().makeTranslation(
                readCrouchSeat(crouchShare).add(new Vector3(0, strapLift, 0)),
            ),
        );
        return {
            pack,
            unpack: pack.clone().invert(),
            hook: lanternHookSeat.clone().applyMatrix4(pack),
        };
    };

    /** Each probe vertex's depth in each target on the frame posed now. */
    const depths = new Map(
        Object.values(Target).map((target) => [
            target,
            new Float32Array(count),
        ]),
    );
    /** The gun's deepest point in each target on the frame read, and
     *  where it stood. */
    const gunDepths = new Map<Target, { depth: number; point: Vector3 }>();
    let gunPlaced = new Float32Array(0);
    /** Each side, part and target the frame queried, and how many of the
     *  case's frames queried each, so a row the read did not sample on
     *  every frame shows as missing rather than as clear. */
    const queried = new Set<string>();
    const framesQueried = new Map<string, number>();
    /** How many drawn meshes each prop target holds. */
    const meshesOf = new Map<Target, number>();
    for (const { target } of props)
        meshesOf.set(target, (meshesOf.get(target) ?? 0) + 1);
    const queryKeys = new Map(
        [...depths.keys()].map((target) => [
            target,
            new Map(
                probes.map((vertex) => {
                    const { side, part } = armVertices[vertex]!;
                    return [vertex, `${side} ${part} ${target}`];
                }),
            ),
        ]),
    );
    const hipsBone = mesh.skeleton.bones.find((bone) => bone.name === "Hips");
    const wristBones = {
        left: mesh.skeleton.bones.find((bone) => bone.name === "LeftHand"),
        right: mesh.skeleton.bones.find((bone) => bone.name === "RightHand"),
    };
    if (!hipsBone || !wristBones.left || !wristBones.right)
        throw new Error("The keeper's skeleton names no Hips or Hand bones.");
    const middle = new Vector3();
    const wrist = new Vector3();
    const ray = new Ray();
    const corners = [new Vector3(), new Vector3(), new Vector3()];
    const hitAt = new Vector3();
    /** Each side's body faces near its wrist on the frame posed now, by
     *  each centimetre of height a face spans, since a cloth line is
     *  level. */
    const nearWrist = {
        left: new Map<number, number[]>(),
        right: new Map<number, number[]>(),
    };
    const rowOf = (height: number) => Math.floor(height / 0.01);
    /** How far the coat's cloth stands out past the hand vertex at `x, y,
     *  z` on `side`, along a level line out from his middle; 0 where none
     *  does. */
    const readCloth = (side: Side, x: number, y: number, z: number) => {
        ray.direction.set(x - middle.x, 0, z - middle.z);
        if (ray.direction.lengthSq() < 1e-8) return 0;
        ray.direction.normalize();
        ray.origin.set(x, y, z);
        //  The level line's own bounds out to the reach: a face clear of
        //  them, or wholly above or below the line, cannot meet it there.
        const endX = x + ray.direction.x * clothReach,
            endZ = z + ray.direction.z * clothReach;
        const lowX = Math.min(x, endX),
            highX = Math.max(x, endX),
            lowZ = Math.min(z, endZ),
            highZ = Math.max(z, endZ);
        let hit = Infinity;
        for (const face of nearWrist[side].get(rowOf(y)) ?? []) {
            const first = clothTriangles[face] * 3,
                second = clothTriangles[face + 1] * 3,
                third = clothTriangles[face + 2] * 3;
            if (
                Math.min(
                    posed[first + 1],
                    posed[second + 1],
                    posed[third + 1],
                ) > y ||
                Math.max(
                    posed[first + 1],
                    posed[second + 1],
                    posed[third + 1],
                ) < y ||
                Math.min(posed[first], posed[second], posed[third]) > highX ||
                Math.max(posed[first], posed[second], posed[third]) < lowX ||
                Math.min(
                    posed[first + 2],
                    posed[second + 2],
                    posed[third + 2],
                ) > highZ ||
                Math.max(
                    posed[first + 2],
                    posed[second + 2],
                    posed[third + 2],
                ) < lowZ
            )
                continue;
            for (let corner = 0; corner < 3; corner++)
                corners[corner].fromArray(
                    posed,
                    clothTriangles[face + corner] * 3,
                );
            const [a, b, c] = corners;
            //  A face through the hand vertex itself is contact, not
            //  cloth past it: three's ray counts it at 0.
            if (!ray.intersectTriangle(a, b, c, false, hitAt)) continue;
            const along = hitAt.distanceTo(ray.origin);
            if (along > 1e-6) hit = Math.min(hit, along);
        }
        return hit <= clothReach ? hit : 0;
    };
    const readDepths = (seconds: number, carry: Carry = Carry.Empty) => {
        const armProbes = listArmProbes(carry);
        poseSkin();
        const bodyDepth = new SoupDepth({
            points: posed,
            triangles: bodyTriangles,
        });
        hipsBone.getWorldPosition(middle);
        for (const side of ["left", "right"] as const) {
            wristBones[side]!.getWorldPosition(wrist);
            const rows = nearWrist[side];
            rows.clear();
            //  A face is tried where its bounds meet the box round the
            //  wrist, whichever of its corners lies in it.
            const centre = [wrist.x, wrist.y, wrist.z];
            for (let face = 0; face < clothTriangles.length; face += 3) {
                const first = clothTriangles[face] * 3;
                const second = clothTriangles[face + 1] * 3;
                const third = clothTriangles[face + 2] * 3;
                let meets = true;
                for (let axis = 0; axis < 3 && meets; axis++) {
                    const a = posed[first + axis];
                    const b = posed[second + axis];
                    const c = posed[third + axis];
                    meets =
                        Math.min(a, b, c) < centre[axis] + clothSearch &&
                        Math.max(a, b, c) > centre[axis] - clothSearch;
                }
                if (!meets) continue;
                const a = posed[first + 1];
                const b = posed[second + 1];
                const c = posed[third + 1];
                const top = rowOf(Math.max(a, b, c));
                for (let row = rowOf(Math.min(a, b, c)); row <= top; row++) {
                    const faces = rows.get(row);
                    if (faces) faces.push(face);
                    else rows.set(row, [face]);
                }
            }
        }
        const { unpack, hook } = placePack(seconds);
        for (const list of depths.values()) list.fill(0);
        for (const vertex of armProbes) {
            const [x, y, z] = posed.subarray(vertex * 3, vertex * 3 + 3);
            const arm = armVertices[vertex]!;
            if (arm.part === ArmPart.Hand) {
                depths.get(Target.Body)![vertex] = Math.max(
                    bodyDepth.readDepth(x, y, z),
                    readCloth(arm.side, x, y, z),
                );
                queried.add(`${queryKeys.get(Target.Body)!.get(vertex)!}#body`);
            } else if (arm.part !== ArmPart.Shoulder) {
                depths.get(Target.Body)![vertex] = bodyDepth.readDepth(x, y, z);
                queried.add(`${queryKeys.get(Target.Body)!.get(vertex)!}#body`);
            }
            local.set(x, y, z).applyMatrix4(unpack);
            props.forEach(({ target, isOnBack }, index) => {
                const depth = isOnBack
                    ? propDepths[index].readDepth(local.x, local.y, local.z)
                    : propDepths[index].readDepth(
                          x - hook.x,
                          y - hook.y,
                          z - hook.z,
                      );
                const list = depths.get(target)!;
                list[vertex] = Math.max(list[vertex], depth);
                queried.add(`${queryKeys.get(target)!.get(vertex)!}#${index}`);
            });
        }
        gunDepths.clear();
        gunPlaced = new Float32Array(0);
        const gun = gunPoints.get(carry);
        if (!gun) return;
        const itemFrame = readItemFrame(carry);
        //  Each arm vertex in the gun's own axes, read into its faces.
        const gunDepth = gunDepthsOf.get(carry);
        if (gunDepth) {
            const intoGun = itemFrame.clone().invert();
            const list = depths.get(Target.Gun)!;
            for (const vertex of armProbes) {
                local.fromArray(posed, vertex * 3).applyMatrix4(intoGun);
                list[vertex] = gunDepth(local.x, local.y, local.z);
                queried.add(`${queryKeys.get(Target.Gun)!.get(vertex)!}#gun`);
            }
        }
        gunPlaced = new Float32Array(gun.length);
        for (let offset = 0; offset < gun.length; offset += 3) {
            const placed = new Vector3()
                .fromArray(gun, offset)
                .applyMatrix4(itemFrame);
            placed.toArray(gunPlaced, offset);
            local.copy(placed).applyMatrix4(unpack);
            //  Only a depth past the target's deepest so far changes it.
            const over = (target: Target) => gunDepths.get(target)?.depth;
            const reads: [Target, number][] = [
                [
                    Target.Body,
                    bodyDepth.readDepth(
                        placed.x,
                        placed.y,
                        placed.z,
                        over(Target.Body),
                    ),
                ],
                ...props.map(
                    ({ target, isOnBack }, index): [Target, number] => [
                        target,
                        isOnBack
                            ? propDepths[index].readDepth(
                                  local.x,
                                  local.y,
                                  local.z,
                                  over(target),
                              )
                            : propDepths[index].readDepth(
                                  placed.x - hook.x,
                                  placed.y - hook.y,
                                  placed.z - hook.z,
                                  over(target),
                              ),
                    ],
                ),
            ];
            for (const [slot, [target, depth]] of reads.entries()) {
                queried.add(
                    `right ${readItemPart(carry)} ${target}#${slot === 0 ? "body" : slot - 1}`,
                );
                if (depth > (gunDepths.get(target)?.depth ?? 0))
                    gunDepths.set(target, { depth, point: placed });
            }
        }
    };

    //  His standing idle's own depths, each vertex's baseline, half a
    //  second in.
    for (let frame = 0; frame < 30; frame++) {
        body.step(1, 1 / 60);
        placePack(1 / 60);
    }
    readDepths(1 / 60);
    const rest = new Map(
        [...depths].map(([target, list]) => [target, list.slice()]),
    );

    const reads: PassThroughRead[] = [];
    for (const carry of carries)
        for (const { clip, state, pitchDegrees, strokeSeconds } of cases) {
            const loop = body.clips.get(clip)?.duration;
            if (!loop) throw new Error(`The keeper loads no clip ${clip}.`);
            const armProbes = listArmProbes(carry);
            hold(carry, state, pitchDegrees);
            stride(clip);
            //  His speed, his stance and the held pose settle.
            for (let frame = 0; frame < 180; frame++) {
                travel(1 / 60);
                body.step(1, 1 / 60);
                placePack(1 / 60);
            }
            //  A pitch reaches the body about 7.5 s after the record
            //  changes (test/woodsman/idleArms.test.ts): ten seconds more.
            if (pitchDegrees !== undefined)
                for (let frame = 0; frame < 600; frame++) {
                    travel(1 / 60);
                    body.step(1, 1 / 60);
                    placePack(1 / 60);
                }
            const frames = Math.round((strokeSeconds ?? loop) / frameSeconds);
            for (let frame = 0; frame < frames; frame++) {
                travel(frameSeconds);
                body.step(1, frameSeconds);
                placePack(frameSeconds);
            }
            //  A stroke plays over the settled stance, once from the top.
            if (strokeSeconds !== undefined)
                playClip(requireAuthority(world), character, clip, {
                    slot: ClipSlot.FullBody,
                    fadeSeconds: 0,
                });
            framesQueried.clear();
            const deepest = new Map<string, PassThroughRead>();
            for (let frame = 0; frame < frames; frame++) {
                travel(frameSeconds);
                body.step(1, frameSeconds);
                queried.clear();
                readDepths(frameSeconds, carry);
                for (const key of queried)
                    framesQueried.set(key, (framesQueried.get(key) ?? 0) + 1);
                //  A hand against his body reads whole, the rest's own
                //  depth included.
                const pastRest = (target: Target, vertex: number) =>
                    target === Target.Body &&
                    armVertices[vertex]?.part === ArmPart.Hand
                        ? depths.get(target)![vertex]
                        : depths.get(target)![vertex] -
                          rest.get(target)![vertex];
                for (const vertex of armProbes) {
                    const { side, part } = armVertices[vertex]!;
                    for (const target of depths.keys()) {
                        const depth = pastRest(target, vertex);
                        if (depth <= 0) continue;
                        const key = `${side} ${part} ${target}`;
                        let read = deepest.get(key);
                        if (!read) {
                            read = {
                                clip,
                                carry,
                                side,
                                part,
                                target,
                                depth: 0,
                                seconds: 0,
                                point: [0, 0, 0],
                                framesIn: 0,
                                frames,
                            };
                            deepest.set(key, read);
                        }
                        if (depth > read.depth) {
                            read.depth = depth;
                            read.seconds = frame * frameSeconds;
                            read.point = point
                                .fromArray(posed, vertex * 3)
                                .sub(rootAt)
                                .toArray();
                        }
                    }
                }
                //  The held item has no rest of its own: none stands in the
                //  idle.
                const itemPart = readItemPart(carry);
                for (const [target, { depth, point: at }] of gunDepths) {
                    const key = `right ${itemPart} ${target}`;
                    const read = deepest.get(key) ?? {
                        clip,
                        carry,
                        side: "right" as const,
                        part: itemPart,
                        target,
                        depth: 0,
                        seconds: 0,
                        point: [0, 0, 0] as [number, number, number],
                        framesIn: 0,
                        frames,
                    };
                    deepest.set(key, read);
                    if (depth > countedDepth) read.framesIn += 1;
                    if (depth > read.depth) {
                        read.depth = depth;
                        read.seconds = frame * frameSeconds;
                        read.point = at.sub(rootAt).toArray();
                    }
                }
                //  A frame counts once a part, at its deepest vertex.
                const counted = new Set<string>();
                for (const vertex of armProbes) {
                    const { side, part } = armVertices[vertex]!;
                    for (const target of depths.keys())
                        if (pastRest(target, vertex) > countedDepth)
                            counted.add(`${side} ${part} ${target}`);
                }
                for (const key of counted) deepest.get(key)!.framesIn += 1;
                if (onFrame) {
                    const { pack, hook } = placePack(0);
                    onFrame({
                        clip,
                        carry,
                        frame,
                        skin: { points: posed, triangles: allTriangles },
                        isArm: (vertex) => !isBody(vertex),
                        isIn: (vertex) =>
                            [...depths.keys()].some(
                                (target) =>
                                    pastRest(target, vertex) > countedDepth,
                            ),
                        props: props.map(({ target, soup, isOnBack }) => {
                            const points = soup.points.slice();
                            for (
                                let offset = 0;
                                offset < points.length;
                                offset += 3
                            ) {
                                point.fromArray(points, offset);
                                if (isOnBack) point.applyMatrix4(pack);
                                else point.add(hook);
                                point.toArray(points, offset);
                            }
                            return {
                                target,
                                soup: { points, triangles: soup.triangles },
                            };
                        }),
                        gun: gunPlaced,
                    });
                }
            }
            //  A row for every part and target every frame queried, 0
            //  where it stays clear; one any frame skipped is left out, so
            //  it shows as missing.
            //  A row is whole where each mesh of its target, the body or
            //  every prop under it, was queried on every frame.
            const whole = new Map<string, boolean>();
            for (const [meshKey, count] of framesQueried) {
                const key = meshKey.slice(0, meshKey.lastIndexOf("#"));
                const target = key.slice(key.lastIndexOf(" ") + 1) as Target;
                const meshes =
                    target === Target.Body || target === Target.Gun
                        ? 1
                        : (meshesOf.get(target) ?? 0);
                const seen = [...framesQueried].filter(
                    ([other, times]) =>
                        other.startsWith(`${key}#`) && times === frames,
                ).length;
                whole.set(key, count === frames && seen === meshes);
            }
            for (const [key, isWhole] of whole) {
                if (!isWhole) deepest.delete(key);
                if (!isWhole || deepest.has(key)) continue;
                const [side, part, target] = key.split(" ") as [
                    "left" | "right",
                    ArmPart,
                    Target,
                ];
                deepest.set(key, {
                    clip,
                    carry,
                    side,
                    part,
                    target,
                    depth: 0,
                    seconds: 0,
                    point: [0, 0, 0],
                    framesIn: 0,
                    frames,
                });
            }
            for (const read of deepest.values())
                reads.push(
                    pitchDegrees === undefined
                        ? read
                        : { ...read, pitchDegrees },
                );
        }
    return reads;
}
