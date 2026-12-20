// @vitest-environment node
import { flight } from "@spawnite/engine/core";
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    ArenaPart,
    buildArena,
    findCourtSpot,
    isInsideCourt,
    isInsideCourtVolume,
    readArenaFlight,
    readArenaNumbers,
    readBoxTurn,
    type ArenaBox,
    type ArenaNumbers,
    isBallPlaceable,
} from "../../src/arena/dimensions";
import { Side } from "../../src/rules/sides";
import { tuningEntries } from "../../src/tuning/defaults";
import { pinnedCourtTuning } from "../arena/pinnedCourt";

const defaults = readArenaNumbers(pinnedCourtTuning);

describe("a court spot with a held-ball obstacle", () => {
    const court = { ...defaults, length: 32 };
    const hold = { x: -10.73, z: 0, radius: 0.36 };
    const placement = { radius: 0.77, spacing: 4, obstacles: [hold] };

    it.each([
        ["under the ball", { x: -10.73, z: 0 }, { x: -14.73, z: 0 }],
        ["beside the ball", { x: -10.73, z: 4 }, { x: -10.73, z: 4 }],
    ] as const)("finds a clear spot from %s", (_name, from, expected) => {
        expect(findCourtSpot(court, from, [], placement)).toEqual(expected);
    });

    it("finds four clear spots from the short court's server spawn", () => {
        const spots: { x: number; z: number }[] = [];
        for (let player = 0; player < 4; player++) {
            const spot = findCourtSpot(
                court,
                { x: -14.73, z: 0 },
                spots,
                placement,
            );
            if (!spot) throw new Error("No spot for the next car.");
            spots.push(spot);
        }
        expect(spots).toEqual([
            { x: -14.73, z: 0 },
            { x: -14.73, z: -4 },
            { x: -14.73, z: 4 },
            { x: -10.73, z: -4 },
        ]);
    });
});

/** The arena's numbers at each slider's end, and the two mixes that stretch
 *  the corner cut against the shortest sides. */
const extremes: [string, ArenaNumbers][] = [
    ["the defaults", defaults],
    ["every slider at its least", readEnds("min")],
    ["every slider at its most", readEnds("max")],
    [
        "the least floor with the most corner cut and top edge",
        {
            ...readEnds("min"),
            cornerCut: tuningEntries.cornerCut.max,
            topEdge: tuningEntries.topEdge.max,
        },
    ],
    [
        "a long narrow floor under a low roof and a tall net wall",
        {
            ...defaults,
            length: tuningEntries.arenaLength.max,
            width: tuningEntries.arenaWidth.min,
            roofHeight: tuningEntries.roofHeight.min,
            netHeight: tuningEntries.netHeight.max,
        },
    ],
];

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

const local = new Vector3();
const turn = new Quaternion();

/** Whether `point` lies inside `box`, its faces included. */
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
        Math.abs(local.x) <= box.size[0] / 2 + 1e-9 &&
        Math.abs(local.y) <= box.size[1] / 2 + 1e-9 &&
        Math.abs(local.z) <= box.size[2] / 2 + 1e-9
    );
}

function isCovered(boxes: readonly ArenaBox[], point: Vector3) {
    return boxes.some((box) => isInside(box, point));
}

/** Points every `spacing` metres from `from` to `to`, both ends included. */
function* spread(from: number, to: number, spacing: number) {
    const count = Math.max(1, Math.ceil((to - from) / spacing));
    for (let index = 0; index <= count; index++)
        yield from + ((to - from) * index) / count;
}

//  A gap a 0.9 m ball passes is at least 1.8 m wide, so points 0.5 m apart
//  on each face find any such gap.
const spacing = 0.5;
//  Just outside the court's inside, where a face must stand.
const beyond = 0.05;

/** The points just outside the court's six faces, each with its face. */
function* readShellProbes({ length, width, roofHeight }: ArenaNumbers) {
    const halfLength = length / 2;
    const halfWidth = width / 2;
    for (const x of spread(-halfLength, halfLength, spacing))
        for (const z of spread(-halfWidth, halfWidth, spacing)) {
            yield { face: "floor", point: new Vector3(x, -beyond, z) };
            yield {
                face: "roof",
                point: new Vector3(x, roofHeight + beyond, z),
            };
        }
    for (const y of spread(0, roofHeight, spacing)) {
        for (const z of spread(-halfWidth, halfWidth, spacing))
            for (const sign of [-1, 1])
                yield {
                    face: "end wall",
                    point: new Vector3(sign * (halfLength + beyond), y, z),
                };
        for (const x of spread(-halfLength, halfLength, spacing))
            for (const sign of [-1, 1])
                yield {
                    face: "side wall",
                    point: new Vector3(x, y, sign * (halfWidth + beyond)),
                };
    }
}

describe.each(extremes)("the arena at %s", (_name, numbers) => {
    const arena = buildArena(numbers);
    const flightBoxes = [...arena.bounceOff, ...arena.landOn];

    it("closes the court for the cars and for the ball, with no gap a 0.9 m ball passes", () => {
        const carGaps: string[] = [];
        const ballGaps: string[] = [];
        for (const { face, point } of readShellProbes(numbers)) {
            const at = `${face} at (${point
                .toArray()
                .map((value) => value.toFixed(2))
                .join(", ")})`;
            if (!isCovered(arena.colliders, point)) carGaps.push(at);
            if (!isCovered(flightBoxes, point)) ballGaps.push(at);
        }
        expect(carGaps.slice(0, 5)).toEqual([]);
        expect(ballGaps.slice(0, 5)).toEqual([]);
    });

    it("splits the floor edge to edge: the net wall for the ball, the net wall and the barrier for the cars", () => {
        const halfWidth = numbers.width / 2;
        const carGaps: string[] = [];
        const ballGaps: string[] = [];
        for (const z of spread(-halfWidth, halfWidth, spacing)) {
            for (const y of spread(0, numbers.roofHeight, spacing)) {
                const point = new Vector3(0, y, z);
                if (!isCovered(arena.colliders, point))
                    carGaps.push(`(0, ${y}, ${z})`);
            }
            for (const y of spread(0, numbers.netHeight, spacing)) {
                const point = new Vector3(0, y, z);
                if (!isCovered(arena.bounceOff, point))
                    ballGaps.push(`(0, ${y}, ${z})`);
            }
            //  Over the net wall the ball passes, clear of the side walls
            //  and their top edges.
            const over = new Vector3(0, numbers.netHeight + 0.1, z);
            if (Math.abs(z) < halfWidth - numbers.topEdge - 0.5)
                expect(isCovered(flightBoxes, over)).toBe(false);
        }
        expect(carGaps.slice(0, 5)).toEqual([]);
        expect(ballGaps.slice(0, 5)).toEqual([]);
    });

    it("leaves the court's inside clear, its corner faces cut where the numbers say", () => {
        const { length, width, roofHeight, cornerCut, topEdge } = numbers;
        const halfLength = length / 2;
        const halfWidth = width / 2;
        const allBoxes = [...arena.colliders, ...flightBoxes];
        //  Mid-half, a metre up: inside no box.
        for (const sign of [-1, 1])
            expect(
                isCovered(allBoxes, new Vector3((sign * length) / 4, 1, 0)),
            ).toBe(false);
        //  Each vertical corner face, at mid-height: just inside its plane
        //  is clear, and just outside it is wall.
        const inward = 0.05;
        const y = roofHeight / 2;
        for (const sx of [-1, 1])
            for (const sz of [-1, 1]) {
                const face = new Vector3(
                    sx * (halfLength - cornerCut / 2),
                    y,
                    sz * (halfWidth - cornerCut / 2),
                );
                const normal = new Vector3(sx, 0, sz).normalize();
                const inside = face.clone().addScaledVector(normal, -inward);
                const outside = face.clone().addScaledVector(normal, inward);
                if (cornerCut === 0) continue;
                expect(isCovered(arena.colliders, inside)).toBe(false);
                expect(isCovered(arena.bounceOff, inside)).toBe(false);
                expect(isCovered(arena.colliders, outside)).toBe(true);
                expect(isCovered(arena.bounceOff, outside)).toBe(true);
            }
        //  Each top-edge face, at its middle over the floor's centre line.
        if (topEdge === 0) return;
        const cut = topEdge / Math.SQRT2;
        const faces: [Vector3, Vector3][] = [
            ...[-1, 1].map((sx): [Vector3, Vector3] => [
                new Vector3(
                    sx * (halfLength - cut / 2),
                    roofHeight - cut / 2,
                    0,
                ),
                new Vector3(sx, 1, 0).normalize(),
            ]),
            ...[-1, 1].map((sz): [Vector3, Vector3] => [
                new Vector3(
                    length / 4,
                    roofHeight - cut / 2,
                    sz * (halfWidth - cut / 2),
                ),
                new Vector3(0, 1, sz).normalize(),
            ]),
        ];
        for (const [face, normal] of faces) {
            const inside = face.clone().addScaledVector(normal, -inward);
            const outside = face.clone().addScaledVector(normal, inward);
            expect(isCovered(arena.colliders, inside)).toBe(false);
            expect(isCovered(arena.bounceOff, inside)).toBe(false);
            expect(isCovered(arena.colliders, outside)).toBe(true);
            expect(isCovered(arena.bounceOff, outside)).toBe(true);
        }
    });

    it("gives the engine's flight every box it takes", () => {
        expect(() => flight(readArenaFlight(arena))).not.toThrow();
    });
});

describe("the scoring floor", () => {
    it("is the whole of each half, one landing box a half, beside 14 boxes the ball bounces off", () => {
        const arena = buildArena(defaults);
        expect(arena.bounceOff).toHaveLength(14);
        expect(arena.landOn.map(({ part, side }) => [part, side])).toEqual([
            [ArenaPart.HalfFloor, Side.Orange],
            [ArenaPart.HalfFloor, Side.Blue],
        ]);
        for (const [index, half] of arena.landOn.entries()) {
            const sign = index === 0 ? -1 : 1;
            expect(half.size[0]).toBeCloseTo(defaults.length / 2);
            expect(half.size[2]).toBeCloseTo(defaults.width);
            expect(half.position[0]).toBeCloseTo((sign * defaults.length) / 4);
            expect(half.position[1] + half.size[1] / 2).toBeCloseTo(0);
        }
    });
});

describe.each(extremes)("the court at %s", (_name, numbers) => {
    it("leaves the biggest ball a metre to spare over the net wall", () => {
        const opening = numbers.roofHeight - numbers.netHeight;
        expect(opening).toBeGreaterThanOrEqual(
            2 * tuningEntries.ballRadius.max + 1,
        );
    });

    it("finds four cars spots on a half, each inside the walls and the corner walls and apart", () => {
        const radius = 0.8;
        const spacing = 4;
        const taken: { x: number; z: number }[] = [];
        //  From a spawn the sliders allow that may stand outside this court.
        for (const from of [
            { x: tuningEntries.practiceSpawnX.min, z: 0 },
            { x: -14, z: tuningEntries.practiceSpawnZ.max },
        ]) {
            taken.length = 0;
            for (let car = 0; car < 4; car++) {
                const spot = findCourtSpot(numbers, from, taken, {
                    radius,
                    spacing,
                });
                expect(spot, `car ${car}`).not.toBeNull();
                if (!spot) return;
                expect(isInsideCourt(numbers, spot.x, spot.z, radius)).toBe(
                    true,
                );
                expect(spot.x).toBeLessThan(
                    -numbers.netThickness / 2 - radius + 1e-9,
                );
                for (const other of taken)
                    expect(
                        Math.hypot(other.x - spot.x, other.z - spot.z),
                    ).toBeGreaterThanOrEqual(spacing - 1e-9);
                taken.push(spot);
            }
        }
    });
});

describe("a point inside the court", () => {
    const numbers = { ...defaults, cornerCut: 8 };
    it("is inside with room for its radius, and outside past a wall or a corner wall", () => {
        expect(isInsideCourt(numbers, -14, 0, 0.8)).toBe(true);
        expect(isInsideCourt(numbers, -31.5, 0, 0.8)).toBe(false);
        expect(isInsideCourt(numbers, -14, 23.5, 0.8)).toBe(false);
        //  Inside both walls, beyond the corner wall's cut.
        expect(isInsideCourt(numbers, -30, 15, 0.8)).toBe(false);
        expect(isInsideCourt(numbers, -24, 14, 0.8)).toBe(true);
    });
});

describe("a sphere inside the court's volume", () => {
    const radius = 0.8;
    it("stands clear of the net wall, under the roof and its top edges, and inside the walls", () => {
        expect(
            isInsideCourtVolume(defaults, { x: -14, y: 0.35, z: 0 }, radius),
        ).toBe(true);
        //  Clear of a 0.2 m net at x = -1, inside a 1 m one.
        expect(
            isInsideCourtVolume(defaults, { x: -1, y: 0.35, z: 0 }, radius),
        ).toBe(true);
        expect(
            isInsideCourtVolume(
                { ...defaults, netThickness: 1 },
                { x: -1, y: 0.35, z: 0 },
                radius,
            ),
        ).toBe(false);
        //  Above a lowered roof, and touching its underside.
        expect(
            isInsideCourtVolume(
                { ...defaults, roofHeight: 10 },
                { x: -14, y: 15, z: 0 },
                radius,
            ),
        ).toBe(false);
        expect(
            isInsideCourtVolume(
                defaults,
                { x: -14, y: defaults.roofHeight - 0.5, z: 0 },
                radius,
            ),
        ).toBe(false);
        //  High at mid-half under a low roof with wide top edges: clear,
        //  since the edges' faces lie along the walls, far from it.
        expect(
            isInsideCourtVolume(
                { ...defaults, roofHeight: 10, topEdge: 6 },
                { x: -14, y: 6, z: 0 },
                radius,
            ),
        ).toBe(true);
        expect(
            isInsideCourtVolume(
                defaults,
                { x: -14, y: defaults.roofHeight - 1.5, z: 0 },
                radius,
            ),
        ).toBe(true);
        //  At the same height beside the end wall: in the top edge's face,
        //  then a little further in, clear of it.
        expect(
            isInsideCourtVolume(defaults, { x: -31, y: 19, z: 0 }, radius),
        ).toBe(false);
        expect(
            isInsideCourtVolume(defaults, { x: -29, y: 17, z: 0 }, radius),
        ).toBe(true);
        //  Past a corner wall.
        expect(
            isInsideCourtVolume(defaults, { x: -30, y: 0.35, z: 15 }, radius),
        ).toBe(false);
    });
});

describe("a ball placed on a curved court", () => {
    const curved = { ...readArenaNumbers(pinnedCourtTuning), curveRadius: 2.5 };
    const half = curved.netThickness / 2;
    it.each([
        [
            "over the net, under the car barrier",
            { x: 0, y: curved.netHeight + 1.5, z: 0 },
            0.9,
            true,
        ],
        ["resting on the sand", { x: 10, y: 0.9, z: 0 }, 0.9, true],
        [
            "just over the net's top",
            { x: 0, y: curved.netHeight + 0.901, z: 0 },
            0.9,
            true,
        ],
        [
            "on the net's top edge",
            { x: half + 0.3, y: curved.netHeight + 0.3, z: 0 },
            0.9,
            false,
        ],
        ["inside the end wall's curve", { x: -31, y: 1.4, z: 0 }, 0.9, false],
        ["inside the net wall", { x: 0, y: 2, z: 0 }, 0.9, false],
    ] as const)("%s: %s", (_name, at, radius, placeable) => {
        expect(isBallPlaceable(curved, at, radius)).toBe(placeable);
    });

    it("reads the net as the flight streams it, where the raw numbers just clear it", () => {
        //  At four decimals the net's half grows to 0.1001 and the ball to
        //  0.9001, so a centre at 1.0001 overlaps it.
        const numbers = { ...curved, netThickness: 0.20012 };
        expect(
            isBallPlaceable(numbers, { x: 1.00013, y: 2, z: 0 }, 0.90006),
        ).toBe(false);
    });
});
