// @vitest-environment node
import {
    BoxGeometry,
    Group,
    Mesh,
    MeshStandardMaterial,
    Object3D,
    SkinnedMesh,
    Vector3,
} from "three";
import { expect, it } from "vitest";
import {
    areCoilsMerged,
    mergeByMaterial,
} from "../../../src/views/car/carMerge";

/** A car's file as the loader gives it: a body at the root and a wheel
 *  node whose tyre and rim are two meshes, the rim sharing the body's
 *  material, plus a glow that only the booster uses. */
function makeCar() {
    const gear = new MeshStandardMaterial({ name: "gear" });
    const tyre = new MeshStandardMaterial({ name: "tyre" });
    const glow = new MeshStandardMaterial({ name: "glow" });
    const root = new Group();
    const body = new Mesh(new BoxGeometry(1, 0.2, 1), gear);
    body.name = "body";
    const wheel = new Group();
    wheel.name = "wheelFrontLeft";
    wheel.position.set(0.4, -0.1, -0.5);
    const tyreMesh = new Mesh(new BoxGeometry(0.1, 0.3, 0.3), tyre);
    const rim = new Mesh(new BoxGeometry(0.12, 0.2, 0.2), gear);
    rim.position.set(0.05, 0, 0);
    wheel.add(tyreMesh, rim);
    const booster = new Mesh(new BoxGeometry(0.1, 0.1, 0.1), glow);
    booster.name = "booster";
    booster.position.set(0, 0, 0.5);
    root.add(body, wheel, booster);
    root.updateMatrixWorld(true);
    return { root, body, wheel, rim, tyreMesh, booster, gear };
}

/** The meshes a camera on the default layer draws. */
function drawn(root: Object3D) {
    const meshes: Mesh[] = [];
    root.traverseVisible((item) => {
        if (item instanceof Mesh && item.layers.test(new Object3D().layers))
            meshes.push(item);
    });
    return meshes;
}

/** Where a skinned mesh draws one vertex now, in its root's frame. */
function skinnedAt(mesh: SkinnedMesh, index: number) {
    mesh.parent?.updateMatrixWorld(true);
    mesh.skeleton.update();
    return mesh.getVertexPosition(index, new Vector3());
}

it("draws a car once per material, whatever node each part hangs from", () => {
    const { root, gear } = makeCar();
    mergeByMaterial(root);
    const meshes = drawn(root);
    expect(meshes.map((mesh) => mesh.material)).toHaveLength(3);
    const merged = meshes.find((mesh) => mesh.material === gear);
    expect(merged).toBeInstanceOf(SkinnedMesh);
    //  Two boxes of 24 vertices each.
    expect(merged?.geometry.getAttribute("position").count).toBe(48);
});

it("keeps a part whose material nothing else uses as it was", () => {
    const { root, booster, tyreMesh } = makeCar();
    mergeByMaterial(root);
    expect(drawn(root)).toContain(booster);
    expect(drawn(root)).toContain(tyreMesh);
});

it("lets each node still move its own part's vertices", () => {
    const { root, wheel, rim, gear } = makeCar();
    const rest = new Vector3();
    //  The rim's first vertex at rest, in the root's frame.
    rim.localToWorld(
        rest.fromBufferAttribute(rim.geometry.getAttribute("position"), 0),
    );
    mergeByMaterial(root);
    const merged = drawn(root).find(
        (mesh) => mesh.material === gear,
    ) as SkinnedMesh;
    //  The body's 24 vertices come first, then the rim's.
    expect(skinnedAt(merged, 24).distanceTo(rest)).toBeLessThan(1e-6);
    wheel.position.y += 0.05;
    wheel.rotation.x = Math.PI / 2;
    const moved = rim.localToWorld(
        new Vector3().fromBufferAttribute(
            rim.geometry.getAttribute("position"),
            0,
        ),
    );
    expect(moved.distanceTo(rest)).toBeGreaterThan(0.05);
    expect(skinnedAt(merged, 24).distanceTo(moved)).toBeLessThan(1e-6);
    //  The body, at the root, stays put.
    const body = merged.geometry.getAttribute("position");
    expect(
        skinnedAt(merged, 0).distanceTo(
            new Vector3().fromBufferAttribute(body, 0),
        ),
    ).toBeLessThan(1e-6);
});

it("stretches a part with its node's scale, as a coil's does", () => {
    const { root, wheel, rim, gear } = makeCar();
    mergeByMaterial(root);
    const merged = drawn(root).find(
        (mesh) => mesh.material === gear,
    ) as SkinnedMesh;
    wheel.scale.set(1, 2, 1);
    const stretched = rim.localToWorld(
        new Vector3().fromBufferAttribute(
            rim.geometry.getAttribute("position"),
            0,
        ),
    );
    expect(skinnedAt(merged, 24).distanceTo(stretched)).toBeLessThan(1e-6);
});

it("keeps the parts' shadows", () => {
    const { root, body, rim, gear } = makeCar();
    body.castShadow = rim.castShadow = true;
    mergeByMaterial(root);
    const merged = drawn(root).find((mesh) => mesh.material === gear);
    expect(merged?.castShadow).toBe(true);
});

it("returns the meshes it made, whose geometry and skeleton the car disposes", () => {
    const { root, gear } = makeCar();
    const made = mergeByMaterial(root);
    const merged = drawn(root).find((mesh) => mesh.material === gear);
    expect(made).toEqual([merged]);
    expect(made[0].skeleton.bones).toHaveLength(2);
});

it("never culls a merged mesh, whose bones move its parts past the bounds it first measured", () => {
    const { root } = makeCar();
    const [merged] = mergeByMaterial(root);
    expect(merged.frustumCulled).toBe(false);
});

it("leaves the meshes keep picks as they are, such as a coil whose stretch skinning cannot shade", () => {
    const { root, rim, gear } = makeCar();
    const made = mergeByMaterial(root, (mesh) => mesh === rim);
    expect(made).toEqual([]);
    expect(drawn(root)).toContain(rim);
    expect(drawn(root).filter((mesh) => mesh.material === gear)).toHaveLength(
        2,
    );
});

it("merges a part that lacks another's second UV set, filling it with zeros", () => {
    const { root, body, gear } = makeCar();
    const uv = body.geometry.getAttribute("uv");
    body.geometry.setAttribute("uv1", uv.clone());
    mergeByMaterial(root);
    const merged = drawn(root).find((mesh) => mesh.material === gear);
    const uv1 = merged?.geometry.getAttribute("uv1");
    expect(uv1?.count).toBe(48);
    //  The body's own values first, then the rim's zeros.
    expect(uv1?.getX(1)).toBe(uv.getX(1));
    expect([uv1?.getX(30), uv1?.getY(30)]).toEqual([0, 0]);
});

it("merges the coils only at a level with no live sun shadow, where a car's draws count most and its coils' shading least", () => {
    expect(areCoilsMerged({ shadowMapSize: 0 })).toBe(true);
    expect(areCoilsMerged({ shadowMapSize: 2048 })).toBe(false);
});
