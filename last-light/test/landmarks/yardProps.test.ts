// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Euler, Quaternion, Vector3 } from "three";
import { hutWalls, layYards } from "../../src/landmarks/LandmarkYards";
import models from "../../src/models.json";
import type { HulledModelId } from "../../src/landmarks/yardFit";
import { watchpost } from "../../src/landmarks/sites";

//  The yard's ground props and fallen runs lie on a sloping yard as on a
//  flat one: each turned to the slope under it, so its base runs along
//  the ground rather than over or into it.

/** A yard sloping 1 in 8 one way and 1 in 16 across. */
const slope = { x: 0.125, z: 0.0625 };
const readHeight = (x: number, z: number) => x * slope.x + z * slope.z;

/** `axis` of a copy turned by `rotation`, then by `yaw` about y, as an
 *  instance takes them. */
function turnAxis(
    axis: Vector3,
    rotation: [number, number, number],
    yaw: number,
) {
    const turned = axis.clone().applyEuler(new Euler(...rotation));
    return turned.applyQuaternion(
        new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw),
    );
}

/** How far `direction` leaves the slope, in metres per metre. */
function measureOffSlope(direction: Vector3) {
    const run = Math.hypot(direction.x, direction.z);
    return (
        Math.abs(
            direction.y - (direction.x * slope.x + direction.z * slope.z),
        ) / run
    );
}

/** How far below the slope the deepest of `model`'s hull points stands,
 *  in metres, for a copy at `position` turned by `rotation` and `yaw`. */
function measureContact(
    model: HulledModelId,
    position: readonly number[],
    rotation: [number, number, number],
    yaw: number,
) {
    const hull = models[model].hullPoints;
    const corners: Vector3[] = [];
    for (let index = 0; index + 2 < hull.length; index += 3)
        corners.push(
            turnAxis(
                new Vector3(hull[index], hull[index + 1], hull[index + 2]),
                rotation,
                yaw,
            ),
        );
    //  A copy's y is where its lowest turned hull point stands, as the
    //  engine seats it.
    const lowest = Math.min(...corners.map((corner) => corner.y));
    const depths = corners.map(
        (corner) =>
            readHeight(position[0] + corner.x, position[2] + corner.z) -
            (position[1] + corner.y - lowest),
    );
    return { deepest: Math.max(...depths) };
}

describe("the watchpost's ground props on a slope", () => {
    const laid = layYards([watchpost], readHeight);

    it("stands each prop and fallen run on the slope, sunk nowhere", () => {
        for (const [model, instances] of laid.props)
            for (const copy of instances) {
                const { deepest } = measureContact(
                    model,
                    copy.position,
                    copy.rotation as [number, number, number],
                    copy.yawRadians ?? 0,
                );
                //  Its lowest corner on the ground, none under it.
                expect(Math.abs(deepest)).toBeLessThan(0.02);
            }
        for (const copy of laid.fallen) {
            const { deepest } = measureContact(
                "watchpost-palisade",
                copy.position,
                copy.rotation as [number, number, number],
                copy.yawRadians ?? 0,
            );
            expect(Math.abs(deepest)).toBeLessThan(0.02);
        }
    });

    it("turns each prop's base to the ground under it", () => {
        expect(laid.props).toHaveLength(2);
        for (const [, instances] of laid.props)
            for (const copy of instances) {
                const rotation = copy.rotation as [number, number, number];
                const yaw = copy.yawRadians ?? 0;
                for (const axis of [new Vector3(1, 0, 0), new Vector3(0, 0, 1)])
                    expect(
                        measureOffSlope(turnAxis(axis, rotation, yaw)),
                    ).toBeLessThan(0.01);
            }
    });

    it("lays each fallen run's width and stakes along the ground", () => {
        for (const copy of laid.fallen) {
            const rotation = copy.rotation as [number, number, number];
            const yaw = copy.yawRadians ?? 0;
            //  Its width along the model's x, its stakes along its y.
            for (const axis of [new Vector3(1, 0, 0), new Vector3(0, 1, 0)])
                expect(
                    measureOffSlope(turnAxis(axis, rotation, yaw)),
                ).toBeLessThan(0.01);
        }
    });

    it("turns and lifts the hut's solid walls with the hut on the slope", () => {
        const [, [hut]] = laid.props.find(
            ([model]) => model === "watchpost-hut",
        )!;
        const rotation = hut.rotation as [number, number, number];
        const yaw = hut.yawRadians ?? 0;
        //  Where the copy stands its lowest turned hull point.
        const hull = models["watchpost-hut"].hullPoints;
        let lowest = Infinity;
        for (let index = 0; index + 2 < hull.length; index += 3)
            lowest = Math.min(
                lowest,
                turnAxis(
                    new Vector3(hull[index], hull[index + 1], hull[index + 2]),
                    rotation,
                    yaw,
                ).y,
            );
        const turn = new Quaternion()
            .setFromAxisAngle(new Vector3(0, 1, 0), yaw)
            .multiply(new Quaternion().setFromEuler(new Euler(...rotation)));
        expect(laid.walls).toHaveLength(hutWalls.length);
        laid.walls.forEach((wall, index) => {
            const local = hutWalls[index];
            //  The wall's middle in the hut's model: right, up, and ahead
            //  as the model's -z.
            const drawn = turnAxis(
                new Vector3(local.right, local.size[1] / 2, -local.ahead),
                rotation,
                yaw,
            );
            expect(wall.position[0]).toBeCloseTo(hut.position[0] + drawn.x, 3);
            expect(wall.position[1]).toBeCloseTo(
                hut.position[1] - lowest + drawn.y,
                3,
            );
            expect(wall.position[2]).toBeCloseTo(hut.position[2] + drawn.z, 3);
            const facing = new Quaternion().setFromEuler(
                new Euler(...wall.rotation),
            );
            expect(facing.angleTo(turn)).toBeLessThan(0.001);
        });
    });
});
