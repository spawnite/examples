// @vitest-environment node
import { create } from "@react-three/test-renderer";
import { describe, expect, it } from "vitest";
import { LOD, Mesh, PerspectiveCamera } from "three";
import { DrawWithin } from "../../src/landmarks/DrawWithin";

//  A yard's ember or lantern glass, a bead a few centimetres across, draws
//  only where a player can see it, so a yard 500 m off costs the camera
//  pass no object for it; its glow sprite keeps the point from afar.

describe("DrawWithin", () => {
    it("draws what it holds inside its reach and nothing past it", async () => {
        const page = await create(
            <DrawWithin reach={150}>
                <mesh name="bead" />
            </DrawWithin>,
        );
        const lod = page.scene.children[0].instance as unknown as LOD;
        expect(lod).toBeInstanceOf(LOD);
        let bead: Mesh | undefined;
        lod.traverse((object) => {
            if (object.name === "bead") bead = object as Mesh;
        });
        if (!bead) throw new Error("the bead is not under the level");
        const camera = new PerspectiveCamera();
        const isDrawn = () => {
            let drawn = true;
            for (let at = bead?.parent; at && at !== lod; at = at.parent)
                drawn &&= at.visible;
            return drawn;
        };
        camera.position.set(0, 0, 140);
        camera.updateMatrixWorld();
        lod.update(camera);
        expect(isDrawn()).toBe(true);
        camera.position.set(0, 0, 160);
        camera.updateMatrixWorld();
        lod.update(camera);
        expect(isDrawn()).toBe(false);
        //  Back inside its reach by less than a tenth, it stays hidden, so a
        //  camera that hovers at the reach never blinks it.
        camera.position.set(0, 0, 140);
        camera.updateMatrixWorld();
        lod.update(camera);
        expect(isDrawn()).toBe(false);
        camera.position.set(0, 0, 130);
        camera.updateMatrixWorld();
        lod.update(camera);
        expect(isDrawn()).toBe(true);
        await page.unmount();
    });
});
