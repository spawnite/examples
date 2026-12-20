import {
    addTrait,
    ChaseMode,
    ChaseTrait,
    findDrawnTarget,
    setTrait,
    spawn,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type ShotTest,
    type World,
} from "@spawnite/engine/core";
import {
    type Group,
    type InstancedBufferGeometry,
    type Mesh,
    Quaternion,
    Ray,
    type SkinnedMesh,
    Vector3,
} from "three";
import type { ShadeBake, SkinnedPoint } from "../../src/creatures/shadeBake";
import type { BakedKind } from "../../src/creatures/kinds";
import { shadeRecords } from "../../src/creatures/shadeMaterials";

//  Shots at a creature where its herd draws it, for the tests that judge a
//  kind on the engine's read: a point the bake carries on the skin, read
//  from the rows the herd hands its shader, and a frontal shot at it.

/** A drawn creature as the shots read it: its kind's herd's scene, the
 *  page's copy of it, and the page and the shooter there. */
export interface DrawnCreature {
    kind: BakedKind;
    bake: ShadeBake;
    scene: Group;
    drawn: Entity;
    page: World;
    shooter: Entity;
}

/** A point `offset` metres off a bone's origin in the bone's own frame,
 *  as a zone's line stands it, carried on the skin of the mesh named
 *  `core` in `scene`, wholly by that bone: its origin where no offset is
 *  given. */
export function findBonePoint(
    scene: Group,
    core: string,
    bone: string,
    offset: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 },
): SkinnedPoint {
    let mesh: SkinnedMesh | undefined;
    scene.traverse((object) => {
        if (object.name === core) mesh = object as SkinnedMesh;
    });
    if (!mesh) throw new Error(`No skinned mesh named ${core}.`);
    const bones = mesh.skeleton.bones;
    const index = bones.findIndex(({ name }) => name === bone);
    if (index < 0) throw new Error(`${core} has no bone named ${bone}.`);
    return {
        bones: [index, 0, 0, 0],
        weights: [1, 0, 0, 0],
        bind: new Vector3(offset.x, offset.y, offset.z).applyMatrix4(
            mesh.bindMatrix
                .clone()
                .invert()
                .multiply(mesh.skeleton.boneInverses[index].clone().invert()),
        ),
    };
}

/** One record of the first creature `kind`'s herd draws. */
export function readRecord(scene: Group, kind: BakedKind, name: string) {
    const mesh = scene.getObjectByName(`${kind} core`) as Mesh;
    const record = (mesh.geometry as InstancedBufferGeometry).getAttribute(
        name,
    );
    return [record.getX(0), record.getY(0), record.getZ(0), record.getW(0)];
}

/** The two rows and the share between them of a clip record, as the
 *  shader reads them (`src/creatures/shadeMaterials.ts`). */
function readRows([first, frames, frame]: number[]) {
    const isLooped = frames > 0;
    const last = Math.abs(frames) - 1;
    const at = isLooped
        ? ((frame % last) + last) % last
        : Math.min(Math.max(frame, 0), last);
    const whole = Math.floor(at);
    const next = isLooped ? (whole + 1) % last : Math.min(whole + 1, last);
    return { from: first + whole, to: first + next, share: at - whole };
}

/** A creature's feet and its turn, as its transform or the drawn pose
 *  holds them. */
interface DrawnRoot {
    position: { x: number; y: number; z: number };
    rotation: { x: number; y: number; z: number; w: number };
}

/** Where the herd draws `point` this frame, in the world, from the
 *  records it hands its shader: carried on the skin in the body's own
 *  frame at the bake's draw scale, then stood at `root`, where the page
 *  holds the creature unless given, off it by the place record, which a test renderer's frames
 *  leave at the flinch, since they run no draw of the stream's
 *  transforms. */
export function readDrawnPoint(
    { kind, bake, scene, drawn }: DrawnCreature,
    point: SkinnedPoint,
    root: DrawnRoot = drawn.get(TransformTrait)!,
) {
    const clip = readRecord(scene, kind, shadeRecords.clip);
    const a = readRows(clip);
    const b = readRows(readRecord(scene, kind, shadeRecords.fading));
    const [offX, offY, offZ] = readRecord(scene, kind, shadeRecords.place);
    const width = bake.boneCount * 12;
    const local = new Vector3();
    for (let lane = 0; lane < 4; lane++) {
        const weight = point.weights[lane];
        if (weight <= 0) continue;
        const bone = point.bones[lane];
        const out = [0, 0, 0];
        for (let k = 0; k < 3; k++)
            for (let c = 0; c < 4; c++) {
                const read = (row: number) =>
                    bake.matrices[row * width + (bone * 3 + k) * 4 + c];
                const from =
                    read(a.from) + (read(a.to) - read(a.from)) * a.share;
                const to = read(b.from) + (read(b.to) - read(b.from)) * b.share;
                const bind = [point.bind.x, point.bind.y, point.bind.z, 1][c];
                out[k] += (from + (to - from) * clip[3]) * bind;
            }
        local.x += out[0] * weight;
        local.y += out[1] * weight;
        local.z += out[2] * weight;
    }
    local.multiplyScalar(bake.drawScale);
    const { position, rotation } = root;
    const turn = new Quaternion(rotation.x, rotation.y, rotation.z, rotation.w);
    const off = new Vector3(offX, offY, offZ);
    return {
        local: local.clone(),
        off,
        point: local
            .applyQuaternion(turn)
            .add(new Vector3(position.x, position.y, position.z))
            .add(off),
        front: new Vector3(0, 0, -1).applyQuaternion(turn),
    };
}

/** The name of the clip a clip record's first row starts, or undefined. */
export const nameClip = (bake: ShadeBake, first: number) =>
    Object.entries(bake.clips).find(
        ([, baked]) => baked.firstRow === first,
    )?.[0];

/** The clips the herd draws this frame, `clip@frame/fading*fade`. */
export function describeClips(creature: DrawnCreature) {
    const { scene, kind, bake } = creature;
    const [row, , frame, fade] = readRecord(scene, kind, shadeRecords.clip);
    const [fadingRow] = readRecord(scene, kind, shadeRecords.fading);
    return `${nameClip(bake, row)}@${frame.toFixed(1)}/${nameClip(bake, fadingRow)}*${fade.toFixed(2)}`;
}

/** The zone a shot from 3 m before the drawn body, level and along its
 *  front, meets at the drawn point: the zone's name, "body" for none, or
 *  "miss". Shot twice: first from where the page holds the creature,
 *  which the search answers with where it draws it, the moment a shot is
 *  judged at; then from there. */
export function shootFrontally(
    { page, shooter, drawn }: DrawnCreature,
    aim: ReturnType<typeof readDrawnPoint>,
) {
    const shoot = (point: Vector3, front: Vector3) => {
        const test: ShotTest = {
            ray: new Ray(
                point.clone().addScaledVector(front, 3),
                front.clone().negate(),
            ),
            range: 10,
            feet: new Vector3(),
            body: { radius: 0, height: 0 },
        };
        const { target, zone } = findDrawnTarget(page, { test, shooter });
        return { target, zone, test };
    };
    const first = shoot(aim.point, aim.front);
    if (first.target !== drawn)
        return first.target ? (first.zone?.name ?? "body") : "miss";
    const turn = first.test.facing ?? new Quaternion();
    const point = aim.local
        .clone()
        .applyQuaternion(turn)
        .add(first.test.feet)
        .add(aim.off);
    const { target, zone } = shoot(
        point,
        new Vector3(0, 0, -1).applyQuaternion(turn),
    );
    return target ? (zone?.name ?? "body") : "miss";
}

/** A chase of `creature` ahead at `speed` metres a second, toward a mark
 *  far along its front, as the night moves its creatures: its speed held
 *  each tick. */
export const walking =
    (creature: Entity, speed: number) => (step: AuthoritativeStep) => {
        if (creature.has(ChaseTrait)) {
            setTrait(step, creature, ChaseTrait, { speed });
            return;
        }
        const { position, rotation } = creature.get(TransformTrait)!;
        const front = new Vector3(0, 0, -500).applyQuaternion(
            new Quaternion(rotation.x, rotation.y, rotation.z, rotation.w),
        );
        const mark = spawn(step, {
            position: [position.x + front.x, position.y, position.z + front.z],
            traits: [],
        });
        addTrait(step, creature, ChaseTrait, {
            speed,
            reach: 0.5,
            target: mark,
            mode: ChaseMode.Direct,
        });
    };
