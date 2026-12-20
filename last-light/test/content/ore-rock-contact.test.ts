// @vitest-environment node
import { Quaternion } from "three";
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
    isWithinPickReach,
    type StoneSite,
} from "../../src/gathering/stoneFace";

/** A plane rising `degrees` toward +x. */
function slopeOf(degrees: number): MineralGround {
    const rise = Math.tan((degrees * Math.PI) / 180);
    return { readHeightAt: ({ x }) => x * rise };
}

/** The rock in `state` seated at the origin on `ground`, turned
 *  `yawRadians`, as its site. */
function placeSite(
    ground: MineralGround,
    state: MinedState,
    yawRadians: number,
): StoneSite {
    const { isBroken, scale } = minedStates[state];
    const model = isBroken ? oreRockBrokenModel : oreRockModel;
    const placed = seatMineralRock(ground, {
        model,
        x: 0,
        z: 0,
        yawRadians,
        scale,
    });
    const turn = new Quaternion().copy(placed.rotation);
    const [x, y, z] = placed.position;
    return {
        x,
        y,
        z,
        stone: {
            model,
            position: [x, y, z],
            rotation: [turn.x, turn.y, turn.z, turn.w],
            scale: [...scale],
        },
    };
}

/** Whether a striker standing `away` metres from the rock's axis, toward
 *  `degrees` round it from +x (the way up the slope), reaches it. */
function reachesFrom(
    ground: MineralGround,
    site: StoneSite,
    away: number,
    degrees: number,
) {
    const x = Math.cos((degrees * Math.PI) / 180) * away;
    const z = Math.sin((degrees * Math.PI) / 180) * away;
    return isWithinPickReach({ x, y: ground.readHeightAt({ x, z }), z }, site);
}

/** Stances round a rock, metres from its axis, and their bearings in
 *  degrees from straight uphill (+x): 0 uphill, 90 and 270 along the
 *  slope's contour, 180 downhill; and the rock's turns, in sixteenths of
 *  a turn. */
const distances = [0.9, 1.0, 1.1, 1.2];
const everyBearing = Array.from({ length: 16 }, (_, index) => index * 22.5);
const besideOrBelow = [90, 135, 180, 225, 270];
const everyYaw = Array.from(
    { length: 16 },
    (_, index) => (index / 16) * Math.PI * 2,
);

/** The stances among `bearings` from which a striker misses the rock in
 *  `state` on a slope of `degrees`, turned by each of `yaws`, as
 *  "yaw/bearing@distance". */
function readMisses(
    degrees: number,
    state: MinedState,
    bearings: number[],
    yaws = [0.7],
) {
    const ground = slopeOf(degrees);
    return yaws.flatMap((yaw) => {
        const site = placeSite(ground, state, yaw);
        return bearings.flatMap((bearing) =>
            distances
                .filter((away) => !reachesFrom(ground, site, away, bearing))
                .map((away) => `${yaw.toFixed(2)}/${bearing}@${away}`),
        );
    });
}

//  The sulfur's rock stands on the same hull (test/content/ore-rock.test.ts),
//  so the ore's contact is the sulfur's.
describe("the pick's contact on the mineable rocks", () => {
    for (const degrees of [0, 8])
        for (const state of Object.values(MinedState))
            it(`reaches the ${state} rock from every side at every turn on a ${degrees}° slope`, () => {
                expect(
                    readMisses(degrees, state, everyBearing, everyYaw),
                ).toEqual([]);
            });

    it("misses the last piece from some uphill stances on a 10° slope", () => {
        //  The sampled boundary: past 8° a striker uphill of the last
        //  piece can stand too high for the bend, while beside or below it
        //  reaches.
        const misses = readMisses(10, MinedState.Last, [0], everyYaw);
        expect(misses.length).toBeGreaterThan(0);
        expect(
            readMisses(10, MinedState.Last, besideOrBelow, everyYaw),
        ).toEqual([]);
    });

    for (const degrees of [20, 24])
        for (const state of Object.values(MinedState))
            it(`reaches the ${state} rock on a ${degrees}° slope from beside it or below`, () => {
                expect(readMisses(degrees, state, besideOrBelow)).toEqual([]);
            });

    it("misses a mined rock from straight uphill on a 20° slope, where the strike's bend runs out", () => {
        //  The boundary the rules piece reads: a striker straight uphill
        //  stands too high for the point to bend down to a mined rock's
        //  top, the half block's as much as the last piece's, while the
        //  full rock's face stands in reach.
        expect(readMisses(20, MinedState.Full, [0])).toEqual([]);
        expect(readMisses(20, MinedState.Half, [0])).toHaveLength(
            distances.length,
        );
        expect(readMisses(20, MinedState.Last, [0])).toHaveLength(
            distances.length,
        );
    });
});
