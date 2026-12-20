// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cosine, measureLength, sine } from "@spawnite/engine/core";
import { listPalisadeRuns } from "../../src/landmarks/LandmarkYards";
import { isInLandmarkCut, watchpost } from "../../src/landmarks/sites";

//  The watchpost's yard as the scene stands it: a palisade round the yard
//  with the gate's gap toward the road and a breach at the back, and the
//  cut the forest leaves open, on the gate's side and along the track,
//  with the stand kept behind the yard.

/** The point `metres` from the yard's middle at `turn` radians round from
 *  the gate's bearing. */
function aroundYard(metres: number, turn: number) {
    const bearing = watchpost.gateBearing + turn;
    return {
        x: watchpost.middle.x + metres * cosine(bearing),
        z: watchpost.middle.z + metres * sine(bearing),
    };
}

describe("the watchpost's yard", () => {
    it("rings the yard with runs, but none in the gate's gap or the breach", () => {
        const runs = listPalisadeRuns(watchpost);
        expect(runs.length).toBeGreaterThan(20);
        const nearest = (point: { x: number; z: number }) =>
            Math.min(
                ...runs.map((run) =>
                    measureLength(run.x - point.x, run.z - point.z),
                ),
            );
        //  Set by eye, each run within a metre and a bit inside the ring,
        //  and at the watchpost's gate bearing up to 1.51 m out, inside
        //  the cut past the yard.
        for (const run of runs) {
            const off =
                measureLength(
                    run.x - watchpost.middle.x,
                    run.z - watchpost.middle.z,
                ) - watchpost.yardRadius;
            expect(off).toBeGreaterThan(-1.2);
            expect(off).toBeLessThan(1.6);
        }
        expect(nearest(aroundYard(watchpost.yardRadius, 0))).toBeGreaterThan(
            2.5,
        );
        expect(
            nearest(aroundYard(watchpost.yardRadius, Math.PI)),
        ).toBeGreaterThan(1.8);
    });

    it("cuts the yard, the gate's side and the track, and keeps the stand behind the yard", () => {
        expect(isInLandmarkCut(watchpost.middle.x, watchpost.middle.z)).toBe(
            true,
        );
        const gateSide = aroundYard(20, 0.6);
        expect(isInLandmarkCut(gateSide.x, gateSide.z)).toBe(true);
        const track = aroundYard(80, 0);
        expect(isInLandmarkCut(track.x, track.z)).toBe(true);
        const behind = aroundYard(24, Math.PI);
        expect(isInLandmarkCut(behind.x, behind.z)).toBe(false);
        const offTrack = aroundYard(80, 0.2);
        expect(isInLandmarkCut(offTrack.x, offTrack.z)).toBe(false);
    });
});
