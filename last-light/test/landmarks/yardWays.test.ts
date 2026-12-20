// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cosine, measureLength, sine } from "@spawnite/engine/core";
import { measureToSegment } from "../../src/pvp/light";
import { listStrongboxWay } from "../../src/landmarks/LandmarkGround";
import {
    listFallenRuns,
    gatePosts,
    layYards,
    listPalisadeRuns,
    listStumps,
    runStretch,
    towerCollider,
} from "../../src/landmarks/LandmarkYards";
import {
    placeInYard,
    watchpost,
    type YardPoint,
} from "../../src/landmarks/sites";

//  The watchpost's yard walked as a body walks it: every point along the
//  way through the gate, the way through the breach and the patrol's
//  loop stands a body's width clear of every solid the yard stands, the
//  palisade's runs at their lean, the gate's posts, the tower's foot, the
//  hut's boards, the fallen runs and the stumps, so the guards and the
//  player pass.

/** Metres a walking body needs round its middle: the navmesh's walker,
 *  0.35 m, and a margin. */
const bodyRadius = 0.5;

/** A solid's footprint: a segment and its half thickness. */
interface Footprint {
    from: { x: number; z: number };
    to: { x: number; z: number };
    half: number;
}

/** Metres from `point` to the segment of `footprint`, less its half. */
function measureClearance(
    point: { x: number; z: number },
    footprint: Footprint,
) {
    return (
        measureToSegment(point, footprint.from, footprint.to) - footprint.half
    );
}

/** Every solid the yard stands, as footprints on the ground. */
function listSolids(): Footprint[] {
    const solids: Footprint[] = [];
    for (const run of listPalisadeRuns(watchpost)) {
        //  The run along its tangent, its stakes' tops leaned out by up to
        //  their height times the lean.
        const along = { x: cosine(run.yawRadians), z: -sine(run.yawRadians) };
        const reach = 1.5 * runStretch;
        solids.push({
            from: { x: run.x - along.x * reach, z: run.z - along.z * reach },
            to: { x: run.x + along.x * reach, z: run.z + along.z * reach },
            half: 0.15 + Math.abs(Math.sin(run.leanRadians)) * 2.8 * run.height,
        });
    }
    const laid = layYards([watchpost], () => 0);
    const [x, , z] = laid.towers[0].position;
    const tower = { x, z };
    solids.push({ from: tower, to: tower, half: towerCollider.shape.radius });
    //  The yard's own solids where the game lays them: the hut's walls and
    //  the gate's posts, on flat ground.
    for (const wall of laid.walls) {
        const at = { x: wall.position[0], z: wall.position[2] };
        solids.push({
            from: at,
            to: at,
            half: Math.hypot(wall.size[0], wall.size[2]) / 2,
        });
    }
    for (const post of laid.posts) {
        const at = { x: post[0], z: post[2] };
        solids.push({ from: at, to: at, half: gatePosts.radius });
    }
    for (const run of listFallenRuns(watchpost)) {
        const at = placeInYard(watchpost, run);
        solids.push({ from: at, to: at, half: 2.1 });
    }
    for (const stump of listStumps(watchpost))
        solids.push({ from: stump, to: stump, half: 0.5 });
    return solids;
}

/** Points every half metre along the yard-frame way `points`. */
function walk(points: readonly YardPoint[]) {
    const steps: { x: number; z: number }[] = [];
    for (let index = 0; index + 1 < points.length; index++) {
        const from = placeInYard(watchpost, points[index]);
        const to = placeInYard(watchpost, points[index + 1]);
        const count = Math.ceil(
            measureLength(to.x - from.x, to.z - from.z) / 0.5,
        );
        for (let step = 0; step <= count; step++)
            steps.push({
                x: from.x + ((to.x - from.x) * step) / count,
                z: from.z + ((to.z - from.z) * step) / count,
            });
    }
    return steps;
}

/** The nearest solid's clearance along `points`, and where. */
function readTightest(points: readonly YardPoint[]) {
    const solids = listSolids();
    let tightest = Infinity;
    for (const step of walk(points))
        for (const solid of solids)
            tightest = Math.min(tightest, measureClearance(step, solid));
    return tightest;
}

describe("the watchpost's yard, walked", () => {
    it("lets a body through the gate from the track to the yard", () => {
        expect(
            readTightest([
                { right: 0, ahead: 40 },
                { right: 0, ahead: watchpost.yardRadius },
                { right: 5, ahead: 6 },
            ]),
        ).toBeGreaterThan(bodyRadius);
    });

    it("lets a body through the breach from the stand behind to the chest", () => {
        expect(
            readTightest([
                { right: 0, ahead: -30 },
                { right: 0, ahead: -watchpost.yardRadius },
                // Pass the tower on the breach side, then approach the hut.
                { right: 0, ahead: -5 },
                {
                    right: watchpost.chest.right,
                    ahead: watchpost.chest.ahead + 2.4,
                },
            ]),
        ).toBeGreaterThan(bodyRadius);
    });

    it("leaves a 5.5 m sidestep around the guardian before the tower", () => {
        const loop: YardPoint[] = [];
        for (let step = 0; step <= 48; step++) {
            const turn = (step * Math.PI) / 24;
            loop.push({
                right: watchpost.guardian.right + 5.5 * sine(turn),
                ahead: watchpost.guardian.ahead + 5.5 * cosine(turn),
            });
        }
        expect(readTightest(loop)).toBeGreaterThan(bodyRadius);
    });

    it("keeps the gate-to-fire walk clear of the tower", () => {
        expect(
            readTightest([
                { right: 0, ahead: 40 },
                { right: 0, ahead: watchpost.yardRadius },
                { right: 0, ahead: 0 },
                { right: 6, ahead: 0 },
            ]),
        ).toBeGreaterThan(bodyRadius);
    });

    it("keeps the worn route from the gate to the strongbox clear", () => {
        expect(readTightest(listStrongboxWay(watchpost))).toBeGreaterThan(
            bodyRadius,
        );
    });

    it("lets the patrol walk its whole loop", () => {
        const loop: YardPoint[] = [];
        for (let index = 0; index <= 72; index++) {
            const angle = (index / 72) * Math.PI * 2;
            loop.push({
                right: watchpost.patrol.radius * sine(angle),
                ahead: watchpost.patrol.radius * cosine(angle),
            });
        }
        expect(readTightest(loop)).toBeGreaterThan(bodyRadius);
    });
});
