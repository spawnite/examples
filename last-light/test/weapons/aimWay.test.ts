// @vitest-environment node
import { expect } from "vitest";
import { MathUtils, Object3D, Vector3 } from "three";
import { PoseTrait } from "@spawnite/engine";
import { addTraitForTest, it } from "@spawnite/engine/testing";
import { readAimWay } from "../../src/weapons/HeldGun";

//  Another player's aimed gun follows their look up and down, as the
//  player's own does: a page reads another player's aim's heading and
//  pitch from the step's pose record, which travels to every page, never
//  the page's own camera. The player's own gun follows the aim the frame
//  draws, which reloadTurn.test.tsx holds.

/** Degrees `way` stands above level. */
function readPitchDegrees(way: Vector3) {
    return MathUtils.radToDeg(Math.asin(way.y));
}

it("points another player's gun 25 degrees up and down with their aim's pitch, as the room streams it", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld({ plugins: [] });
    const root = new Object3D();
    for (const degrees of [25, -25]) {
        const other = world.spawn();
        addTraitForTest(other, PoseTrait, {
            aimHeadingRadians: 0,
            aimPitchRadians: MathUtils.degToRad(degrees),
        });
        const way = readAimWay(new Vector3(), root, other);
        expect(readPitchDegrees(way)).toBeCloseTo(degrees, 3);
        //  Heading 0 faces -z.
        expect(way.z).toBeLessThan(0);
    }
});

it("keeps the gun level along the body's facing for a character whose aim never reached the page", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld({ plugins: [] });
    const other = world.spawn();
    const root = new Object3D();
    root.rotation.set(0.4, Math.PI / 2, 0);
    root.updateMatrixWorld();
    const way = readAimWay(new Vector3(), root, other);
    expect(way.y).toBeCloseTo(0);
    expect(way.x).toBeCloseTo(1);
});
