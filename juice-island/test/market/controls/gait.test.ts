// @vitest-environment node
import { readFile } from "node:fs/promises";
import { AnimationMixer, Euler, Quaternion, type AnimationClip } from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { expect, it } from "vitest";
import { quietRun } from "../../../src/market/controls/gait";

it("quiets a shopper's chest through the run and keeps their head still", async () => {
    const file = await readFile(
        `${import.meta.dirname}/../../../public/assets/beachgoer-a.glb`,
    );
    const rig = await new GLTFLoader()
        .setMeshoptDecoder(MeshoptDecoder)
        .parseAsync(Uint8Array.from(file).buffer, "");
    const run = rig.animations.find((clip) => clip.name === "run")!;
    /** How far a bone turns each way about the spine, in degrees. */
    const readSwing = (clip: AnimationClip, name: string) => {
        const body = clone(rig.scene);
        const mixer = new AnimationMixer(body);
        mixer.clipAction(clip).play();
        let widest = 0;
        for (let step = 0; step < 24; step++) {
            mixer.setTime((step / 24) * clip.duration);
            const turn = body
                .getObjectByName(name)!
                .getWorldQuaternion(new Quaternion());
            const { y } = new Euler().setFromQuaternion(turn, "YXZ");
            widest = Math.max(widest, Math.abs(y));
        }
        return (widest * 180) / Math.PI;
    };
    expect(readSwing(run, "Torso")).toBeGreaterThan(20);
    const calm = quietRun(run);
    expect(readSwing(calm, "Torso")).toBeLessThan(9);
    expect(readSwing(calm, "Torso")).toBeGreaterThan(5);
    expect(readSwing(calm, "Head")).toBeLessThan(4);
    // The legs keep their full stride, and the shipped clip stays as it was.
    expect(readSwing(calm, "UpperLegL")).toBeCloseTo(
        readSwing(run, "UpperLegL"),
    );
    expect(quietRun(run)).toBe(calm);
});
