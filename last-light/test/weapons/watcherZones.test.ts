import { readFile } from "node:fs/promises";
import { AnimationMixer, type SkinnedMesh, Vector3 } from "three";
import { type GLTF, GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it } from "vitest";
import { WatcherClip } from "../../src/creatures/kinds";
import { readHitZones } from "../../src/weapons/cores";
import { measureToZones } from "./zoneDistance";
import { cloakHeight, shadeCapsules, ShadeKind } from "../../src/night/shades";

//  The watcher's zones against its idle, the clip it plays the whole night
//  at a rim: the far level's mesh, which carries no strands, posed at every
//  1/30 s, its hood and its column no farther past its capsule and its
//  hood's zone than at rest.

let model: GLTF;

beforeAll(async () => {
    const file = await readFile(
        new URL("../../public/assets/creatures/watcher.glb", import.meta.url),
    );
    //  Copied into this realm's buffer, which the loader's own check reads.
    model = await new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, "");
});

/** Metres a vertex may stand farther past the zones than it does at rest.
 *  The zones fit the rest pose, and the idle's look swings the hood's
 *  laid-back peak to the side, 0.16 m out; the caster's zones, fitted to
 *  its clips, hold 0.06 m (casterZones.test.ts). Fitting the
 *  watcher's zones to its idle would address the gap. */
const slackMetres = 0.17;

/** The room's zones of a watcher: its upright capsule, from its feet, and
 *  its hood's zone over it. */
function readZones() {
    const { radius } = shadeCapsules[ShadeKind.Watcher];
    const capsule = {
        at: { x: 0, y: radius, z: 0 },
        to: { x: 0, y: cloakHeight - radius, z: 0 },
        radius,
    };
    return [capsule, ...readHitZones(ShadeKind.Watcher)];
}

/** Every vertex of `mesh` as the scene stands, in the watcher's own frame,
 *  which turns the file's +z front to -z. */
function readPosed(mesh: SkinnedMesh) {
    const count = mesh.geometry.getAttribute("position").count;
    return Array.from({ length: count }, (_, vertex) => {
        const point = mesh.getVertexPosition(vertex, new Vector3());
        point.applyMatrix4(mesh.matrixWorld);
        return point.set(-point.x, point.y, -point.z);
    });
}

/** The farthest any vertex stands past the zones, less where it stood at
 *  rest, at each 1/30 s of `clip`. */
function readMisses(clip: string) {
    const scene = model.scene;
    const mesh = scene.getObjectByName("WatcherCoreFar") as SkinnedMesh;
    const action = model.animations.find((each) => each.name === clip);
    if (!mesh || !action) throw new Error(`watcher.glb has no ${clip}.`);
    const zones = readZones();
    scene.updateMatrixWorld(true);
    const atRest = readPosed(mesh).map((point) =>
        Math.max(0, measureToZones(point, zones)),
    );
    const mixer = new AnimationMixer(scene);
    mixer.clipAction(action).play();
    const misses: { seconds: number; miss: number }[] = [];
    for (let frame = 0; frame / 30 <= action.duration + 1e-6; frame++) {
        const seconds = Math.min(frame / 30, action.duration - 1e-4);
        mixer.setTime(seconds);
        scene.updateMatrixWorld(true);
        const miss = Math.max(
            ...readPosed(mesh).map(
                (point, index) =>
                    measureToZones(point, zones) - (atRest[index] ?? 0),
            ),
        );
        misses.push({
            seconds: Math.round(seconds * 1000) / 1000,
            miss: Math.round(miss * 100) / 100,
        });
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(scene);
    return misses;
}

describe("the watcher's zones against its idle", () => {
    it("holds its hood and column at every 1/30 s of its sway and look", () => {
        expect(
            readMisses(WatcherClip.Idle).filter(
                ({ miss }) => miss > slackMetres,
            ),
        ).toEqual([]);
    });
});
