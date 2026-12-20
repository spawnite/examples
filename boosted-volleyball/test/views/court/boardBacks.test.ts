// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    type ArenaNumbers,
    readArenaNumbers,
} from "../../../src/arena/dimensions";
import { Side } from "../../../src/rules/sides";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { readCurveRadius } from "../../../src/arena/surface";
import {
    buildBoardBacks,
    buildBoardCap,
    readBackHoles,
    readBacksShown,
    readCapSight,
    readInsideRail,
} from "../../../src/views/court/boardBacks";
import { readBoardTop } from "../../../src/views/court/boardRun";
import { createTransform, TransformTrait } from "@spawnite/engine";
import { it as worldIt } from "@spawnite/engine/testing";
import { Vector3 } from "three";
import { CarTrait } from "../../../src/car/car";
import { readShotSubjects } from "../../../src/views/camera/shotSubjects";
import { createLobbyShot } from "../../../src/views/camera/lobbyShot";
import {
    placeStageShot,
    readStageSubjects,
} from "../../../src/views/lobby/lobbyStage";
import {
    buildCourtFaces,
    curveSteps,
    cutFace,
    FaceKind,
    readOutsideCourt,
} from "../../../src/views/court/courtShape";

const numbers = readArenaNumbers(tuningDefaults);
const halfLength = numbers.length / 2;
const halfWidth = numbers.width / 2;

describe("readOutsideCourt", () => {
    const outside = readOutsideCourt(numbers);
    it.each([
        ["the court's middle", [0, 2, 0], false],
        ["an eye 0.1 m inside an end wall", [-halfLength + 0.1, 1.5, 0], false],
        ["an eye 3 m past a side wall", [0, 10, halfWidth + 3], true],
        ["the beach, 20 m past a side wall", [0, 1.6, halfWidth + 20], true],
        ["an eye 10 m over the roof", [0, numbers.roofHeight + 10, 0], true],
    ] as const)("measures %s", (_, at, isOutside) => {
        expect(outside([...at]) > 0).toBe(isOutside);
    });
});

/** Each triangle's corners and its normal attribute: one half's backs, or
 *  with no half the cap round the whole court. */
function readTriangles(side: Side | null, arena: ArenaNumbers = numbers) {
    const geometry =
        side === null ? buildBoardCap(arena) : buildBoardBacks(arena, side);
    const at = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const triangles = [];
    for (let i = 0; i < at.count; i += 3) {
        const corners = [0, 1, 2].map<[number, number, number]>((k) => [
            at.getX(i + k),
            at.getY(i + k),
            at.getZ(i + k),
        ]);
        triangles.push({
            corners,
            normal: [normal.getX(i), normal.getY(i), normal.getZ(i)],
        });
    }
    geometry.dispose();
    return triangles;
}

describe.each([Side.Orange, Side.Blue])("buildBoardBacks, %s", (side) => {
    const triangles = readTriangles(side);
    const top = readBoardTop(numbers);

    it("winds every face toward its normal, the cap up, and leaves the cap to its own mesh", () => {
        for (const { normal } of triangles) expect(normal[1]).toBe(0);
        const cap = readTriangles(null);
        expect(cap.length).toBeGreaterThan(0);
        for (const { corners, normal } of [...triangles, ...cap]) {
            const [a, b, c] = corners;
            const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
            const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
            const wound = [
                u[1] * v[2] - u[2] * v[1],
                u[2] * v[0] - u[0] * v[2],
                u[0] * v[1] - u[1] * v[0],
            ];
            const facing =
                wound[0] * normal[0] +
                wound[1] * normal[1] +
                wound[2] * normal[2];
            expect(facing).toBeGreaterThan(0);
        }
    });

    it("closes each corner: two backs meet at every top corner off the centre", () => {
        const faces = new Map<string, Set<string>>();
        for (const { corners, normal } of triangles) {
            if (normal[1] !== 0) continue;
            for (const p of corners) {
                if (Math.abs(p[1] - top) > 1e-4 || Math.abs(p[0]) < 1e-4)
                    continue;
                const key = p.map((v) => v.toFixed(3)).join(",");
                const seen = faces.get(key) ?? new Set();
                seen.add(normal.map((v) => v.toFixed(3)).join(","));
                faces.set(key, seen);
            }
        }
        expect(faces.size).toBeGreaterThan(0);
        for (const seen of faces.values()) expect(seen.size).toBe(2);
    });
});

it.each([
    ["the default court", numbers],
    ["the flat court", { ...numbers, curveRadius: 0 }],
    ["a 4 m curve", { ...numbers, curveRadius: 4 }],
    ["square corners", { ...numbers, cornerCut: 0 }],
    [
        "a 32 by 30 m court, square, on a 6 m curve",
        { ...numbers, length: 32, width: 30, cornerCut: 0, curveRadius: 6 },
    ],
    ["a 0.5 m corner cut the curve absorbs", { ...numbers, cornerCut: 0.5 }],
    [
        "a narrow court whose ends the curve absorbs",
        { ...numbers, width: 20, curveRadius: 6 },
    ],
])(
    "caps the ring from the rounded top line to the backs' top on %s",
    (_, arena) => {
        const top = readBoardTop(arena);
        //  Both halves' caps together, against the ring's area: the backs'
        //  top outline less the core's, grown by the curve.
        const capArea = readTriangles(null, arena)
            .filter(({ normal }) => normal[1] === 1)
            .reduce((sum, { corners: [a, b, c] }) => {
                const cross =
                    (b[0] - a[0]) * (c[2] - a[2]) -
                    (b[2] - a[2]) * (c[0] - a[0]);
                return sum + Math.abs(cross) / 2;
            }, 0);
        const outline = (grow: number) => {
            const points = buildCourtFaces(arena, { grow })
                .filter(
                    (face) =>
                        face.kind === FaceKind.Wall ||
                        face.kind === FaceKind.Corner,
                )
                .flatMap((face) => cutFace(face, { below: top }))
                .filter((p) => Math.abs(p[1] - top) < 1e-4)
                .map((p) => [p[0], p[2]] as const);
            const unique = points.filter(
                (p, index) =>
                    points.findIndex(
                        (q) =>
                            Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) <
                            1e-6,
                    ) === index,
            );
            //  Round the middle by the angle of each point's direction.
            const turned = unique
                .map((p) => ({ p, at: Math.atan2(p[1], p[0]) }))
                .sort((a, b) => a.at - b.at)
                .map(({ p }) => p);
            let area = 0;
            let perimeter = 0;
            turned.forEach((p, index) => {
                const q = turned[(index + 1) % turned.length] ?? p;
                area += (p[0] * q[1] - q[0] * p[1]) / 2;
                perimeter += Math.sqrt((q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2);
            });
            return { area: Math.abs(area), perimeter, points: turned };
        };
        const radius = readCurveRadius(arena);
        const core = outline(-radius);
        const ring =
            outline(0.3).area -
            (core.area + core.perimeter * radius + Math.PI * radius * radius);
        expect(capArea).toBeGreaterThan(ring * 0.995);
        expect(capArea).toBeLessThan(ring * 1.005);
        //  Every corner of the cap stands in the ring: no further out than
        //  the backs, and no nearer the core than the curve.
        const outside = readOutsideCourt(arena);
        const fromCore = ([x, , z]: readonly number[]) =>
            Math.min(
                ...core.points.map((p, index) => {
                    const q =
                        core.points[(index + 1) % core.points.length] ?? p;
                    const along = Math.min(
                        Math.max(
                            ((x - p[0]) * (q[0] - p[0]) +
                                (z - p[1]) * (q[1] - p[1])) /
                                ((q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 || 1),
                            0,
                        ),
                        1,
                    );
                    return Math.sqrt(
                        (x - p[0] - along * (q[0] - p[0])) ** 2 +
                            (z - p[1] - along * (q[1] - p[1])) ** 2,
                    );
                }),
            );
        for (const { corners, normal } of readTriangles(null, arena)) {
            if (normal[1] !== 1) continue;
            const [a, b, c] = corners;
            const cross =
                (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
            expect(Math.abs(cross)).toBeGreaterThan(1e-9);
            for (const p of corners) {
                expect(outside(p)).toBeLessThan(0.3 + 1e-4);
                //  The rail's chords cut inside the curve, at most a
                //  sixteenth of a right angle apart.
                expect(fromCore(p)).toBeGreaterThan(
                    radius * Math.cos(Math.PI / 4 / curveSteps) - 1e-4,
                );
            }
        }
        //  The cap's inner edge runs on the rail's chords and covers them:
        //  the core's outline grown by the curve, round each corner in the
        //  shell's steps between the two walls' normals.
        const rail: (readonly [number, number])[] = [];
        core.points.forEach((v, index) => {
            const count = core.points.length;
            const before = core.points[(index + count - 1) % count] ?? v;
            const after = core.points[(index + 1) % count] ?? v;
            const outward = (
                p: readonly [number, number],
                q: readonly [number, number],
            ) => {
                const size = Math.sqrt((q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2);
                return [(q[1] - p[1]) / size, -(q[0] - p[0]) / size] as const;
            };
            const n1 = outward(before, v);
            const n2 = outward(v, after);
            for (let step = 0; step <= curveSteps; step++) {
                const x = (curveSteps - step) * n1[0] + step * n2[0];
                const z = (curveSteps - step) * n1[1] + step * n2[1];
                const size = Math.sqrt(x * x + z * z);
                rail.push([
                    v[0] + (x / size) * radius,
                    v[1] + (z / size) * radius,
                ]);
            }
        });
        let railLength = 0;
        rail.forEach((p, index) => {
            const q = rail[(index + 1) % rail.length] ?? p;
            railLength += Math.sqrt((q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2);
        });
        const onRail = (p: readonly number[], q: readonly number[]) =>
            rail.some((a, index) => {
                const b = rail[(index + 1) % rail.length] ?? a;
                const run = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
                const off = (r: readonly number[]) =>
                    run < 1e-9
                        ? Math.sqrt((r[0] - a[0]) ** 2 + (r[2] - a[1]) ** 2)
                        : Math.abs(
                              (b[0] - a[0]) * (r[2] - a[1]) -
                                  (b[1] - a[1]) * (r[0] - a[0]),
                          ) / run;
                const share = (r: readonly number[]) =>
                    run < 1e-9
                        ? 0
                        : ((r[0] - a[0]) * (b[0] - a[0]) +
                              (r[2] - a[1]) * (b[1] - a[1])) /
                          run ** 2;
                return [p, q].every(
                    (r) =>
                        off(r) < 1e-4 &&
                        share(r) > -1e-4 &&
                        share(r) < 1 + 1e-4,
                );
            });
        const caps = readTriangles(null, arena).filter(
            ({ normal }) => normal[1] === 1,
        );
        const edges = caps.flatMap(({ corners: [a, b, c] }) => [
            [a, b],
            [b, c],
            [c, a],
        ]);
        const isSame = (p: readonly number[], q: readonly number[]) =>
            Math.abs(p[0] - q[0]) + Math.abs(p[2] - q[2]) < 1e-4;
        let innerLength = 0;
        for (const [p, q] of edges) {
            const shared = edges.filter(
                ([r, s]) =>
                    (isSame(p, r) && isSame(q, s)) ||
                    (isSame(p, s) && isSame(q, r)),
            ).length;
            if (shared > 1) continue;
            if (outside(p) > 0.3 - 1e-3 && outside(q) > 0.3 - 1e-3) continue;
            expect(onRail(p, q)).toBe(true);
            innerLength += Math.sqrt((q[0] - p[0]) ** 2 + (q[2] - p[2]) ** 2);
        }
        expect(innerLength).toBeCloseTo(railLength, 3);
    },
);

describe("the backs' gate", () => {
    const outside = readOutsideCourt(numbers);
    const pastEnd = [-(halfLength + 5), 2, 0] as const;
    const atEndWall = [-(halfLength - 1.6), 0.4, 0] as const;
    const overCourse = [-(halfLength + 3), 6, 0] as const;
    const midCourt = [0, 1, 0] as const;

    it("shows them to the chase from outside while its car stands in the court", () => {
        // The chase camera backed past an end wall, or swung past a side
        // wall by the ball camera: the wall reads solid, holed round the car.
        expect(
            readBacksShown(outside, {
                eye: pastEnd,
                framed: [atEndWall],
                isOwnView: true,
                isChase: true,
            }),
        ).toBe(true);
    });

    it("hides them from a shot of the player's view while what it frames stands in the court", () => {
        // The lobby's home or a setup shot from outside a wall, each framing
        // a car inside.
        expect(
            readBacksShown(outside, {
                eye: pastEnd,
                framed: [atEndWall],
                isOwnView: true,
                isChase: false,
            }),
        ).toBe(false);
    });

    it("shows them to the player's view once what it frames stands outside too", () => {
        expect(
            readBacksShown(outside, {
                eye: pastEnd,
                framed: [overCourse],
                isOwnView: true,
                isChase: false,
            }),
        ).toBe(true);
    });

    it("shows them to the player's view from outside while it frames nothing", () => {
        expect(
            readBacksShown(outside, {
                eye: pastEnd,
                framed: [],
                isOwnView: true,
                isChase: false,
            }),
        ).toBe(true);
    });

    it("shows them to another camera outside, whatever the player's view frames", () => {
        expect(
            readBacksShown(outside, {
                eye: pastEnd,
                framed: [atEndWall],
                isOwnView: false,
                isChase: false,
            }),
        ).toBe(true);
    });

    it("hides them from any eye inside the court", () => {
        for (const isOwnView of [true, false])
            for (const isChase of [true, false])
                expect(
                    readBacksShown(outside, {
                        eye: midCourt,
                        framed: [overCourse],
                        isOwnView,
                        isChase,
                    }),
                ).toBe(false);
    });
    worldIt(
        "shows them to the lobby's home, whose party the page draws on the beach",
        ({ createTestWorld }) => {
            // The room parks the party on the court, and the home's page
            // draws it on the beach stage outside: the cars' own poses
            // would read as a shot of the court from outside.
            const { world } = createTestWorld();
            for (const z of [-4.5, -1.5, 1.5, 4.5])
                world.spawn(
                    CarTrait(),
                    TransformTrait(
                        createTransform({
                            position: new Vector3(-(halfLength - 1.6), 0.42, z),
                        }),
                    ),
                );
            const shot = createLobbyShot();
            placeStageShot(shot, 0);
            const at = (point: Readonly<Vector3>) =>
                [point.x, point.y, point.z] as const;
            expect(outside(at(shot.eye))).toBeGreaterThan(0);
            expect(
                readBacksShown(outside, {
                    eye: at(shot.eye),
                    framed: readShotSubjects(world, shot.target).map(at),
                    isOwnView: true,
                    isChase: false,
                }),
            ).toBe(false);
            expect(
                readBacksShown(outside, {
                    eye: at(shot.eye),
                    framed: readStageSubjects(shot.target).map(at),
                    isOwnView: true,
                    isChase: false,
                }),
            ).toBe(true);
        },
    );

    it("shows them to a shot that frames a party outside the court", () => {
        const party = [-2, 2].map(
            (z) => [-(halfLength + 12), 0.42, z] as const,
        );
        expect(
            readBacksShown(outside, {
                eye: [-(halfLength + 20), 2, 0],
                framed: party,
                isOwnView: true,
                isChase: false,
            }),
        ).toBe(true);
    });
});

describe("the cap's gate", () => {
    const insideRail = readInsideRail(numbers);
    it.each([
        [
            "an eye inside the court, the backs hidden",
            [0, 7, halfWidth - 1],
            { isBacksShown: false, isChase: false },
            { isShown: true, isHoled: false },
        ],
        [
            "an eye outside, the backs shown",
            [0, 3, halfWidth + 3],
            { isBacksShown: true, isChase: false },
            { isShown: true, isHoled: true },
        ],
        [
            "an eye outside, the backs hidden",
            [-(halfLength + 5), 2, 0],
            { isBacksShown: false, isChase: false },
            { isShown: false, isHoled: false },
        ],
        //  Inside the walls' flat planes but over the rounded corner's
        //  rail, where the cap would stand between the eye and the ball.
        [
            "a shot's eye over a rounded corner's rail, the backs hidden",
            [29.992, 2.65, 24.981],
            { isBacksShown: false, isChase: false },
            { isShown: false, isHoled: false },
        ],
    ] as const)("on %s", (_, eye, view, sight) => {
        expect(readCapSight(insideRail, { eye: [...eye], ...view })).toEqual(
            sight,
        );
    });

    it("keeps the cap through a chase crossing a rounded corner, holed once past the rail", () => {
        //  At 7 m up, from inside the rail, across the strip between the
        //  rail and the walls' flat planes, to outside them both.
        const sweep = [
            [29.912, 7, 24.787],
            [29.954, 7, 24.888],
            [30.003, 7, 25.008],
        ] as const;
        const outside = readOutsideCourt(numbers);
        const sights = sweep.map((eye) =>
            readCapSight(insideRail, {
                eye: [...eye],
                isBacksShown: outside([...eye]) > 0,
                isChase: true,
            }),
        );
        expect(sights.map(({ isShown }) => isShown)).toEqual([
            true,
            true,
            true,
        ]);
        expect(sights.map(({ isHoled }) => isHoled)).toEqual([
            false,
            true,
            true,
        ]);
    });

    it.each([
        ["the default court", numbers],
        ["the flat court", { ...numbers, curveRadius: 0 }],
        ["square corners", { ...numbers, cornerCut: 0 }],
        [
            "a narrow court on a 6 m curve",
            { ...numbers, width: 20, curveRadius: 6 },
        ],
    ])(
        "keeps the cap outside the rail and the court's corners inside it on %s",
        (_, arena) => {
            const inside = readInsideRail(arena);
            for (const { corners } of readTriangles(null, arena)) {
                const middle = [0, 1, 2].map(
                    (k) => (corners[0][k] + corners[1][k] + corners[2][k]) / 3,
                ) as [number, number, number];
                expect(inside(middle)).toBe(false);
            }
            expect(inside([0, 1, 0])).toBe(true);
        },
    );

    it("holds a ball against the curve at a rounded corner inside the rail", () => {
        expect(insideRail([29.284, 1.65, 23.271])).toBe(true);
    });
});

describe("the backs' see-through holes", () => {
    const eye = [-(halfLength + 3), 2, 0] as const;
    const car = [-(halfLength - 1.6), 0.4, 0] as const;
    const ball = [-10, 4, 0] as const;

    it("holes the backs round the chase's car and ball in the player's view", () => {
        const holes = readBackHoles({
            eye,
            chase: { car, ball, ballRadius: 1.15 },
            isOwnView: true,
        });
        expect(holes.eye).toEqual(eye);
        expect(holes.car.slice(0, 3)).toEqual(car);
        // Wide enough round the car's centre to take in its whole outline.
        expect(holes.car[3]).toBeGreaterThan(1);
        expect(holes.ball.slice(0, 3)).toEqual(ball);
        expect(holes.ball[3]).toBeGreaterThan(1.15);
        expect(holes.near).toBe(1);
    });

    it("holes nothing, and clears no back near the eye, for a shot, another camera or a court with no ball", () => {
        const shot = readBackHoles({ eye, chase: null, isOwnView: true });
        expect(shot.car[3]).toBe(0);
        expect(shot.ball[3]).toBe(0);
        expect(shot.near).toBe(0);
        const other = readBackHoles({
            eye,
            chase: { car, ball, ballRadius: 1.15 },
            isOwnView: false,
        });
        expect(other.car[3]).toBe(0);
        expect(other.ball[3]).toBe(0);
        expect(other.near).toBe(0);
        const noBall = readBackHoles({
            eye,
            chase: { car, ball: null, ballRadius: 1.15 },
            isOwnView: true,
        });
        expect(noBall.car[3]).toBeGreaterThan(1);
        expect(noBall.ball[3]).toBe(0);
    });
});
