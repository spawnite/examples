// @vitest-environment node
import { readFile } from "node:fs/promises";
import {
    type AnimationClip,
    AnimationMixer,
    type Object3D,
    Vector3,
} from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { type GLTF, GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { beforeAll, describe, expect, test } from "vitest";
import { quietRun } from "../../../src/market/controls/gait";
import { readCrowdClips } from "../../../src/market/stand/clips";
import { settle } from "../../../src/market/stand/passenger";

const joints = ["Head", "WristL", "WristR", "FootL", "FootR"];
const hand = /^(Thumb|Index|Middle|Ring|Pinky)/;
let rig: GLTF;

beforeAll(async () => {
    const file = await readFile(
        `${import.meta.dirname}/../../../public/assets/beachgoer-a.glb`,
    );
    rig = await new GLTFLoader()
        .setMeshoptDecoder(MeshoptDecoder)
        .parseAsync(Uint8Array.from(file).buffer, "");
});

/** Where the joints stand part of the way through a clip. */
function pose(clip: AnimationClip, part: number, names = joints) {
    const body: Object3D = clone(rig.scene);
    for (const { name, turn } of readCrowdClips(rig.animations, rig.scene).curl)
        body.getObjectByName(name)?.quaternion.copy(turn);
    const mixer = new AnimationMixer(body);
    mixer.clipAction(clip).play();
    mixer.update(clip.duration * part);
    body.updateMatrixWorld(true);
    return names.map((name) => {
        const joint = body.getObjectByName(name);
        if (!joint) throw new Error(`The rig has no ${name}`);
        return joint.getWorldPosition(new Vector3());
    });
}

describe("the crowd's clips", () => {
    test.each(["idle", "run"] as const)(
        "%s moves the body as the file does, on a third of the tracks",
        (name) => {
            const clips = readCrowdClips(rig.animations, rig.scene);
            const file = rig.animations.find((clip) => clip.name === name);
            if (!file) throw new Error(`The file has no ${name}`);
            const whole = name === "run" ? quietRun(file) : file;
            expect(clips[name].tracks.length).toBeLessThan(
                whole.tracks.length / 3,
            );
            for (const part of [0.2, 0.5, 0.8]) {
                const expected = pose(whole, part);
                pose(clips[name], part).forEach((joint, index) => {
                    expect(joint.distanceTo(expected[index])).toBeLessThan(
                        0.002,
                    );
                });
            }
        },
    );

    test.each([
        ["hold", "carry-crate"],
        ["pack", "press"],
    ] as const)("%s closes each finger as the file does", (name, source) => {
        const names: string[] = [];
        rig.scene.traverse((part) => {
            if (hand.test(part.name)) names.push(part.name);
        });
        expect(names.length).toBeGreaterThan(20);
        const file = rig.animations.find((clip) => clip.name === source);
        if (!file) throw new Error(`The file has no ${source}`);
        const trimmed = readCrowdClips(rig.animations, rig.scene)[name];
        const grip = (clip: AnimationClip) => {
            const body = clone(rig.scene);
            for (const bone of names)
                body.getObjectByName(bone)?.quaternion.identity();
            const mixer = new AnimationMixer(body);
            mixer.clipAction(clip).play();
            mixer.update(clip.duration / 2);
            return names.map((bone) =>
                body.getObjectByName(bone)?.quaternion.clone(),
            );
        };
        const expected = grip(file);
        grip(trimmed).forEach((turn, index) => {
            const wanted = expected[index];
            if (!turn || !wanted) throw new Error("A finger is missing");
            expect(turn.angleTo(wanted)).toBeLessThan(0.01);
        });
    });

    test("an empty hand is closer to a fist than to the file's flat hand", () => {
        const { curl, run } = readCrowdClips(rig.animations, rig.scene);
        const reach = ([wrist, tip]: Vector3[]) => wrist.distanceTo(tip);
        const tips = ["WristL", "Middle4L"];
        expect(curl.length).toBeGreaterThan(20);
        const flat = clone(rig.scene);
        flat.updateMatrixWorld(true);
        const [wrist, tip] = tips.map((name) => {
            const part = flat.getObjectByName(name);
            if (!part) throw new Error(`The rig has no ${name}`);
            return part.getWorldPosition(new Vector3());
        });
        expect(reach(pose(run, 0.5, tips))).toBeLessThan(
            wrist.distanceTo(tip) * 0.85,
        );
    });

    test("one file's clips are made once", () => {
        expect(readCrowdClips(rig.animations, rig.scene)).toBe(
            readCrowdClips(rig.animations, rig.scene),
        );
    });

    test("a fade arrives, so its clip stops costing", () => {
        let weight = 1;
        let step = 1;
        for (let frame = 0; frame < 60; frame++) {
            const next = settle(weight, 0, 0.3);
            // The hold weighs eight times its fade against a run at one.
            const share = (load: number) => (load * 8) / (load * 8 + 1);
            const moved = share(weight) - share(next);
            if (weight < 0.1) expect(moved).toBeLessThanOrEqual(step + 0.006);
            step = moved;
            weight = next;
        }
        expect(weight).toBe(0);
    });
});
