// @vitest-environment node
import { Color, Group, InstancedMesh, Matrix4, Vector3 } from "three";
import { expect, it } from "vitest";
import { createHarvest } from "../../../src/market/grove/harvest";
import { fruitAnchor, treeBase } from "../../../src/market/grove/anchors";
import { giftSeconds, growthSeconds } from "../../../src/market/grove/growth";
import { MarketSite } from "../../../src/market/market";

function mountTree() {
    const site = MarketSite.Tree;
    const group = new Group();
    group.position.set(...treeBase(site));
    const mesh = new InstancedMesh(undefined, undefined, 14);
    const harvest = createHarvest(site);
    function frame(count: number, deltaSeconds: number) {
        harvest.draw({ group, mesh, count, deltaSeconds, reduced: false });
    }
    return { frame, mesh, group, harvest };
}

it("shows only the opening handoff until the basket flight starts, leaving a friend's fruit", () => {
    const { frame, mesh, group, harvest } = mountTree();
    harvest.plant();
    harvest.pick(1);
    harvest.pick(1);
    frame(2, giftSeconds - 0.02);
    expect(mesh.count).toBe(4);
    expect(group.scale.y).toBeLessThan(0.8);
    frame(2, 0.03);
    expect(mesh.count).toBe(2);
    frame(2, growthSeconds);
    expect(group.scale.y).toBe(1);
    const transform = new Matrix4();
    mesh.getMatrixAt(1, transform);
    const position = new Vector3()
        .setFromMatrixPosition(transform)
        .add(group.position);
    expect(
        position.distanceTo(new Vector3(...fruitAnchor(MarketSite.Tree, 1))),
    ).toBeLessThan(0.001);
});

it("shows a joining player all held stock and pops only new growth", () => {
    const { frame, mesh, harvest, group } = mountTree();
    frame(8, 0.01);
    expect(mesh.count).toBe(8);
    frame(10, 0.04);
    expect(mesh.count).toBe(10);
    const ripe = new Matrix4();
    const growing = new Matrix4();
    mesh.getMatrixAt(0, ripe);
    mesh.getMatrixAt(9, growing);
    expect(growing.getMaxScaleOnAxis()).toBeLessThan(ripe.getMaxScaleOnAxis());
    harvest.pick(1);
    frame(9, 0.05);
    expect(mesh.count).toBe(9);
    expect(group.rotation.z).not.toBe(0);
    frame(9, 0.6);
    expect(group.rotation.z).toBe(0);
    frame(0, 0.01);
    expect(mesh.count).toBe(0);
});

it("keeps the opening pair readable on a phone with room for co-op growth", () => {
    const { frame, mesh } = mountTree();
    const transform = new Matrix4();
    const diameter = (index: number) => {
        mesh.getMatrixAt(index, transform);
        return transform.getMaxScaleOnAxis() * 0.46;
    };
    frame(2, 0.04);
    for (const index of [0, 1])
        expect((diameter(index) * 390) / 17.6).toBeGreaterThan(13);
    frame(14, 0.5);
    expect(mesh.count).toBe(14);
    const positions = Array.from({ length: mesh.count }, (_, index) => {
        mesh.getMatrixAt(index, transform);
        return new Vector3().setFromMatrixPosition(transform);
    });
    for (const [index, position] of positions.entries()) {
        for (const [other, point] of positions.slice(0, index).entries()) {
            const offset = point.clone().sub(position);
            const pitch = (40 * Math.PI) / 180;
            const spacing = Math.hypot(
                offset.x,
                offset.y * Math.cos(pitch) - offset.z * Math.sin(pitch),
            );
            expect(spacing).toBeGreaterThan(
                0.5 * (diameter(index) + diameter(other)),
            );
        }
    }
});

function mountOrangeTree() {
    const group = new Group();
    const mesh = new InstancedMesh(undefined, undefined, 14);
    const harvest = createHarvest(MarketSite.Tree);
    const transform = new Matrix4();
    const colour = new Color();
    return {
        mesh,
        group,
        harvest,
        frame(count: number, deltaSeconds: number, limit = 4) {
            harvest.draw({
                group,
                mesh,
                count,
                deltaSeconds,
                reduced: false,
                ripening: { limit, growing: 2 },
            });
        },
        size(index: number) {
            mesh.getMatrixAt(index, transform);
            return transform.getMaxScaleOnAxis();
        },
        // How far the peel has come from leaf green. Ripe fruit keeps its
        // own colour.
        green(index: number) {
            mesh.getColorAt(index, colour);
            return colour.g - colour.r;
        },
    };
}

it("ripens the next pair on the branch without passing it off as ripe", () => {
    const { mesh, frame, size, green } = mountOrangeTree();
    frame(1, 0.4);
    expect(mesh.count).toBe(4);
    expect(green(0)).toBe(0);
    const [small, unripe] = [size(1), green(1)];
    expect(small).toBeLessThan(size(0) * 0.7);
    // The pair after it stays a green bud.
    expect(size(3)).toBeLessThanOrEqual(small);
    for (let second = 0; second < 6; second++) frame(1, 1);
    expect(size(1)).toBeGreaterThan(small);
    expect(green(1)).toBeLessThan(unripe);
    // A late growth never lets the pair finish on its own.
    for (let second = 0; second < 20; second++) frame(1, 1);
    expect(size(1)).toBeLessThan(size(0) * 0.9);
    expect(green(1)).toBeGreaterThan(0.2);
    frame(3, 0.05);
    expect(green(1)).toBe(0);
    expect(green(2)).toBe(0);
    frame(3, 0.5);
    expect(size(1)).toBeCloseTo(size(0));
    // The last place starts over as a small green bud.
    expect(size(3)).toBeLessThan(size(0) * 0.7);
});

it("shows no buds on a full tree and starts a new pair at the first pick", () => {
    const { mesh, frame, size, harvest } = mountOrangeTree();
    frame(4, 5);
    expect(mesh.count).toBe(4);
    frame(4, 30);
    harvest.pick(1);
    frame(3, 0.02);
    expect(mesh.count).toBe(4);
    expect(size(3)).toBeLessThan(size(0) * 0.7);
    // An upgrade above the crown's places draws only the ones it has.
    frame(14, 1, 20);
    expect(mesh.count).toBe(14);
});

it("shakes harder for the picker than for a player's pluck", () => {
    const measure = (shake: boolean) => {
        const { frame, group, harvest } = mountTree();
        frame(4, 0.02);
        if (shake) harvest.shake();
        else harvest.pick(1);
        let furthest = 0;
        for (let step = 0; step < 60; step++) {
            frame(3, 1 / 60);
            furthest = Math.max(furthest, Math.abs(group.rotation.z));
        }
        expect(group.rotation.z).toBe(0);
        return furthest;
    };
    expect(measure(true)).toBeGreaterThan(measure(false) * 1.2);
});

it("clears buds beyond solo capacity when the last friend leaves a full crop", () => {
    const { mesh, frame } = mountOrangeTree();
    frame(4, 1, 8);
    frame(4, 1, 8);
    expect(mesh.count).toBe(8);
    frame(4, 1, 4);
    expect(mesh.count).toBe(4);
});
