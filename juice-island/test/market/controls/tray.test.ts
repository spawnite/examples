// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { WorldProvider, type Entity } from "@spawnite/engine";
import {
    hearStreamedEvent,
    it,
    runAfterPoseForTest,
    type WritableWorld,
} from "@spawnite/engine/testing";
import { AnimationMixer, InstancedMesh, Matrix4, Vector3 } from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { beforeAll, expect } from "vitest";
import { MarketCrates } from "../../../src/market/controls/MarketCrates";
import { hopperAnchor } from "../../../src/market/grove/anchors";
import {
    MarketAction,
    MarketLoadTrait,
    MarketMovedEvent,
    MarketProduct,
    MarketSite,
    MarketTrait,
} from "../../../src/market/market";

let file: Awaited<ReturnType<GLTFLoader["parseAsync"]>>;
beforeAll(async () => {
    const bytes = await readFile(
        `${import.meta.dirname}/../../../public/assets/player.glb`,
    );
    file = await new GLTFLoader()
        .setMeshoptDecoder(MeshoptDecoder)
        .parseAsync(Uint8Array.from(bytes).buffer, "");
});

const frame = 1 / 60;
const handles = [
    ["Middle2L", new Vector3(-0.33, 1.3, -0.52)],
    ["Middle2R", new Vector3(0.33, 1.3, -0.52)],
] as const;
const chestAhead = new Vector3();

/** One player running with the real body, whose heading and place the test
 *  sets before each frame. */
async function openRunner(world: WritableWorld, goods: string) {
    world.spawn(MarketTrait({ slots: 5, started: true }));
    const carrier = world.spawn(MarketLoadTrait({ goods }));
    const page = await create(
        createElement(WorldProvider, { world }, createElement(MarketCrates)),
    );
    const rig = clone(file.scene);
    const mixer = new AnimationMixer(rig);
    const play = (name: string) =>
        mixer
            .clipAction(file.animations.find((clip) => clip.name === name)!)
            .play();
    play("run");
    // The mixer skips a bone whose clip stands still, so hand each one back
    // as the clip left it.
    const clips = new Map(
        rig
            .getObjectsByProperty("isBone", true)
            .map((bone) => [bone, bone.quaternion.clone()]),
    );
    const body = { x: 0, z: 0, yaw: 0, speed: 5 };
    const read = (name: string) =>
        rig.getObjectByName(name)!.getWorldPosition(new Vector3());
    return {
        body,
        carrier,
        rig,
        read,
        async step() {
            body.x += Math.sin(body.yaw) * body.speed * frame;
            body.z += Math.cos(body.yaw) * body.speed * frame;
            rig.position.set(body.x, 0, body.z);
            rig.rotation.set(0, body.yaw, 0);
            rig.scale.setScalar(1);
            for (const [bone, turn] of clips) {
                bone.scale.setScalar(1);
                bone.quaternion.copy(turn);
            }
            mixer.update(body.speed ? frame : 0);
            for (const [bone, turn] of clips) turn.copy(bone.quaternion);
            runAfterPoseForTest(carrier, rig, { seconds: frame });
            await act(() => page.advanceFrames(1, frame));
        },
        tray() {
            const boxes = page.scene.instance.getObjectByName("crates");
            if (!(boxes instanceof InstancedMesh)) throw new Error("No crates");
            const matrix = new Matrix4();
            boxes.getMatrixAt(0, matrix);
            return matrix;
        },
        /** How far the hands are from the handles. */
        readGap() {
            const matrix = this.tray();
            return Math.max(
                ...handles.map(([name, at]) =>
                    read(name).distanceTo(at.clone().applyMatrix4(matrix)),
                ),
            );
        },
        chestYaw() {
            chestAhead.set(0, 0, 1);
            const turn = rig.getObjectByName("Torso")!;
            chestAhead.transformDirection(turn.matrixWorld);
            return Math.atan2(chestAhead.x, chestAhead.z);
        },
        close: () => page.unmount(),
    };
}
const drop = (character: Entity, loadIndex: number) => ({
    site: MarketSite.Press,
    character,
    action: MarketAction.Feed,
    product: MarketProduct.Lime,
    count: 1,
    coins: 0,
    loadIndex,
    stockIndex: 2,
});

it("keeps both hands on the handles through a run, a turn back and a stop", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const runner = await openRunner(world, "LLJ");
    try {
        for (let index = 0; index < 100; index++) {
            if (index === 40) runner.body.yaw = Math.PI / 2;
            if (index === 60) runner.body.yaw = -Math.PI / 2;
            if (index === 80) runner.body.speed = 0;
            await runner.step();
            expect(runner.readGap()).toBeLessThan(0.03);
        }
    } finally {
        await runner.close();
    }
});

it("holds the chest steady on a straight run and through small corrections", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const runner = await openRunner(world, "");
    try {
        const yaws: number[] = [];
        for (let index = 0; index < 100; index++) {
            // A thumb that corrects 30 degrees, five times a second.
            if (index > 50)
                runner.body.yaw = Math.floor(index / 6) % 2 ? 0.26 : -0.26;
            await runner.step();
            if (index > 3) yaws.push(runner.chestYaw());
        }
        const swing = (from: number, to: number) =>
            Math.max(...yaws.slice(from, to)) -
            Math.min(...yaws.slice(from, to));
        expect(swing(0, 46)).toBeLessThan(0.36);
        expect(swing(52, 96)).toBeLessThan(0.6);
    } finally {
        await runner.close();
    }
});

it("tips the tray at each good that leaves, then hangs it on the back", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const runner = await openRunner(world, "LL");
    const [x, , z] = hopperAnchor(2);
    Object.assign(runner.body, { x: x - 1, z, yaw: Math.PI / 2, speed: 0 });
    const lean = () => {
        const { elements } = runner.tray();
        return elements[4] / Math.hypot(elements[4], elements[5], elements[6]);
    };
    try {
        for (let index = 0; index < 30; index++) await runner.step();
        expect(Math.abs(lean())).toBeLessThan(0.05);
        runner.carrier.set(MarketLoadTrait, { goods: "L" });
        hearStreamedEvent(world, MarketMovedEvent, drop(runner.carrier, 1));
        for (let index = 0; index < 8; index++) await runner.step();
        expect(lean()).toBeGreaterThan(0.12);
        expect(runner.readGap()).toBeLessThan(0.03);
        runner.carrier.set(MarketLoadTrait, { goods: "" });
        hearStreamedEvent(world, MarketMovedEvent, drop(runner.carrier, 0));
        for (let index = 0; index < 12; index++) await runner.step();
        // Still in the hands for the last good to leave.
        expect(runner.readGap()).toBeLessThan(0.03);
        for (let index = 0; index < 50; index++) await runner.step();
        const middle = new Vector3(0, 1.29, -0.71).applyMatrix4(runner.tray());
        expect(middle.x).toBeLessThan(runner.read("Torso").x - 0.2);
        // Level with the chest and in line with it.
        expect(Math.abs(middle.z - runner.body.z)).toBeLessThan(0.1);
        expect(Math.abs(middle.y - runner.read("UpperArmL").y)).toBeLessThan(
            0.6,
        );
    } finally {
        await runner.close();
    }
});
