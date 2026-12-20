import {
    AnimationMixer,
    type AnimationClip,
    type BufferGeometry,
    DataTexture,
    FloatType,
    Matrix4,
    NearestFilter,
    type Object3D,
    RGBAFormat,
    type MeshStandardMaterial,
    type SkinnedMesh,
    type Texture,
    Vector3,
} from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { AshenClip, ashenFile, type CreatureFile } from "./kinds";

//  A creature's clips baked once, on load, into a texture of bone
//  matrices: each row one frame of one clip, each bone three texels, the
//  rows of its matrix from the mesh's bind space to the creature's own
//  space, facing -z. Every kind's file bakes the same way.
//  A vertex shader skins every shade of a crowd from it in one instanced
//  draw, since three skins no instanced mesh. Unity's GPU crowds and
//  Babylon's baked texture animations bake the same way; Babylon blends no
//  two clips, and this one blends two, so a change of clip cross-fades.
//  ponytail: the engine's skinned batch replaces this baker after launch.

/** Frames a second each clip is baked at; a shader blends between two. */
export const bakeFramesPerSecond = 30;

/** Where one clip's frames lie in the texture. */
export interface BakedClip {
    /** For a common, the same gait under each frame of each hit. */
    recoils?: Record<string, string[]>;
    firstRow: number;
    frames: number;
    seconds: number;
}

/** The frame of `baked` that `seconds` of it stands on, between rows.
 *  A looped clip's rows span its own length, which its baked frames round,
 *  so its pose wraps as its time does and a step on its time lands on its
 *  foot cycle after cycle. */
export function readBakedFrame(
    baked: BakedClip,
    isLooped: boolean,
    seconds: number,
): number {
    return isLooped
        ? (seconds * (baked.frames - 1)) / baked.seconds
        : seconds * bakeFramesPerSecond;
}

/** A point the bake carries on the skin, such as the eyes: the bones and
 *  weights of the nearest vertex of the body, and the point in the bind
 *  space they move. */
export interface SkinnedPoint {
    bones: [number, number, number, number];
    weights: [number, number, number, number];
    bind: Vector3;
}

/** A creature, baked. */
export interface ShadeBake<Clip extends string = string> {
    texture: DataTexture;
    /** The texture's data, three rows of four floats a bone a frame, which
     *  the page reads for the eyes and the spark. */
    matrices: Float32Array;
    boneCount: number;
    clips: Record<Clip, BakedClip>;
    core: BufferGeometry;
    coreFar: BufferGeometry;
    /** Its smoke cards, or its core again for a kind that draws none. */
    smoke: BufferGeometry;
    /** The core's colour map, for a skin that burns one, or null. */
    map: Texture | null;
    /** The eyes' middle, carried on the body. */
    eyes: SkinnedPoint;
    /** The spark's apertures, where its light shows through the chest:
     *  the front and each flank, or each of the breaker's cracks, carried
     *  on the body, for its halo; none on a kind that carries no spark. */
    apertures: SkinnedPoint[];
    /** The throwing hand's palm, carried on the body, or null for a kind
     *  that names none. */
    palm: SkinnedPoint | null;
    /** Its upper back, which its trail streams from, carried on the body,
     *  or null for a kind that trails none. */
    trail: SkinnedPoint | null;
    /** The chest's glow, carried on the body, or null for a kind whose
     *  light stays on its body. */
    glow: SkinnedPoint | null;
    /** Its eyes' sockets, carried on the body, or none for a kind whose
     *  file names none. */
    sockets: SkinnedPoint[];
    /** The scale the body is drawn at about its feet, its file's, which
     *  the points carried on it ride. */
    drawScale: number;
}

/** The model faces +z as Blender wrote it; the engine's forward is -z. */
const turn = new Matrix4().makeRotationY(Math.PI);

/** Bakes `animations` on `scene`, `spec`'s file as loaded, onto a copy of
 *  its skeleton, so the cached scene is left as it was. */
export function bakeShade<Clip extends string>(
    scene: Object3D,
    animations: readonly AnimationClip[],
    spec: CreatureFile<Clip>,
): ShadeBake<Clip> {
    const rebuild = `build the file again with games/last-light/${spec.script}`;
    const file = spec.file.split("/").pop();
    const root = clone(scene);
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    root.scale.set(1, 1, 1);
    root.updateMatrixWorld(true);
    const meshes = new Map<string, SkinnedMesh>();
    root.traverse((object) => {
        if ((object as SkinnedMesh).isSkinnedMesh)
            meshes.set(object.name, object as SkinnedMesh);
    });
    const core = requireMesh(meshes, `${spec.prefix}Core`, file, rebuild);
    const coreFar = requireMesh(meshes, `${spec.prefix}CoreFar`, file, rebuild);
    const smoke =
        spec.hasSmoke === false
            ? core
            : requireMesh(meshes, `${spec.prefix}Smoke`, file, rebuild);
    const { skeleton } = core;
    for (const other of [coreFar, smoke])
        if (other.skeleton.bones.length !== skeleton.bones.length)
            throw new Error(
                `${file}'s ${other.name} binds ${other.skeleton.bones.length} bones, its core ${skeleton.bones.length}: ${rebuild}.`,
            );
    const boneCount = skeleton.bones.length;
    const clips = {} as Record<Clip, BakedClip>;
    let rows = 0;
    for (const name of spec.clips) {
        const clip = animations.find((each) => each.name === name);
        if (!clip) throw new Error(`${file} has no ${name} clip: ${rebuild}.`);
        const frames = Math.max(
            2,
            Math.round(clip.duration * bakeFramesPerSecond) + 1,
        );
        clips[name] = { firstRow: rows, frames, seconds: clip.duration };
        rows += frames;
    }
    const firstRecoil = rows;
    if (spec.file === ashenFile.file) rows = addRecoilRows(clips, rows);
    const width = boneCount * 3;
    const matrices = new Float32Array(width * rows * 4);
    const mixer = new AnimationMixer(root);
    //  From the bind space to the creature's own: three's skinning, with
    //  the mesh's place and the turn to -z folded in.
    const toShade = new Matrix4();
    const bone = new Matrix4();
    for (const name of spec.clips) {
        const clip = animations.find((each) => each.name === name);
        if (!clip) continue;
        const baked = clips[name];
        mixer.stopAllAction();
        const action = mixer.clipAction(clip);
        action.reset().play();
        for (let frame = 0; frame < baked.frames; frame++) {
            mixer.setTime(
                Math.min(frame / bakeFramesPerSecond, clip.duration - 1e-4),
            );
            root.updateMatrixWorld(true);
            toShade
                .copy(turn)
                .multiply(core.matrixWorld)
                .multiply(core.bindMatrixInverse);
            for (let index = 0; index < boneCount; index++) {
                bone.multiplyMatrices(
                    skeleton.bones[index].matrixWorld,
                    skeleton.boneInverses[index],
                )
                    .premultiply(toShade)
                    .multiply(core.bindMatrix);
                const e = bone.elements;
                const at = ((baked.firstRow + frame) * width + index * 3) * 4;
                //  Row by row, as a shader's dot products read them, each
                //  float written in place: an array a row is garbage, three
                //  a bone a frame.
                for (let row = 0; row < 3; row++)
                    for (let column = 0; column < 4; column++)
                        matrices[at + row * 4 + column] = e[column * 4 + row];
            }
        }
        action.stop();
    }
    if (rows > firstRecoil) bakeRecoilRows(core, clips, matrices);
    const texture = new DataTexture(
        matrices,
        width,
        rows,
        RGBAFormat,
        FloatType,
    );
    texture.magFilter = texture.minFilter = NearestFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    //  The rest pose, for the points carried on the skin.
    const rest = new Matrix4()
        .copy(turn)
        .multiply(core.matrixWorld)
        .multiply(core.bindMatrixInverse);
    return {
        texture,
        matrices,
        boneCount,
        clips,
        core: core.geometry,
        coreFar: coreFar.geometry,
        smoke: smoke.geometry,
        map: (core.material as MeshStandardMaterial).map ?? null,
        eyes: findSkinnedPoint(core, rest, spec.eyesAtRest),
        apertures: !spec.hasSpark
            ? []
            : spec.sparksAtRest
              ? spec.sparksAtRest.map((at) => findSkinnedPoint(core, rest, at))
              : findApertures(core, rest, file, rebuild),
        palm: spec.palmAtRest
            ? findSkinnedPoint(core, rest, spec.palmAtRest)
            : null,
        trail: spec.trailAtRest
            ? findSkinnedPoint(core, rest, spec.trailAtRest)
            : null,
        glow: spec.glowAtRest
            ? findSkinnedPoint(core, rest, spec.glowAtRest)
            : null,
        //  Already in the bind space: no turn to undo.
        sockets: (spec.eyeSockets ?? []).map((at) =>
            findSkinnedPoint(core, new Matrix4(), new Vector3(...at)),
        ),
        drawScale: spec.drawScale ?? 1,
    };
}

function requireMesh(
    meshes: Map<string, SkinnedMesh>,
    name: string,
    file: string | undefined,
    rebuild: string,
) {
    const mesh = meshes.get(name);
    if (!mesh) throw new Error(`${file} has no skinned ${name}: ${rebuild}.`);
    return mesh;
}

/** The bones and weights of the body's vertex nearest `atRest`, a point
 *  in the creature's own space, and the point in the bind space. */
function findSkinnedPoint(
    mesh: SkinnedMesh,
    rest: Matrix4,
    atRest: Vector3,
): SkinnedPoint {
    const position = mesh.geometry.getAttribute("position");
    const indices = mesh.geometry.getAttribute("skinIndex");
    const weights = mesh.geometry.getAttribute("skinWeight");
    const vertex = new Vector3();
    let nearest = 0;
    let nearestAway = Infinity;
    for (let index = 0; index < position.count; index++) {
        vertex.fromBufferAttribute(position, index).applyMatrix4(rest);
        const away = vertex.distanceToSquared(atRest);
        if (away < nearestAway) {
            nearestAway = away;
            nearest = index;
        }
    }
    const read = (attribute: typeof indices, index: number) =>
        [0, 1, 2, 3].map((k) => attribute.getComponent(index, k)) as [
            number,
            number,
            number,
            number,
        ];
    return {
        bones: read(indices, nearest),
        weights: read(weights, nearest),
        bind: atRest.clone().applyMatrix4(rest.clone().invert()),
    };
}

/** The spark's three apertures, as the file's vertex colour paints them:
 *  each the middle of the vertices its red lights most, sorted front, then
 *  the flank to the creature's right, then its left. */
function findApertures(
    mesh: SkinnedMesh,
    rest: Matrix4,
    file: string | undefined,
    rebuild: string,
): SkinnedPoint[] {
    const colours = mesh.geometry.getAttribute("color");
    if (!colours)
        throw new Error(
            `${file}'s core has no vertex colour for the spark's apertures: ${rebuild}.`,
        );
    const position = mesh.geometry.getAttribute("position");
    const sums = [new Vector3(), new Vector3(), new Vector3()];
    const counts = [0, 0, 0];
    const vertex = new Vector3();
    for (let index = 0; index < position.count; index++) {
        if (colours.getX(index) < 0.6) continue;
        vertex.fromBufferAttribute(position, index).applyMatrix4(rest);
        const which = vertex.x > 0.12 ? 1 : vertex.x < -0.12 ? 2 : 0;
        sums[which].add(vertex);
        counts[which] += 1;
    }
    return sums.map((sum, which) => {
        if (counts[which] === 0)
            throw new Error(
                `${file}'s core paints no aperture ${which}: ${rebuild}.`,
            );
        return findSkinnedPoint(mesh, rest, sum.divideScalar(counts[which]));
    });
}

const recoilGaits = [AshenClip.Idle, AshenClip.Stalk, AshenClip.Drain];
const recoils = [AshenClip.HitLeft, AshenClip.HitRight];

/** The herd draws two rows per clip, interpolating a stride between
 *  them. Give each frame of the hit a copy of that stride. The two
 *  loops on planted feet need only eight samples of the hips' sway. */
function addRecoilRows(clips: Record<string, BakedClip>, firstRow: number) {
    for (const name of recoilGaits) {
        const gait = clips[name];
        const frames = name === AshenClip.Stalk ? gait.frames : 9;
        gait.recoils = {};
        for (const hit of recoils) {
            const names: string[] = [];
            for (let i = 0; i < clips[hit].frames; i++) {
                const key = `${name}-recoil-${hit}-${i}`;
                names.push(key);
                clips[key] = {
                    firstRow,
                    frames,
                    seconds: (frames - 1) / bakeFramesPerSecond,
                };
                firstRow += frames;
            }
            gait.recoils[hit] = names;
        }
    }
    return firstRow;
}

/** The common's upper-body slot starts at the spine. Move the hit's
 *  upper bones together from its hips to the walking hips. The two
 *  inverse binds in that change of frame cancel. The legs keep their
 *  gait. Done once at load, with no extra draw or shader read. */
function bakeRecoilRows(
    core: SkinnedMesh,
    clips: Record<string, BakedClip>,
    matrices: Float32Array,
) {
    const bones = core.skeleton.bones;
    const hips = bones.findIndex((bone) => bone.name === "Hips");
    const spine = core.skeleton.getBoneByName("Spine02");
    if (!spine || hips < 0 || spine.parent !== bones[hips])
        throw new Error(
            "The Ashen needs a Spine02 rooted at Hips for its walking recoil.",
        );
    const upper: number[] = [];
    spine.traverse((bone) => {
        const index = bones.findIndex((each) => each === bone);
        if (index >= 0) upper.push(index);
    });
    const read = (into: Matrix4, row: number, bone: number) => {
        const at = (row * bones.length + bone) * 12;
        for (let i = 0; i < 12; i++)
            into.elements[(i % 4) * 4 + Math.floor(i / 4)] = matrices[at + i];
        return into;
    };
    const offset = new Matrix4(),
        inverse = new Matrix4(),
        posed = new Matrix4();
    for (const name of recoilGaits) {
        const gait = clips[name];
        for (const hit of recoils) {
            const rows = gait.recoils![hit];
            for (let frame = 0; frame < rows.length; frame++) {
                const strike = clips[hit].firstRow + frame;
                read(inverse, strike, hips).invert();
                const clip = clips[rows[frame]];
                for (let i = 0; i < clip.frames; i++) {
                    const walk =
                        gait.firstRow +
                        Math.round((i * (gait.frames - 1)) / (clip.frames - 1));
                    const from = walk * bones.length * 12;
                    const to = (clip.firstRow + i) * bones.length * 12;
                    matrices.copyWithin(to, from, from + bones.length * 12);
                    read(offset, walk, hips).multiply(inverse);
                    for (const bone of upper) {
                        read(posed, strike, bone).premultiply(offset);
                        for (let k = 0; k < 12; k++)
                            matrices[to + bone * 12 + k] =
                                posed.elements[(k % 4) * 4 + Math.floor(k / 4)];
                    }
                }
            }
        }
    }
}
