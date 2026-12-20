// @vitest-environment node
import { Box3, Group, Mesh, BoxGeometry, Vector3 } from "three";
import { expect, it } from "vitest";
import models from "../../src/models.json";
import {
    readGhostBox,
    roofLift,
    roofPitch,
    roofSink,
} from "../../src/home/layout";
import { HomePiece } from "../../src/home/pieces";

//  The hammer's ghost against the piece a player places: the box it draws
//  holds the placed model, laid as its view lays it.

/** The bounds of the single-slope roof as its view stands it on its
 *  plane: the model file's bounds, sunk, tilted and lifted. */
function readPlacedRoofBounds() {
    const { min, max } = models["home-roof"].bounds;
    const slab = new Mesh(
        new BoxGeometry(max[0] - min[0], max[1] - min[1], max[2] - min[2]),
    );
    slab.position.set(
        (min[0] + max[0]) / 2,
        (min[1] + max[1]) / 2 - roofSink,
        (min[2] + max[2]) / 2,
    );
    const tilt = new Group();
    tilt.position.y = roofLift;
    tilt.rotation.x = -roofPitch;
    tilt.add(slab);
    tilt.updateMatrixWorld(true);
    return new Box3().setFromObject(tilt, true);
}

it("ghosts the single-slope roof round its pitched shape, not a floor's slab", () => {
    const placed = readPlacedRoofBounds();
    const size = placed.getSize(new Vector3());
    const ghost = readGhostBox(HomePiece.Roof);
    //  It rises 2 m over its 4 m.
    expect(ghost.size[1]).toBeGreaterThan(2);
    expect(ghost.size[0]).toBeCloseTo(size.x, 1);
    expect(ghost.size[1]).toBeCloseTo(size.y, 1);
    expect(ghost.size[2]).toBeCloseTo(size.z, 1);
    expect(ghost.lift).toBeCloseTo(placed.getCenter(new Vector3()).y, 1);
});

it("keeps a floor's ghost a slab under its plane", () => {
    expect(readGhostBox(HomePiece.Floor)).toEqual({
        size: [4, 0.25, 4],
        lift: -0.125,
    });
});
