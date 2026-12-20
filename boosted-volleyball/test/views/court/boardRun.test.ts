// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    readArenaNumbers,
    type ArenaNumbers,
} from "../../../src/arena/dimensions";
import { readCurveRadius } from "../../../src/arena/surface";
import { tuningDefaults, tuningEntries } from "../../../src/tuning/defaults";
import {
    measureBoardRun,
    measureFromJoint,
    measureJointOffset,
    readBoardRunShape,
    readPanelIndex,
    type BoardRunShape,
} from "../../../src/views/court/boardRun";
import {
    buildCourtFaces,
    buildCurvedCourt,
    FaceKind,
} from "../../../src/views/court/courtShape";

const spacing = 4;
const defaults = readArenaNumbers(tuningDefaults);

/** The court for a row: flat or curved, with this corner cut, at the
 *  default size or the sliders' least or most. */
function readCourt(
    curve: number,
    cornerCut: number,
    size: "default" | "min" | "max" = "default",
): ArenaNumbers {
    const sized =
        size === "default"
            ? defaults
            : {
                  ...defaults,
                  length: tuningEntries.arenaLength[size],
                  width: tuningEntries.arenaWidth[size],
              };
    return { ...sized, cornerCut, curveRadius: curve };
}

const rows: [string, ArenaNumbers][] = [
    ...[0, 2.56, 6].flatMap((curve) =>
        [0, 0.5, 1.5, 1.6, 8, 12, 14].flatMap((cut) =>
            (["default", "min", "max"] as const).map(
                (size) =>
                    [
                        `${curve ? `curve ${curve}` : "flat"}, cut ${cut}, ${size} size`,
                        readCourt(curve, cut, size),
                    ] as [string, ArenaNumbers],
            ),
        ),
    ),
    //  A narrow court whose corner walls meet on each end's centreline,
    //  and either side of where the end's straight stretch closes.
    ["30 m wide, cut 14, curve 6", { ...readCourt(6, 14), width: 30 }],
    [
        "30 m wide, cut 13.5, curve 2.56",
        { ...readCourt(2.56, 13.5), width: 30 },
    ],
    ["30 m wide, cut 14, curve 2.56", { ...readCourt(2.56, 14), width: 30 }],
    ["30 m wide, cut 14, flat", { ...readCourt(0, 14), width: 30 }],
];

function readShape(numbers: ArenaNumbers) {
    return readBoardRunShape(numbers, readCurveRadius(numbers), spacing);
}

/** The point of the top line `run` metres from the side's middle, built
 *  piece by piece in the +x, +z quarter, and the way into the court there,
 *  across the ground. */
function placeOnLine(run: number, shape: BoardRunShape) {
    const { sideEnd, endStart, cornerLength, radius: r } = shape;
    const pieces: ((s: number) => [number, number, number, number])[] = [];
    const lengths: number[] = [];
    const add = (
        length: number,
        at: (s: number) => [number, number, number, number],
    ) => {
        lengths.push(length);
        pieces.push(at);
    };
    add(sideEnd[0], (s) => [s, sideEnd[1] + r, 0, -1]);
    add((r * Math.PI) / 4, (s) => {
        const angle = s / Math.max(r, 1e-9);
        return [
            sideEnd[0] + r * Math.sin(angle),
            sideEnd[1] + r * Math.cos(angle),
            -Math.sin(angle),
            -Math.cos(angle),
        ];
    });
    add(cornerLength, (s) => [
        sideEnd[0] + r * Math.SQRT1_2 + s * Math.SQRT1_2,
        sideEnd[1] + r * Math.SQRT1_2 - s * Math.SQRT1_2,
        -Math.SQRT1_2,
        -Math.SQRT1_2,
    ]);
    add((r * Math.PI) / 4, (s) => {
        const angle = Math.PI / 4 + s / Math.max(r, 1e-9);
        return [
            endStart[0] + r * Math.sin(angle),
            endStart[1] + r * Math.cos(angle),
            -Math.sin(angle),
            -Math.cos(angle),
        ];
    });
    add(endStart[1], (s) => [endStart[0] + r, endStart[1] - s, -1, 0]);
    let left = run;
    for (const [index, length] of lengths.entries()) {
        if (left <= length || index === lengths.length - 1)
            return pieces[index]?.(Math.min(left, length)) ?? [0, 0, 0, 0];
        left -= length;
    }
    return [0, 0, 0, 0];
}

/** The joints of one quarter line, in order of run. */
function listJoints(shape: BoardRunShape) {
    return [
        ...Array.from({ length: shape.sideJoints + 1 }, (_, i) => i * spacing),
        shape.meeting,
        ...Array.from(
            { length: shape.endJoints + 1 },
            (_, j) => shape.quarter - j * spacing,
        ),
    ].sort((p, q) => p - q);
}

describe("readBoardRunShape", () => {
    it.each(rows)(
        "puts a joint in each corner's middle and none nearer it than a metre, %s",
        (_, numbers) => {
            const shape = readShape(numbers);
            const joints = listJoints(shape);
            for (let index = 1; index < joints.length; index++) {
                const gap = (joints[index] ?? 0) - (joints[index - 1] ?? 0);
                expect(gap).toBeGreaterThanOrEqual(1 - 1e-9);
                expect(gap).toBeLessThanOrEqual(spacing + 1 + 1e-9);
            }
            for (const joint of joints)
                expect(measureFromJoint(joint, shape)).toBeCloseTo(0, 9);
            //  The meeting joint stands on the corner: on its wall or its arc.
            const [x, z] = placeOnLine(shape.meeting, shape);
            expect(x).toBeGreaterThan(shape.sideEnd[0] - 1e-9);
            expect(z).toBeGreaterThan(shape.endStart[1] - 1e-9);
        },
    );
});

describe("the panels between the joints", () => {
    it.each(rows)(
        "measures the run less its nearest joint, signed, %s",
        (_, numbers) => {
            const shape = readShape(numbers);
            const joints = listJoints(shape);
            for (let step = 0; step <= 2000; step++) {
                const run = (shape.quarter * step) / 2000;
                const offset = measureJointOffset(run, shape);
                expect(Math.abs(offset)).toBeCloseTo(
                    measureFromJoint(run, shape),
                    9,
                );
                const nearest = Math.min(
                    ...joints.map((joint) => Math.abs(run - joint)),
                );
                expect(Math.abs(offset)).toBeCloseTo(nearest, 9);
                expect(
                    joints.some(
                        (joint) => Math.abs(run - offset - joint) < 1e-9,
                    ),
                ).toBe(true);
            }
        },
    );

    it.each(rows)(
        "measures midway between two joints from the one below, %s",
        (_, numbers) => {
            const shape = readShape(numbers);
            const joints = listJoints(shape);
            for (let index = 1; index < joints.length; index++) {
                const from = joints[index - 1] ?? 0;
                const to = joints[index] ?? 0;
                expect(measureJointOffset((from + to) / 2, shape)).toBeCloseTo(
                    (to - from) / 2,
                    9,
                );
            }
        },
    );

    it.each(rows)(
        "numbers each panel by the joints below it, %s",
        (_, numbers) => {
            const shape = readShape(numbers);
            const joints = listJoints(shape);
            joints.forEach((joint, index) => {
                if (joint > 1e-3)
                    expect(readPanelIndex(joint - 1e-3, shape)).toBe(index);
                if (joint < shape.quarter - 1e-3)
                    expect(readPanelIndex(joint + 1e-3, shape)).toBe(index + 1);
            });
            //  A joint belongs to the panel above it.
            joints.forEach((joint, index) =>
                expect(readPanelIndex(joint, shape)).toBe(index + 1),
            );
            //  One number across each panel, end to end.
            for (let index = 1; index < joints.length; index++) {
                const from = joints[index - 1] ?? 0;
                const to = joints[index] ?? 0;
                const values = new Set(
                    [0.1, 0.3, 0.5, 0.7, 0.9].map((share) =>
                        readPanelIndex(from + (to - from) * share, shape),
                    ),
                );
                expect([...values]).toEqual([index]);
            }
        },
    );
});

describe("measureBoardRun", () => {
    it.each(rows)(
        "reads back the run of every point on the line, down its column too, %s",
        (_, numbers) => {
            const shape = readShape(numbers);
            const r = shape.radius;
            for (let run = 0; run <= shape.quarter; run += 0.05) {
                const [x, z, inX, inZ] = placeOnLine(run, shape);
                //  Down the curved foot, in from the line by the bend.
                for (const y of r > 0 ? [r, 2, 1, 0.4] : [1]) {
                    const inset =
                        r > 0 ? r - Math.sqrt(r ** 2 - (r - y) ** 2) : 0;
                    for (const [sx, sz] of [
                        [1, 1],
                        [-1, 1],
                        [1, -1],
                        [-1, -1],
                    ] as const)
                        expect(
                            measureBoardRun(
                                sx * (x + inX * inset),
                                sz * (z + inZ * inset),
                                shape,
                            ),
                        ).toBeCloseTo(run, 6);
                }
            }
        },
    );

    it.each(rows.filter(([, numbers]) => numbers.curveRadius > 0))(
        "changes no faster than the drawn shell's foot, %s",
        (_, numbers) => {
            const shape = readShape(numbers);
            const court = buildCurvedCourt(numbers);
            if (!court) throw new Error("No curved court.");
            const r = shape.radius;
            for (const { corners, isFoot } of court.pieces) {
                if (!isFoot) continue;
                for (const [index, from] of corners.entries()) {
                    const to = corners[(index + 1) % corners.length] ?? from;
                    //  Above the kick band, where joints are drawn.
                    if (Math.min(from[1], to[1]) < 1.2) continue;
                    let last: { x: number; z: number; run: number } | undefined;
                    for (let step = 0; step <= 20; step++) {
                        const t = step / 20;
                        const x = from[0] + (to[0] - from[0]) * t;
                        const z = from[2] + (to[2] - from[2]) * t;
                        const run = measureBoardRun(x, z, shape);
                        if (last) {
                            const moved = Math.hypot(x - last.x, z - last.z);
                            //  Lower on the bend a column stands nearer the
                            //  corner's centre, where the run turns faster.
                            const rate = r / Math.sqrt(r ** 2 - (r - 1.2) ** 2);
                            expect(
                                Math.abs(run - last.run),
                            ).toBeLessThanOrEqual(moved * rate + 1e-3);
                        }
                        last = { x, z, run };
                    }
                }
                //  The shell's top row stands on the line: the radius out
                //  from the core.
                for (const point of corners)
                    if (point[1] > r - 1e-6)
                        expect(
                            measureCoreGap(point[0], point[2], shape),
                        ).toBeCloseTo(r, 2);
            }
        },
    );

    it.each(rows.filter(([, numbers]) => numbers.curveRadius === 0))(
        "changes no faster than the flat walls themselves, %s",
        (_, numbers) => {
            const shape = readShape(numbers);
            for (const face of buildCourtFaces(numbers)) {
                if (
                    face.kind !== FaceKind.Wall &&
                    face.kind !== FaceKind.Corner
                )
                    continue;
                const low = face.corners.filter((point) => point[1] < 1e-6);
                const [from, to] = low;
                if (!from || !to) continue;
                let last: number | undefined;
                const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
                for (let step = 0; step <= 400; step++) {
                    const t = step / 400;
                    const run = measureBoardRun(
                        from[0] + (to[0] - from[0]) * t,
                        from[2] + (to[2] - from[2]) * t,
                        shape,
                    );
                    if (last !== undefined)
                        expect(Math.abs(run - last)).toBeLessThanOrEqual(
                            length / 400 + 1e-9,
                        );
                    last = run;
                }
            }
        },
    );

    it("gives two points 0.1 mm apart either side of a projection tie the same run", () => {
        const numbers = { ...readCourt(2.56, 0), width: 49.5 };
        const shape = readShape(numbers);
        //  Two samples 0.07 mm apart, either side of a point where an
        //  older projection tied.
        const near = measureBoardRun(37.1955863, 23.9455863, shape);
        const far = measureBoardRun(37.1956358, 23.9455367, shape);
        expect(Math.abs(near - far)).toBeLessThan(1e-3);
    });
});

/** How far `x`, `z` stands out from the core's outline in plan. */
function measureCoreGap(x: number, z: number, shape: BoardRunShape) {
    const { sideEnd, endStart } = shape;
    const ax = Math.abs(x);
    const az = Math.abs(z);
    const toSegment = (x0: number, z0: number, x1: number, z1: number) => {
        const dx = x1 - x0;
        const dz = z1 - z0;
        const share = Math.min(
            Math.max(
                ((ax - x0) * dx + (az - z0) * dz) /
                    Math.max(dx * dx + dz * dz, 1e-12),
                0,
            ),
            1,
        );
        return Math.hypot(ax - x0 - dx * share, az - z0 - dz * share);
    };
    return Math.min(
        toSegment(0, sideEnd[1], sideEnd[0], sideEnd[1]),
        toSegment(sideEnd[0], sideEnd[1], endStart[0], endStart[1]),
        toSegment(endStart[0], endStart[1], endStart[0], 0),
    );
}
