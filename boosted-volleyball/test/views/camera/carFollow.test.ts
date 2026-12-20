// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { sprungBodyLift } from "../../../src/car/rideHeight";
import {
    followSprungBody,
    type SpringFollow,
} from "../../../src/views/camera/carFollow";

//  The sprung car's follow point: the car's own travel passes whole, and
//  only the springs' travel eases in.

const frame = 1 / 60;
const level = new Quaternion();
/** The springs' share in the air, at full droop. */
const droop = 0.14;

/** Runs the follow over `frames`, the centre and the springs' share by
 *  frame, and answers each frame's follow point. */
function runFollow(
    frames: number,
    read: (index: number) => { centre: Vector3; share: number },
) {
    const follow: SpringFollow = { eased: null };
    return Array.from({ length: frames }, (_, index) =>
        followSprungBody(
            follow,
            { ...read(index), attitude: level, rate: 12 },
            frame,
            new Vector3(),
        ),
    );
}

describe("the sprung car's follow point", () => {
    it("falls with the car at 13 m/s, frame for frame, its body's lift over the centre", () => {
        const centre = (index: number) =>
            new Vector3(0, 10 - 13 * frame * index, 0);
        const points = runFollow(120, (index) => ({
            centre: centre(index),
            share: droop,
        }));
        points.forEach((point, index) =>
            expect(point.y - centre(index).y).toBeCloseTo(sprungBodyLift, 9),
        );
    });

    it("takes a landing's springs in smoothly, with no jump and no gap past their travel", () => {
        //  The car falls at 6 m/s onto its wheels at frame 30, where the
        //  springs leave full droop for 2 cm under rest over three frames,
        //  and the centre sinks with them from its 0.17 m rest.
        const share = (index: number) =>
            index < 30 ? droop : Math.max(-0.02, droop - 0.06 * (index - 29));
        const centre = (index: number) =>
            new Vector3(
                0,
                index < 30
                    ? 0.17 + droop + 6 * frame * (30 - index)
                    : 0.17 + share(index),
                0,
            );
        const points = runFollow(90, (index) => ({
            centre: centre(index),
            share: share(index),
        }));
        for (let index = 1; index < points.length; index++) {
            const moved = Math.abs(
                (points[index]?.y ?? 0) - (points[index - 1]?.y ?? 0),
            );
            const carMoved = Math.abs(centre(index).y - centre(index - 1).y);
            //  The car's own move that frame, and at most a fifth of the
            //  springs' 0.16 m travel eased in: 1 - e^(-12/60).
            expect(moved).toBeLessThanOrEqual(carMoved + 0.16 * 0.19);
            const gap =
                (points[index]?.y ?? 0) - centre(index).y - sprungBodyLift;
            expect(Math.abs(gap)).toBeLessThanOrEqual(droop + 0.02 + 1e-9);
        }
        expect((points[89]?.y ?? 0) - centre(89).y).toBeCloseTo(
            sprungBodyLift,
            3,
        );
    });

    it("stands on the body at once on its first frame, as the camera mounts", () => {
        const [point] = runFollow(1, () => ({
            centre: new Vector3(4, 0.17, -2),
            share: -0.02,
        }));
        expect(point?.toArray()).toEqual([4, 0.17 + sprungBodyLift, -2]);
    });

    it("eases a reset from the air in as it eases a landing: within the springs' travel, gone in half a second", () => {
        //  The follow already took up full droop in the air; the reset
        //  stands the car at rest, 2 cm under it, somewhere else.
        const follow: SpringFollow = { eased: null };
        const out = new Vector3();
        followSprungBody(
            follow,
            {
                centre: new Vector3(0, 6, 0),
                attitude: level,
                rate: 12,
                share: droop,
            },
            frame,
            out,
        );
        const rest = new Vector3(-8, 0.17, 0);
        const gaps = Array.from(
            { length: 30 },
            () =>
                followSprungBody(
                    follow,
                    { centre: rest, attitude: level, rate: 12, share: -0.02 },
                    frame,
                    out,
                ).y -
                rest.y -
                sprungBodyLift,
        );
        expect(gaps[0]).toBeGreaterThan(0);
        expect(gaps[0]).toBeLessThanOrEqual(droop + 0.02);
        expect(Math.abs(gaps[29] ?? 1)).toBeLessThan(0.005);
    });
});
