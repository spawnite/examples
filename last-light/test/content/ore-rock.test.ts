// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    MinedState,
    minedStates,
    oreRockBrokenModel,
    oreRockModel,
    seatMineralRock,
    type MineralGround,
} from "../../src/content/ore-rock";
import {
    sulfurRockBrokenModel,
    sulfurRockModel,
} from "../../src/content/sulfur-rock";
import { pickBite } from "../../src/gathering/bite";
import { maxStrikeDrop } from "../../src/gathering/stoneFace";
import models from "../../src/models.json";

interface Entry {
    hullPoints: number[];
    bounds: { min: number[]; max: number[] };
}

function readEntry(id: string) {
    return models[id as keyof typeof models] as unknown as Entry;
}

/** A plane rising `degrees` toward +x. */
function slopeOf(degrees: number): MineralGround {
    const rise = Math.tan((degrees * Math.PI) / 180);
    return { readHeightAt: ({ x }) => x * rise };
}

/** The model's hull corners where `seatMineralRock` stands it, as the
 *  engine stands a copy: turned and scaled, its lowest corner on the
 *  placement's height; and those of its foot, at or under the ground line
 *  its file stands on. */
function placeCorners(
    model: typeof oreRockModel | typeof oreRockBrokenModel,
    ground: MineralGround,
    state: MinedState,
) {
    const { scale } = minedStates[state];
    const placed = seatMineralRock(ground, {
        model,
        x: 0,
        z: 0,
        yawRadians: 0.7,
        scale,
    });
    const turn = new Quaternion().copy(placed.rotation);
    const { hullPoints } = readEntry(model);
    const corners: Vector3[] = [];
    const foot: Vector3[] = [];
    for (let index = 0; index < hullPoints.length; index += 3) {
        corners.push(
            new Vector3(
                hullPoints[index] * scale[0],
                hullPoints[index + 1] * scale[1],
                hullPoints[index + 2] * scale[2],
            ).applyQuaternion(turn),
        );
        if (hullPoints[index + 1] <= 0) foot.push(corners[corners.length - 1]);
    }
    const lowest = Math.min(...corners.map((corner) => corner.y));
    const [x, y, z] = placed.position;
    for (const corner of corners) corner.add(new Vector3(x, y - lowest, z));
    return { corners, foot };
}

describe("the mineable rocks", () => {
    it("share one mesh in both families, whole and broken", () => {
        expect(readEntry(sulfurRockModel).hullPoints).toEqual(
            readEntry(oreRockModel).hullPoints,
        );
        expect(readEntry(sulfurRockBrokenModel).hullPoints).toEqual(
            readEntry(oreRockBrokenModel).hullPoints,
        );
    });

    it("stand the last piece's top over the pick's point on flat ground", () => {
        const { corners } = placeCorners(
            oreRockBrokenModel,
            slopeOf(0),
            MinedState.Last,
        );
        const top = Math.max(...corners.map((corner) => corner.y));
        //  The point meets its face with no bend, 0.31 m over the feet.
        expect(top).toBeGreaterThan(pickBite.up + 0.05);
    });

    for (const degrees of [0, 12, 20, 28])
        for (const state of Object.values(MinedState))
            it(`seat the ${state} rock on a ${degrees}° slope with no edge hanging`, () => {
                const ground = slopeOf(degrees);
                const model = minedStates[state].isBroken
                    ? oreRockBrokenModel
                    : oreRockModel;
                const { foot } = placeCorners(model, ground, state);
                expect(foot.length).toBeGreaterThan(3);
                const hanging = Math.max(
                    ...foot.map(
                        (corner) => corner.y - ground.readHeightAt(corner),
                    ),
                );
                expect(hanging).toBeLessThan(0.02);
            });

    it("keep the last piece in the strike's reach from beside it on a 20° slope", () => {
        const ground = slopeOf(20);
        const { corners } = placeCorners(
            oreRockBrokenModel,
            ground,
            MinedState.Last,
        );
        const top = Math.max(...corners.map((corner) => corner.y));
        //  Beside it on the slope's contour, the feet stand at the ground's
        //  height at its middle, and the point reaches down to its top
        //  bent at most `maxStrikeDrop`.
        expect(top - ground.readHeightAt({ x: 0, z: 0 })).toBeGreaterThan(
            pickBite.up - maxStrikeDrop,
        );
    });
});
