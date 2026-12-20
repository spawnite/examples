// @vitest-environment node
import { join } from "node:path";
import { NodeIO } from "@gltf-transform/core";
import { Box3, Matrix4, Vector3 } from "three";
import { expect, it } from "vitest";
import { emberAt } from "../../src/pvp/cargoSack";

//  The cargo bag's glow sprite stands in for the sack's ember from far, so
//  it stands where the model draws the ember: read from the file, turned
//  and stood as the engine stands a model.
it("stands the cargo bag's glow sprite at the middle of the sack's ember", async () => {
    const file = join(
        import.meta.dirname,
        "../../public/assets/cargo-sack.glb",
    );
    const document = await new NodeIO().read(file);
    const whole = new Box3();
    const ember = new Vector3();
    let corners = 0;
    const corner = new Vector3();
    for (const node of document.getRoot().listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        const world = new Matrix4().fromArray(node.getWorldMatrix());
        for (const primitive of mesh.listPrimitives()) {
            const positions = primitive.getAttribute("POSITION")!.getArray()!;
            const isEmber = primitive.getMaterial()?.getName() === "sack-glow";
            for (let index = 0; index < positions.length; index += 3) {
                corner.fromArray(positions, index).applyMatrix4(world);
                whole.expandByPoint(corner);
                if (!isEmber) continue;
                ember.add(corner);
                corners++;
            }
        }
    }
    expect(corners).toBeGreaterThan(0);
    ember.divideScalar(corners);
    //  The engine turns every model half round, its front from the file's
    //  +z to -z, and stands it on its lowest point.
    ember.applyAxisAngle(new Vector3(0, 1, 0), Math.PI);
    ember.y -= whole.min.y;
    expect(ember.distanceTo(new Vector3(...emberAt))).toBeLessThan(0.005);
});
