import {
    ClipSlot,
    UpperBodyClipTrait,
    createClipSlotPlay,
    createLocomotionPose,
    type DrawnBoneReader,
    type Entity,
    type DrawnAnimation,
    ModelTrait,
    readField,
} from "@spawnite/engine";
import {
    Matrix4,
    Quaternion,
    type SkinnedMesh,
    Vector3,
    type Object3D,
} from "three";
import { isFlameBiter, ShadeTrait } from "../night/shades";
import {
    ashenModelName,
    runnerModelName,
    throwerModelName,
} from "../weapons/ashenNames";
import { type BakedKind, runnerKind } from "./kinds";
import {
    bakeFramesPerSecond,
    type BakedClip,
    type ShadeBake,
} from "./shadeBake";

//  The common Ashen and the thrower as the herd draws them from the room's
//  records, at the clip and the moment the engine judges a shot against:
//  each one's loops and its one-shot play, read through the engine's
//  clock, of which the herd's shader draws the two heaviest; and its bones
//  as drawn, read back from the bake for the hit zones probe.

/** The two clips a body is drawn at and the share of the second, as the
 *  herd's records hold them. */
export interface AshenDraw {
    clip: string;
    clipSeconds: number;
    fading: string;
    fadingSeconds: number;
    /** The share of `fading` in the drawn body, 0 to 1. */
    fade: number;
}

/** The models whose wearers the herd draws from their records. */
const recordedModels: ReadonlySet<string> = new Set([
    ashenModelName,
    throwerModelName,
    runnerModelName,
]);

/** The herd that draws `entity`: the runner's for a creature wearing the
 *  runner's model, else its kind's; none for what is no creature. */
export function readBakedKind(entity: Entity): BakedKind | undefined {
    const kind = entity.get(ShadeTrait)?.kind;
    if (readField(entity, ModelTrait, "name") === runnerModelName)
        return runnerKind;
    return kind;
}

/** Whether `entity` is a common Ashen, a runner or a thrower wearing its
 *  model, which the herd draws from its records. */
export function isAshenModelled(entity: Entity) {
    return (
        entity.isAlive() &&
        recordedModels.has(readField(entity, ModelTrait, "name") ?? "")
    );
}

const pose = createLocomotionPose();
const played = createClipSlotPlay();
const upper = createClipSlotPlay();
const upperSlot = { slot: ClipSlot.UpperBody };

/** Writes into `into` the two heaviest of what `entity` plays as this page
 *  draws it: its loops, under its one-shot play by the play's weight; and
 *  returns false where it has no record yet, for the herd's own clock.
 *  `limp` swings a loop's moment either way through its cycle at the same
 *  pace, as a failing creature limps, by up to that share of its rate. */
export function readAshenDraw(
    animation: DrawnAnimation,
    entity: Entity,
    { bake, limp, into }: { bake: ShadeBake; limp: number; into: AshenDraw },
): boolean {
    if (!animation.readLocomotion(entity, pose)) return false;
    const play = animation.readPlay(entity, played);
    const under = play ? 1 - play.weight : 1;
    let first = play ? play.weight : 0;
    let second = 0;
    into.clip = play ? play.clip : "";
    into.clipSeconds = play ? play.timeSeconds : 0;
    into.fading = "";
    into.fadingSeconds = 0;
    for (let index = 0; index < pose.count; index++) {
        const clip = pose.clips[index];
        const weight = pose.weights[index] * under;
        const seconds = readLimped(bake, clip, pose.seconds[index], limp);
        if (weight > first) {
            second = first;
            into.fading = into.clip;
            into.fadingSeconds = into.clipSeconds;
            first = weight;
            into.clip = clip;
            into.clipSeconds = seconds;
        } else if (weight > second) {
            second = weight;
            into.fading = clip;
            into.fadingSeconds = seconds;
        }
    }
    if (!(into.clip in bake.clips)) return false;
    if (!(into.fading in bake.clips) || second <= 0) {
        into.fading = into.clip;
        into.fadingSeconds = into.clipSeconds;
        second = 0;
    }
    into.fade = second / (first + second);
    //  The room and the page sample the same upper play at the same
    //  moment. The herd's two rows carry the gait under it, or the
    //  fade between the unstruck and the recoiling gait at either end.
    if (entity.has(UpperBodyClipTrait)) {
        const hit = animation.readPlay(entity, upper, upperSlot);
        if (hit && !isFlameBiter(entity))
            layRecoil(bake, into, hit.clip, hit.timeSeconds, hit.weight);
    }
    return true;
}

/** A row of the gait under a frame of the upper-body clip. Its frames
 *  span a single stride, so wrap the locomotion clock before drawing
 *  them as a one-shot span. */
function layRecoil(
    bake: ShadeBake,
    into: AshenDraw,
    clip: string,
    seconds: number,
    weight: number,
) {
    const gait = bake.clips[into.clip];
    const rows = gait.recoils?.[clip];
    //  A full-body play such as the bite can take either row while
    //  it fades in. Leave it and its weight in place, and lay the
    //  recoil on the share still walking.
    const other = bake.clips[into.fading];
    const otherRows = other.recoils?.[clip];
    if (!rows) {
        if (otherRows && into.fade > 0) {
            into.fading =
                otherRows[
                    Math.min(
                        otherRows.length - 1,
                        Math.round(seconds * bakeFramesPerSecond),
                    )
                ];
            into.fadingSeconds = strideTime(
                other,
                into.fadingSeconds,
                bake.clips[into.fading],
            );
        }
        return;
    }
    const sample = Math.min(rows.length - 1, seconds * bakeFramesPerSecond);
    let frame = Math.round(sample);
    if (weight < 1 && otherRows) {
        into.fading = into.clip;
        into.fadingSeconds = into.clipSeconds;
        into.fade = 1 - weight;
    } else if (into.fade > 0) {
        const row = otherRows?.[frame];
        if (row) {
            into.fading = row;
            into.fadingSeconds = strideTime(
                other,
                into.fadingSeconds,
                bake.clips[row],
            );
        }
    } else {
        //  With one steady gait both rows are free to interpolate the
        //  recoil too. Both keep the same phase of the stride.
        frame = Math.floor(sample);
        into.fading = rows[Math.ceil(sample)];
        into.fadingSeconds = strideTime(
            gait,
            into.clipSeconds,
            bake.clips[into.fading],
        );
        into.fade = sample - frame;
    }
    into.clip = rows[frame];
    into.clipSeconds = strideTime(
        gait,
        into.clipSeconds,
        bake.clips[into.clip],
    );
}

function strideTime(base: BakedClip, at: number, row: BakedClip) {
    return ((at % base.seconds) / base.seconds) * row.seconds;
}

/** `seconds` into a loop `clip` as a limp of `limp` draws it: its rate
 *  swung by that share through each cycle, the same pace on average. */
function readLimped(
    bake: ShadeBake,
    clip: string,
    seconds: number,
    limp: number,
) {
    const length = bake.clips[clip]?.seconds ?? 0;
    if (limp <= 0 || length <= 0) return seconds;
    const turn = (2 * Math.PI) / length;
    return seconds - (limp / turn) * Math.sin(turn * seconds);
}

/** Each bone of a baked body by name, and its bind pose in the bind
 *  space, so a baked row, which carries a vertex from the bind space,
 *  carries the bone too. */
export interface BakedBones {
    indices: Map<string, number>;
    binds: Matrix4[];
}

/** The bones of the skinned mesh named `core` in `scene`, the mesh the
 *  bake reads its skeleton from. */
export function findBakedBones(scene: Object3D, core: string): BakedBones {
    let mesh: SkinnedMesh | undefined;
    scene.traverse((object) => {
        if ((object as SkinnedMesh).isSkinnedMesh && object.name === core)
            mesh = object as SkinnedMesh;
    });
    const indices = new Map<string, number>();
    const binds: Matrix4[] = [];
    if (!mesh) return { indices, binds };
    const unbind = mesh.bindMatrix.clone().invert();
    mesh.skeleton.bones.forEach((bone, index) => {
        indices.set(bone.name, index);
        binds.push(
            unbind
                .clone()
                .multiply(mesh!.skeleton.boneInverses[index].clone().invert()),
        );
    });
    return { indices, binds };
}

/** The rows a body is drawn from, as the herd hands its shader them:
 *  each clip's two rows and the share between them, and the fade. */
export interface DrawnRows {
    clip: Float32Array;
    fading: Float32Array;
}

const blended = new Matrix4();
const placed = new Matrix4();
const scale = new Vector3();

/** One drawn body as the bone read reads it: its bake and bones, the rows
 *  the herd hands its shader, and its flinch off its feet in its own
 *  frame. */
export interface DrawnBody {
    bake: ShadeBake;
    bones: BakedBones;
    rows: DrawnRows;
    offX: number;
    offZ: number;
}

/** Writes into `position` and `rotation` where the shader draws `bone`
 *  of `body`, in the body's own frame, its flinch included, as
 *  `DrawnBoneReader` reads it; false for a bone the bake does not carry. */
export function readDrawnBone(
    { bake, bones, rows, offX, offZ }: DrawnBody,
    {
        bone,
        position,
        rotation,
    }: { bone: string; position: Vector3; rotation: Quaternion },
): boolean {
    const index = bones.indices.get(bone);
    if (index === undefined) return false;
    const { matrices, boneCount } = bake;
    const width = boneCount * 3 * 4;
    const { clip, fading } = rows;
    const e = blended.elements;
    for (let k = 0; k < 3; k++)
        for (let c = 0; c < 4; c++) {
            const read = (row: number) =>
                matrices[row * width + (index * 3 + k) * 4 + c];
            const a = read(clip[0]) + (read(clip[1]) - read(clip[0])) * clip[2];
            const b =
                read(fading[0]) +
                (read(fading[1]) - read(fading[0])) * fading[2];
            //  Column-major: row k, column c.
            e[c * 4 + k] = a + (b - a) * clip[3];
        }
    e[3] = e[7] = e[11] = 0;
    e[15] = 1;
    placed.multiplyMatrices(blended, bones.binds[index]);
    placed.decompose(position, rotation, scale);
    position.multiplyScalar(bake.drawScale);
    position.x += offX;
    position.z += offZ;
    return true;
}

/** A reader of the drawn bones of `body`, for `probeHitZones`: the body
 *  is written over for each creature before the reader is handed. */
export function createDrawnBoneReader(body: DrawnBody): DrawnBoneReader {
    const read = {
        bone: "",
        position: new Vector3(),
        rotation: new Quaternion(),
    };
    return (bone, position, rotation) => {
        read.bone = bone;
        read.position = position;
        read.rotation = rotation;
        return readDrawnBone(body, read);
    };
}
