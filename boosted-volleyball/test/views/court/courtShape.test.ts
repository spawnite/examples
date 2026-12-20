// @vitest-environment node
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    ArenaPart,
    buildArena,
    readArenaNumbers,
    readBoxTurn,
    type ArenaBox,
    type ArenaNumbers,
} from "../../../src/arena/dimensions";
import {
    buildArenaSurface,
    measureShell,
    readCurveRadius,
    readFlatWallTop,
} from "../../../src/arena/surface";
import { tuningDefaults, tuningEntries } from "../../../src/tuning/defaults";
import {
    buildCourtFaces,
    buildCurvedCourt,
    buildNetPanes,
    buildNetWall,
    FaceKind,
    measureArea,
    type CourtFace,
} from "../../../src/views/court/courtShape";

const defaults = readArenaNumbers(tuningDefaults);

function readEnds(end: "min" | "max"): ArenaNumbers {
    return {
        length: tuningEntries.arenaLength[end],
        width: tuningEntries.arenaWidth[end],
        netHeight: tuningEntries.netHeight[end],
        roofHeight: tuningEntries.roofHeight[end],
        cornerCut: tuningEntries.cornerCut[end],
        topEdge: tuningEntries.topEdge[end],
        netThickness: tuningEntries.netThickness[end],
        curveRadius: tuningEntries.curveRadius[end],
    };
}

const shapes: [string, ArenaNumbers][] = [
    ["the defaults", defaults],
    ["every slider at its least", readEnds("min")],
    ["every slider at its most", readEnds("max")],
    ["square corners and top edges", { ...defaults, cornerCut: 0, topEdge: 0 }],
    [
        "the smallest court with the largest cuts and the highest net",
        {
            ...readEnds("min"),
            cornerCut: tuningEntries.cornerCut.max,
            topEdge: tuningEntries.topEdge.max,
            netHeight: tuningEntries.netHeight.max,
        },
    ],
];

const local = new Vector3();
const turn = new Quaternion();

function isInside(box: ArenaBox, point: Vector3) {
    turn.copy(readBoxTurn(box)).invert();
    local
        .set(
            point.x - box.position[0],
            point.y - box.position[1],
            point.z - box.position[2],
        )
        .applyQuaternion(turn);
    return (
        Math.abs(local.x) <= box.size[0] / 2 &&
        Math.abs(local.y) <= box.size[1] / 2 &&
        Math.abs(local.z) <= box.size[2] / 2
    );
}

/** The shell's boxes: what the court's faces bound, the net wall and the
 *  car barrier aside. */
function readShell(numbers: ArenaNumbers) {
    return buildArena(numbers).colliders.filter(
        (box) =>
            box.part !== ArenaPart.NetWall && box.part !== ArenaPart.CarBarrier,
    );
}

function findCentre(face: CourtFace) {
    const sum = face.corners.reduce(
        (total, p) => total.add(new Vector3(...p)),
        new Vector3(),
    );
    return sum.divideScalar(face.corners.length);
}

describe("the net wall", () => {
    it.each(shapes)(
        "spans the free inside up to its top and no further, for %s",
        (_name, numbers) => {
            const outline = buildNetWall(numbers);
            expect(outline.length).toBeGreaterThanOrEqual(4);
            const shell = readShell(numbers);
            //  Wound to face +x, which the view's panes rely on to face
            //  their halves.
            const [a, b, c] = outline.map((p) => new Vector3(...p));
            if (!a || !b || !c) throw new Error("no outline");
            const facing = b.clone().sub(a).cross(c.clone().sub(a));
            expect(facing.x).toBeGreaterThan(0);
            const top = Math.max(...outline.map((p) => p[1]));
            expect(top).toBeCloseTo(numbers.netHeight, 6);
            for (const p of outline) {
                expect(p[0]).toBeCloseTo(0, 9);
                //  Nudged toward the middle, no corner is inside a box.
                const point = new Vector3(...p).lerp(
                    new Vector3(0, numbers.netHeight / 2, 0),
                    0.001,
                );
                expect(shell.some((box) => isInside(box, point))).toBe(false);
            }
            //  It reaches the side walls at the floor, or on a curved court
            //  the foot of their curves, within the cutting planes' step.
            const floorZ = outline
                .filter((p) => p[1] < 1e-6)
                .map((p) => Math.abs(p[2]));
            const curve = readCurveRadius(numbers);
            expect(
                Math.abs(Math.max(...floorZ) - (numbers.width / 2 - curve)),
            ).toBeLessThanOrEqual(0.06 * curve + 1e-6);
        },
    );
});

describe("the net wall's panes", () => {
    it.each(
        (["min", "max"] as const).map((end) => [
            end,
            { ...defaults, netThickness: tuningEntries.netThickness[end] },
        ]),
    )(
        "stand on its collider's faces and face their own halves, at the %s thickness",
        (_end, numbers) => {
            const panes = buildNetPanes(numbers);
            expect(panes).toHaveLength(2);
            for (const pane of panes) {
                const side = Math.sign(pane.normal[0]);
                for (const p of pane.corners)
                    expect(p[0]).toBeCloseTo(
                        (side * numbers.netThickness) / 2,
                        9,
                    );
                const [a, b, c] = pane.corners.map((p) => new Vector3(...p));
                if (!a || !b || !c) throw new Error("no pane");
                const facing = b.clone().sub(a).cross(c.clone().sub(a));
                expect(Math.sign(facing.x)).toBe(side);
            }
            expect(
                panes
                    .map((pane) => Math.sign(pane.normal[0]))
                    .sort((a, b) => a - b),
            ).toEqual([-1, 1]);
        },
    );
});

describe("the court's faces", () => {
    it.each(shapes)(
        "lie on the inner faces of the arena's boxes, for %s",
        (_name, numbers) => {
            const shell = readShell(numbers);
            const faces = buildCourtFaces(numbers);
            //  The floor, the roof and the four walls stand at every size.
            const kinds = faces.map((face) => face.kind);
            expect(kinds.filter((k) => k === FaceKind.Floor)).toHaveLength(1);
            expect(kinds.filter((k) => k === FaceKind.Roof)).toHaveLength(1);
            expect(kinds.filter((k) => k === FaceKind.Wall)).toHaveLength(4);
            //  And a corner wall or a top edge wherever its slider cuts one.
            expect(kinds.filter((k) => k === FaceKind.Corner)).toHaveLength(
                numbers.cornerCut > 0 ? 4 : 0,
            );
            expect(kinds.filter((k) => k === FaceKind.TopEdge)).toHaveLength(
                numbers.topEdge > 0 ? 4 : 0,
            );
            for (const face of faces) {
                //  Each corner and the middle: a centimetre out is inside a
                //  box, a centimetre in is inside none.
                const points = [
                    ...face.corners.map((p) => new Vector3(...p)),
                    findCentre(face),
                ];
                const outward = new Vector3(...face.normal);
                const middle = findCentre(face);
                for (const point of [middle]) {
                    const out = point.clone().addScaledVector(outward, 0.01);
                    const inn = point.clone().addScaledVector(outward, -0.01);
                    expect(shell.some((box) => isInside(box, out))).toBe(true);
                    expect(shell.some((box) => isInside(box, inn))).toBe(false);
                }
                for (const point of points) {
                    //  No corner pokes into a box by more than a millimetre.
                    const inn = point.clone().addScaledVector(outward, -0.001);
                    const buried = shell.filter((box) =>
                        isInside(box, inn.clone().lerp(middle, 0.001)),
                    );
                    expect(buried).toEqual([]);
                }
            }
        },
    );

    it("are one floor, one roof, four walls, four corners and four top edges at the defaults", () => {
        const kinds = buildCourtFaces(defaults).map((face) => face.kind);
        const count = (kind: FaceKind) =>
            kinds.filter((k) => k === kind).length;
        expect(count(FaceKind.Floor)).toBe(1);
        expect(count(FaceKind.Roof)).toBe(1);
        expect(count(FaceKind.Wall)).toBe(4);
        expect(count(FaceKind.Corner)).toBe(4);
        expect(count(FaceKind.TopEdge)).toBe(4);
    });

    it("cut the floor's corners as the corner walls do", () => {
        const floor = buildCourtFaces(defaults).find(
            (face) => face.kind === FaceKind.Floor,
        );
        const { length, width, cornerCut } = defaults;
        //  The rectangle less four right triangles of side `cornerCut`.
        expect(measureArea(floor?.corners ?? [])).toBeCloseTo(
            length * width - 2 * cornerCut * cornerCut,
            6,
        );
    });
});

describe("the curved court", () => {
    const numbers = { ...defaults, curveRadius: 2.56 };
    const court = buildCurvedCourt(numbers);
    const surface = buildArenaSurface(numbers);

    it("is none at a radius of 0, where the flat faces are drawn", () => {
        expect(buildCurvedCourt({ ...defaults, curveRadius: 0 })).toBeNull();
    });

    it("ends the sand where the curves start, the radius in from every wall", () => {
        const floor = court?.floor ?? [];
        expect(floor).toHaveLength(8);
        for (const [x, y, z] of floor) {
            expect(y).toBe(0);
            expect(Math.abs(x)).toBeLessThanOrEqual(
                numbers.length / 2 - 2.56 + 1e-9,
            );
            expect(Math.abs(z)).toBeLessThanOrEqual(
                numbers.width / 2 - 2.56 + 1e-9,
            );
            const hit = measureShell(surface, { x, y, z });
            expect(Math.abs(hit.clearance)).toBeLessThan(1e-9);
        }
    });

    it("draws every other piece on the surface, the foot curves under the radius", () => {
        const pieces = court?.pieces ?? [];
        expect(pieces.some(({ isFoot }) => isFoot)).toBe(true);
        for (const { corners, isFoot } of pieces)
            for (const [x, y, z] of corners) {
                const hit = measureShell(surface, { x, y, z });
                expect(Math.abs(hit.clearance)).toBeLessThan(1e-9);
                if (isFoot) expect(y).toBeLessThanOrEqual(2.56 + 1e-9);
            }
    });

    //  The glass picks its side by the way its triangles face, so one
    //  wound the other way would draw the outside's lattice to a player
    //  inside. Each is fanned from its first corner, as it is drawn.
    it("winds every piece to face into the court", () => {
        const pieces = court?.pieces ?? [];
        expect(pieces.length).toBeGreaterThan(0);
        for (const { corners } of pieces) expectFacing(corners, 1);
    });
});

describe("the flat court's faces", () => {
    //  The glass turns them round before it draws them.
    it("are wound to face out of the court", () => {
        for (const { corners } of buildCourtFaces({
            ...defaults,
            curveRadius: 0,
        }))
            expectFacing(corners, -1);
    });
});

/** Checks each triangle fanned from `corners` faces the middle of the
 *  court, 1, or away from it, -1. */
function expectFacing(
    corners: readonly (readonly [number, number, number])[],
    way: 1 | -1,
) {
    const points = corners.map((corner) => new Vector3(...corner));
    const [first] = points;
    if (!first) throw new Error("a piece with no corners");
    const middle = new Vector3(0, defaults.roofHeight / 2, 0);
    for (let i = 1; i + 1 < points.length; i++) {
        const [b, c] = [points[i], points[i + 1]];
        if (!b || !c) continue;
        const facing = b.clone().sub(first).cross(c.clone().sub(first));
        if (facing.length() < 1e-9) continue;
        expect(way * facing.dot(middle.clone().sub(first))).toBeGreaterThan(0);
    }
}

describe("the walls' flat top", () => {
    //  The end stands stand this tall: below it every piece of the shell
    //  must stand upright, at the default court and at both ends of every
    //  slider.
    it("finds only upright faces below the walls' flat top", () => {
        for (const ends of [defaults, readEnds("min"), readEnds("max")]) {
            //  The flat court draws no curves, so each case keeps a curve.
            const numbers = {
                ...ends,
                curveRadius: Math.max(ends.curveRadius, 1),
            };
            const curved = buildCurvedCourt(numbers);
            expect(curved).not.toBeNull();
            const top = readFlatWallTop(numbers);
            let below = 0;
            for (const piece of curved?.pieces ?? [])
                piece.corners.forEach((corner, at) => {
                    if (piece.isFoot || corner[1] >= top - 1e-6) return;
                    below++;
                    const normal = piece.normals[at] ?? [0, 1, 0];
                    expect(Math.abs(normal[1])).toBeLessThan(0.02);
                });
            expect(below).toBeGreaterThan(0);
        }
    });
});
