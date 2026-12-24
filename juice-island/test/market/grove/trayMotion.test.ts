// @vitest-environment node
import {
    DoubleSide,
    InstancedMesh,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    Object3D,
    Quaternion,
    Raycaster,
    Vector3,
} from "three";
import { expect, it } from "vitest";
import {
    fruitAnchor,
    trayAnchor,
    treeBase,
} from "../../../src/market/grove/anchors";
import { createTree } from "../../../src/market/grove/crown";
import { createTrayMotion } from "../../../src/market/grove/trayMotion";
import { MarketSite } from "../../../src/market/market";

const site = MarketSite.Tree;

function mountTray() {
    const motion = createTrayMotion(site);
    const trays = new InstancedMesh(undefined, undefined, 5);
    const fruit = new InstancedMesh(undefined, undefined, 30);
    const leaves = new InstancedMesh(undefined, undefined, 30);
    const pose = new Object3D();
    const transform = new Matrix4();
    const read = (mesh: InstancedMesh, index: number) => {
        const position = new Vector3();
        const scale = new Vector3();
        mesh.getMatrixAt(index, transform);
        const turn = new Quaternion();
        transform.decompose(position, turn, scale);
        return { position, scale, turn };
    };
    return {
        motion,
        trays,
        fruit,
        leaves,
        frame(stock: number, deltaSeconds: number, reduced = false) {
            trays.count = fruit.count = leaves.count = 0;
            motion.draw({
                trays,
                fruit,
                leaves,
                pose,
                stock,
                deltaSeconds,
                reduced,
            });
        },
        tray: () => read(trays, 0),
        at: (index: number) => read(fruit, index).position,
        turn: (index: number) => read(fruit, index).turn,
        size: (index: number) => read(fruit, index).scale,
    };
}

function expectAt(position: Vector3, anchor: readonly number[]) {
    expect(position.distanceTo(new Vector3().fromArray(anchor))).toBeLessThan(
        0.02,
    );
}

it("shows a joining player the stocked tray at rest", () => {
    const { frame, fruit, at, trays, leaves } = mountTray();
    frame(10, 0.016);
    expect(trays.count).toBe(1);
    expect(leaves.count).toBe(0);
    expect(fruit.count).toBe(10);
    for (let index = 0; index < 10; index++)
        expectAt(at(index), trayAnchor(site, index));
});

it("drops a fruit from its place in the crown and never shows it early", () => {
    const { frame, fruit, at, motion, leaves } = mountTray();
    frame(1, 0.016);
    motion.drop({ from: 3, to: 1 });
    frame(2, 0);
    // One fruit rests in the tray. The other is still on its branch.
    expect(fruit.count).toBe(2);
    expectAt(at(0), trayAnchor(site, 0));
    expectAt(at(1), fruitAnchor(site, 3));
    let previous = at(1).y;
    let seconds = 0;
    while (at(1).distanceTo(new Vector3(...trayAnchor(site, 1))) > 0.07) {
        frame(2, 1 / 60);
        seconds += 1 / 60;
        expect(fruit.count).toBe(2);
        if (seconds > 0.25) expect(at(1).y).toBeLessThan(previous);
        previous = at(1).y;
        expect(seconds).toBeLessThan(0.7);
    }
    expect(seconds).toBeGreaterThan(0.3);
    expect(leaves.count).toBeGreaterThan(0);
    frame(2, 2);
    expect(leaves.count).toBe(0);
    expectAt(at(1), trayAnchor(site, 1));
});

it("squashes the fruit and dips the tray as it lands, then settles", () => {
    const { frame, tray, size, motion } = mountTray();
    frame(0, 0.016);
    const rest = tray().position.y;
    motion.drop({ from: 0, to: 0 });
    let lowest = rest;
    let flattest = 1;
    for (let step = 0; step < 90; step++) {
        frame(1, 1 / 60);
        lowest = Math.min(lowest, tray().position.y);
        flattest = Math.min(flattest, size(0).y / size(0).x);
    }
    expect(lowest).toBeLessThan(rest - 0.015);
    expect(flattest).toBeLessThan(0.9);
    expect(tray().position.y).toBeCloseTo(rest, 3);
    expect(size(0).y).toBeCloseTo(size(0).x, 3);
});

it("lets go of a falling fruit someone takes before it lands", () => {
    const { frame, fruit, motion } = mountTray();
    motion.drop({ from: 0, to: 0 });
    frame(1, 0.1);
    expect(fruit.count).toBe(1);
    motion.take(0);
    frame(0, 0.016);
    expect(fruit.count).toBe(0);
    // The next one can use the same place at once.
    motion.drop({ from: 1, to: 0 });
    frame(1, 0.016);
    expect(fruit.count).toBe(1);
});

it("clears a falling fruit when the island's stock drops with no move", () => {
    const { frame, fruit, motion } = mountTray();
    motion.drop({ from: 0, to: 0 });
    frame(1, 0.1);
    frame(0, 0.016);
    expect(fruit.count).toBe(0);
});

it("raises a new tray from the ground and skips every motion on request", () => {
    const { frame, tray, motion, at, leaves } = mountTray();
    motion.raise();
    frame(0, 0.01);
    expect(tray().scale.y).toBeLessThan(0.4);
    frame(0, 1.5);
    expect(tray().scale.y).toBe(1);
    motion.raise();
    motion.drop({ from: 2, to: 0 });
    frame(1, 0.01, true);
    expect(tray().scale.y).toBe(1);
    expect(leaves.count).toBe(0);
    expectAt(at(0), trayAnchor(site, 0));
});

it("rolls a falling fruit without showing the camera its dark outline", () => {
    const { frame, fruit, turn, motion } = mountTray();
    motion.drop({ from: 3, to: 0 });
    const pitch = (40 * Math.PI) / 180;
    const toCamera = new Vector3(0, Math.sin(pitch), Math.cos(pitch));
    let furthest = 0;
    for (let seconds = 0; seconds < 0.45; seconds += 1 / 60) {
        frame(1, 1 / 60);
        const roll = turn(fruit.count - 1);
        furthest = Math.max(furthest, roll.angleTo(new Quaternion()));
        expect(
            toCamera.clone().applyQuaternion(roll).dot(toCamera),
        ).toBeGreaterThan(0.999);
    }
    expect(furthest).toBeGreaterThan(1);
});

it("falls in front of the leaves, never through them", () => {
    const { frame, fruit, at, motion } = mountTray();
    const crown = new Mesh(createTree(false), new MeshBasicMaterial());
    crown.material.side = DoubleSide;
    crown.position.set(...treeBase(site));
    crown.updateMatrixWorld();
    const pitch = (40 * Math.PI) / 180;
    const toCamera = new Vector3(0, Math.sin(pitch), Math.cos(pitch));
    for (const from of [0, 2, 6, 11]) {
        motion.drop({ from, to: 0 });
        // The branch lets go first.
        frame(1, 0.13);
        for (let seconds = 0.13; seconds < 0.45; seconds += 1 / 60) {
            const ray = new Raycaster(at(fruit.count - 1), toCamera);
            expect(ray.intersectObject(crown)).toEqual([]);
            frame(1, 1 / 60);
        }
        frame(1, 2);
    }
});
