// @vitest-environment node
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { Quaternion, type Object3D } from "three";
import { dressKeeper, sweepKeeper, type SweptFrame } from "./keeperPoses";

//  The keeper's poses read by the engine's pose check: every clip he
//  loads, each gun's held states at three aims, its actions and kick,
//  through the game's own pose stack. A drawn bone off its length fails.
//  A gating joint past its range is a ratchet on keeperPoses.baseline.json,
//  today's excess by case and joint, each case naming its issue: a joint
//  the baseline does not list fails past its range, a listed one fails
//  where it grows, and one that shrinks fails until the baseline is
//  written again, so a fix tightens it in its own pull request. Skin and
//  the report-only angles are read, not gated.
//  POSE_STRAIN_REPORT=<file> writes every frame's worst reads as JSON, and
//  POSE_STRAIN_BASELINE=write writes the baseline from this run.

/** Degrees a listed joint may grow past its baseline, and a joint off the
 *  list may pass its range by, before it fails: the read's own noise
 *  across a run is under a tenth of a degree. */
const toleranceDegrees = 2;
/** How far off its rest length a drawn bone may read. */
const lengthTolerance = 0.01;
const baselineFile = join(import.meta.dirname, "keeperPoses.baseline.json");

/** Today's excess past range by case and joint, and each case's issue. */
interface Baseline {
    issues: Record<string, string>;
    excess: Record<string, Record<string, number>>;
}

/** The worst excess past range of each gating joint in each case. */
function readExcess(swept: readonly SweptFrame[]) {
    const excess: Record<string, Record<string, number>> = {};
    for (const { case: label, strain } of swept)
        for (const read of strain.joints) {
            if (read.reportOnly || read.overDegrees <= 0) continue;
            const joint = `${read.bone}.${read.angle}`;
            const row = (excess[label] ??= {});
            row[joint] = Math.max(row[joint] ?? 0, read.overDegrees);
        }
    return excess;
}

/** Degrees the turn between two neighbouring joints of a forearm's skin,
 *  from the upper arm through the twist nodes to the hand, may change in
 *  one 60th of a second. A turn the clip keys moves under it; a twist
 *  node's share that flips, as one does where the forearm's turn passes
 *  180 degrees, moves 90 (scripts/woodsman/twist.ts). */
const twistJumpDegrees = 30;
const twistStations = 4;
/** `degrees` as the same turn between -180 and 180. */
const wrapDegrees = (degrees: number) =>
    ((((degrees + 180) % 360) + 360) % 360) - 180;

/** Each forearm's skin joints in order, from the upper arm to the hand. */
const forearmLinks = (["Left", "Right"] as const).map((side) => [
    `${side}Arm`,
    ...Array.from(
        { length: twistStations + 1 },
        (_, station) => `${side}ForeArmTwist${station}`,
    ),
    `${side}Hand`,
]);

/** Reads each frame's turn about its own line of every forearm skin joint
 *  against the one before it, from rest, and keeps the largest change
 *  from one frame to the next within a case. */
function createTwistReader(scene: Object3D) {
    const nodes = new Map<string, Object3D>();
    scene.traverse((node) => {
        if (node.name && !nodes.has(node.name)) nodes.set(node.name, node);
    });
    const node = (name: string) => {
        const found = nodes.get(name);
        if (!found) throw new Error(`The keeper has no node named ${name}.`);
        return found;
    };
    const parentTurn = new Quaternion();
    const childTurn = new Quaternion();
    const relative = (above: string, below: string, into: Quaternion) =>
        into
            .copy(node(above).getWorldQuaternion(parentTurn).invert())
            .multiply(node(below).getWorldQuaternion(childTurn));
    const pairs = forearmLinks.flatMap((chain) =>
        chain.slice(1).map((below, index) => [chain[index], below] as const),
    );
    scene.updateMatrixWorld(true);
    const rests = pairs.map(([above, below]) =>
        relative(above, below, new Quaternion()).invert(),
    );
    const turn = new Quaternion();
    const read = () =>
        pairs.map(([above, below], index) => {
            relative(above, below, turn).premultiply(rests[index]);
            return wrapDegrees(
                (2 * Math.atan2(turn.y, turn.w) * 180) / Math.PI,
            );
        });
    let last: { run: string; degrees: number[] } | null = null;
    const jumps: string[] = [];
    const onPosed = (run: string, at: string) => {
        const degrees = read();
        if (last?.run === run)
            degrees.forEach((now, index) => {
                const change = Math.abs(
                    wrapDegrees(now - last!.degrees[index]),
                );
                const jump = `${at}: ${pairs[index].join(" to ")}`;
                if (change > twistJumpDegrees)
                    jumps.push(
                        `${jump} turned ${change.toFixed(1)}° in a frame`,
                    );
            });
        last = { run, degrees };
    };
    return { onPosed, jumps };
}

let frames: SweptFrame[];
let twistJumps: string[];
beforeAll(async () => {
    const keeper = await dressKeeper();
    try {
        const twist = createTwistReader(keeper.body.vrm.scene);
        frames = sweepKeeper(keeper, undefined, twist.onPosed);
        twistJumps = twist.jumps;
    } finally {
        keeper.body.undress();
        keeper.world.destroy();
    }
    const report = process.env["POSE_STRAIN_REPORT"];
    if (report)
        writeFileSync(
            report,
            JSON.stringify(
                frames.map(({ case: label, seconds, strain }) => ({
                    case: label,
                    seconds: Math.round(seconds * 1000) / 1000,
                    joints: strain.joints
                        .filter((read) => read.overDegrees > 0)
                        .map((read) => ({
                            bone: read.bone,
                            angle: read.angle,
                            degrees: Math.round(read.degrees * 10) / 10,
                            min: read.minDegrees,
                            max: read.maxDegrees,
                            over: Math.round(read.overDegrees * 10) / 10,
                        })),
                    lengths: strain.lengths
                        .filter((read) => Math.abs(read.ratio - 1) > 1e-3)
                        .map((read) => ({
                            bone: read.bone,
                            ratio: read.ratio,
                        })),
                    stackLengths: strain.stackLengths
                        .filter((read) => Math.abs(read.ratio - 1) > 1e-3)
                        .map((read) => ({
                            bone: read.bone,
                            ratio: read.ratio,
                            mm:
                                Math.round(
                                    (read.posedMetres - read.restMetres) *
                                        10000,
                                ) / 10,
                        })),
                    squashed: [...strain.skin]
                        .sort((a, b) => a.squashRatio - b.squashRatio)
                        .slice(0, 4)
                        .map((read) => ({
                            region: read.region,
                            squash: Math.round(read.squashRatio * 100) / 100,
                            min: Math.round(read.minRatio * 100) / 100,
                            apart: read.jointsApart,
                        })),
                    skin: strain.skin.slice(0, 8).map((read) => ({
                        region: read.region,
                        ratio: Math.round(read.ratio * 100) / 100,
                        max: Math.round(read.maxRatio * 100) / 100,
                        squash: Math.round(read.squashRatio * 100) / 100,
                        apart: read.jointsApart,
                    })),
                })),
            ),
        );
}, 600_000);

describe("the keeper's poses", () => {
    it("reads every clip he loads and each gun's states, actions and kick", () => {
        expect(frames.length).toBeGreaterThan(100);
    });

    it("draws the raised revolver's three aims as three poses", () => {
        const hands = [-60, 0, 60].map((degrees) =>
            frames.find(
                ({ case: label }) => label === `revolver raised aim ${degrees}`,
            ),
        );
        const trunks = hands.map(
            (frame) =>
                frame?.strain.joints.find(
                    ({ bone, angle }) =>
                        bone === "trunk" && angle === "forwardRadians",
                )?.degrees,
        );
        expect(new Set(trunks.map((degrees) => degrees?.toFixed(0))).size).toBe(
            3,
        );
    });

    it("turns no forearm twist joint further than 30 degrees in a frame", () => {
        expect(twistJumps).toEqual([]);
    });

    it("draws every bone at its rest length", () => {
        const off = frames.flatMap(({ case: label, seconds, strain }) =>
            strain.lengths
                .filter((read) => Math.abs(read.ratio - 1) > lengthTolerance)
                .map(
                    (read) =>
                        `${label} at ${seconds.toFixed(2)} s: ${read.bone} at ${read.ratio.toFixed(3)} of its rest length`,
                ),
        );
        expect(off).toEqual([]);
    });

    it("turns no gating joint past its range further than the baseline lists", () => {
        const excess = readExcess(frames);
        const baseline = JSON.parse(
            readFileSync(baselineFile, "utf8"),
        ) as Baseline;
        if (process.env["POSE_STRAIN_BASELINE"] === "write") {
            const rounded = Object.fromEntries(
                Object.entries(excess).map(([label, row]) => [
                    label,
                    Object.fromEntries(
                        Object.entries(row)
                            .filter(([, degrees]) => degrees > toleranceDegrees)
                            .map(([joint, degrees]) => [
                                joint,
                                Math.ceil(degrees),
                            ]),
                    ),
                ]),
            );
            writeFileSync(
                baselineFile,
                `${JSON.stringify({ issues: baseline.issues, excess: rounded }, null, 4)}\n`,
            );
            return;
        }
        const faults: string[] = [];
        for (const [label, row] of Object.entries(excess))
            for (const [joint, degrees] of Object.entries(row)) {
                const listed = baseline.excess[label]?.[joint];
                if (degrees > (listed ?? 0) + toleranceDegrees)
                    faults.push(
                        `${label}: ${joint} ${degrees.toFixed(1)}° past its range, where the baseline lists ${listed ?? "none"}`,
                    );
            }
        for (const [label, row] of Object.entries(baseline.excess))
            for (const [joint, listed] of Object.entries(row))
                if ((excess[label]?.[joint] ?? 0) < listed - toleranceDegrees)
                    faults.push(
                        `${label}: ${joint} reads ${(excess[label]?.[joint] ?? 0).toFixed(1)}°, under the baseline's ${listed}: write the baseline again with POSE_STRAIN_BASELINE=write`,
                    );
        expect(faults).toEqual([]);
    });

    it("names an issue for each case the baseline lists", () => {
        const { issues, excess } = JSON.parse(
            readFileSync(baselineFile, "utf8"),
        ) as Baseline;
        const unnamed = Object.keys(excess).filter(
            (label) =>
                Object.keys(excess[label]).length > 0 &&
                !Object.entries(issues).some(([pattern]) =>
                    new RegExp(pattern).test(label),
                ),
        );
        expect(unnamed).toEqual([]);
    });
});
