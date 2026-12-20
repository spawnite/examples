// @vitest-environment node
import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { readRingRadius } from "../../../src/practice/courses";
import { isRimInView } from "../../../src/views/practice/ringInView";

//  Whether the ring to take shows in the frame, which keeps the course's
//  pointer off while any of its tube does.

/** An eye at `at`, looking level along -x unless it looks at `look`. */
function readEye(
    at: [number, number, number],
    aspect = 16 / 9,
    look: [number, number, number] = [at[0] - 10, at[1], at[2]],
) {
    const camera = new PerspectiveCamera(58.8, aspect, 0.1, 1000);
    camera.position.set(...at);
    camera.lookAt(...look);
    camera.updateMatrixWorld();
    return camera;
}

const isInView = (point: Vector3, camera: PerspectiveCamera) => {
    const seen = point.clone().project(camera);
    return Math.abs(seen.x) <= 1 && Math.abs(seen.y) <= 1 && seen.z < 1;
};

describe("isRimInView", () => {
    const ring = {
        center: [-46, 8, -63] as [number, number, number],
        normal: [1, 0, 0] as [number, number, number],
        radius: 5.6,
    };

    it("holds while the rim crosses the frame though the ring's middle is out", () => {
        //  Just behind the ring, its middle under the frame, as the car
        //  flies through it: the rim's top still shows.
        const camera = readEye([-38, 11, -63], 16 / 9, [-48, 14, -63]);
        expect(isInView(new Vector3(...ring.center), camera)).toBe(false);
        expect(isRimInView({ ...ring, camera })).toBe(true);
    });

    it("holds while only the tube's inner edge shows, its outer edge out", () => {
        //  Three metres short of First flight's first ring, looking level
        //  along it through a wide lens: the tube's inner edge crosses the
        //  frame's top corner while the outer edge stays out of it.
        const camera = readEye([-43, 11, -63], 16 / 9);
        const radius = readRingRadius(10);
        expect(isRimInView({ ...ring, radius, camera })).toBe(true);
    });

    it("fails once no part of the rim is in the frame", () => {
        const camera = readEye([-30, 8, -63], 16 / 9, [-30, 8, -40]);
        expect(isRimInView({ ...ring, camera })).toBe(false);
    });
});
