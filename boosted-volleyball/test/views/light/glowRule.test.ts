// @vitest-environment node
import { expect, it } from "vitest";
import {
    collectGlows,
    Fixture,
    gatherFixtures,
    GlowOn,
    type GlowMarks,
    type GlowPiece,
    type GlowSpot,
    glowRules,
    type LitFace,
    measureGlow,
    MarkShape,
    measureToFace,
    ownMarks,
    placeGlows,
    readBandKind,
    readFaceHalf,
    readStreak,
    spaceStreaks,
} from "../../../src/views/light/glowRule";
import {
    isBallScreen,
    VenueScreen,
} from "../../../src/views/venue/venueScreens";

it("sizes each glow from its fixture's lit face, within its kind's bounds", () => {
    const cases: [Fixture, number, number][] = [
        //  The wheel's rim band, 1.25 m across.
        [Fixture.Bulb, 0.625, 2.0],
        //  A breakwater lamp head, 0.45 m out from its middle.
        [Fixture.Lamp, 0.45, 0.99],
        //  A lamp too small to read gets its kind's least.
        [Fixture.Lamp, 0.05, 0.6],
        //  A large lit board stops at its kind's most.
        [Fixture.Window, 3, 1.3],
        //  The uplight's lens stays inside its 0.5 m housing.
        [Fixture.Uplight, 0.18, 0.27],
        [Fixture.Uplight, 1, 0.4],
        [Fixture.ShipLamp, 0.3, 0.54],
    ];
    for (const [kind, face, glow] of cases)
        expect(measureGlow(kind, face)).toBeCloseTo(glow, 5);
});

it("reads a face's half width from its area", () => {
    expect([0, 1, 0.25, -1].map(readFaceHalf)).toEqual([0, 0.5, 0.25, 0]);
});

it("casts each streak no wider than its glow and never brighter than its lamp", () => {
    for (const kind of Object.values(Fixture)) {
        const glow = measureGlow(kind, 0.5);
        const streak = readStreak(kind, glow, [1, 0.6, 0.3]);
        expect(streak.size).toBeLessThanOrEqual(glow);
        streak.color.forEach((value, i) =>
            expect(value).toBeLessThanOrEqual([1, 0.6, 0.3][i] ?? 0),
        );
        expect(streak.reach).toBe(glowRules[kind].streakReach);
    }
    //  A boat's lamps reach least far, so its cabins throw no column.
    expect(readStreak(Fixture.ShipLamp, 1, [1, 1, 1]).reach).toBeLessThan(
        readStreak(Fixture.Lamp, 1, [1, 1, 1]).reach,
    );
});

it("keeps one streak to each lamp, and the brighter of two close ones", () => {
    const every = ["home", "match"];
    const lamps = [
        { id: "dim", x: 0, z: 0, color: [0.2, 0.1, 0], screens: every },
        { id: "bright", x: 1, z: 1, color: [1, 0.5, 0.2], screens: every },
        { id: "apart", x: 10, z: 0, color: [0.2, 0.1, 0], screens: every },
        { id: "beside", x: 10, z: 2.5, color: [0.2, 0.1, 0], screens: every },
    ];
    const kept = spaceStreaks(lamps);
    expect(kept.map(({ id }) => id)).toEqual(["bright", "apart", "beside"]);
    //  Kept as they were, never summed.
    expect(kept[0]).toEqual(lamps[1]);
});

it("keeps a dim streak on the screens a brighter one beside it is not drawn on", () => {
    const kept = spaceStreaks([
        {
            id: "shared",
            x: 0,
            z: 0,
            color: [0.2, 0.1, 0],
            screens: ["home", "match"],
        },
        { id: "fair", x: 1, z: 0, color: [1, 0.5, 0.2], screens: ["home"] },
    ]);
    expect(kept.map(({ id, screens }) => [id, screens])).toEqual([
        ["shared", ["match"]],
        ["fair", ["home"]],
    ]);
    //  Of two alike, the first by name.
    expect(
        spaceStreaks([
            { id: "b", x: 0, z: 0, color: [1, 1, 1], screens: ["home"] },
            { id: "a", x: 1, z: 0, color: [1, 1, 1], screens: ["home"] },
        ]).map(({ id }) => id),
    ).toEqual(["a"]);
});

/** A lamp head as the kit draws one: eight small faces corner to corner
 *  round `middle`, `size` metres out. */
function readDiamond(middle: readonly number[], size = 0.1): LitFace[] {
    const [x = 0, y = 0, z = 0] = middle;
    const ring = [
        [size, 0],
        [0, size],
        [-size, 0],
        [0, -size],
    ];
    return ring.flatMap(([ax = 0, az = 0], i) => {
        const [bx = 0, bz = 0] = ring[(i + 1) % 4] ?? [];
        return [size, -size].map((tip) => {
            const corners = [
                x + ax,
                y,
                z + az,
                x + bx,
                y,
                z + bz,
                x,
                y + tip,
                z,
            ];
            return {
                corners,
                area: (Math.sqrt(3) / 4) * 2 * size * size,
                tint: [1, 0.6, 0.3],
            };
        });
    });
}

/** A lit window as the kit draws one: two faces, `width` by `height`. */
function readPane(x: number, width = 1, height = 1.2): LitFace[] {
    const [a, b, c, d] = [
        [x, 0, 0],
        [x + width, 0, 0],
        [x + width, height, 0],
        [x, height, 0],
    ];
    return [
        [a, b, c],
        [a, c, d],
    ].map((corners) => ({
        corners: corners.flat().map((value) => value ?? 0),
        area: (width * height) / 2,
        tint: [0.9, 0.7, 0.4],
    }));
}

/** One lit face with these corners. */
function readTriangle(...corners: number[][]): LitFace {
    const [a = [], b = [], c = []] = corners;
    const [ux = 0, uy = 0, uz = 0] = [0, 1, 2].map(
        (k) => (b[k] ?? 0) - (a[k] ?? 0),
    );
    const [vx = 0, vy = 0, vz = 0] = [0, 1, 2].map(
        (k) => (c[k] ?? 0) - (a[k] ?? 0),
    );
    return {
        corners: corners.flat(),
        area:
            Math.hypot(
                uy * vz - uz * vy,
                uz * vx - ux * vz,
                ux * vy - uy * vx,
            ) / 2,
        tint: [0.9, 0.7, 0.4],
    };
}

/** An arched window as a kit's triangulation cuts one: a pane of two
 *  faces, a crown above it, and two slivers under the lamp's size either
 *  side of the crown, each sharing an edge with its neighbour. */
function readArch(x: number): LitFace[] {
    const [left, right, top] = [
        [x, 1.2, 0],
        [x + 1, 1.2, 0],
        [x + 0.5, 1.4, 0],
    ];
    return [
        ...readPane(x),
        readTriangle(left, right, top),
        readTriangle(left, top, [x + 0.25, 1.35, 0]),
        readTriangle(top, right, [x + 0.75, 1.35, 0]),
    ];
}

it("reads one glow record to each fixture, wherever it stands", () => {
    const cases: [string, LitFace[], number][] = [
        //  Across where the 1.1 m cells met, which split it in two.
        ["a lamp on a cell line", readDiamond([0.55, 3, 0.55]), 1],
        [
            "two lamps a hand apart",
            [...readDiamond([0, 3, 0]), ...readDiamond([0.3, 3, 0])],
            2,
        ],
        [
            "a string of lamps 0.8 m apart",
            [0, 0.8, 1.6].flatMap((x) => readDiamond([x, 4, 0])),
            3,
        ],
        ["a window of two faces on a cell line", readPane(0.1), 1],
        ["two windows side by side", [...readPane(0), ...readPane(1.3)], 2],
        //  Lamps and windows apart, even where they touch.
        [
            "a lamp on its window",
            [...readPane(0), ...readDiamond([0, 0, 0])],
            2,
        ],
        [
            "a lamp meeting its window at a corner",
            [...readPane(0), ...readDiamond([-0.1, 0, 0])],
            2,
        ],
        //  Two corners of the lamp on one corner of the window share no
        //  edge, whichever face comes first.
        [
            "a lamp with two corners on its window's one",
            [
                readTriangle([0, 0, 0], [1, 0, 0], [0, 1, 0]),
                readTriangle([0, 0, 0], [-0.04, 0, 0], [-0.03, -0.03, 0]),
            ],
            2,
        ],
        [
            "the same lamp read first",
            [
                readTriangle([0, 0, 0], [-0.04, 0, 0], [-0.03, -0.03, 0]),
                readTriangle([0, 0, 0], [1, 0, 0], [0, 1, 0]),
            ],
            2,
        ],
        //  However the pane is cut, its slivers are the window's.
        ["an arched window", readArch(0), 1],
        [
            "two arched windows side by side",
            [...readArch(0), ...readArch(1.3)],
            2,
        ],
        [
            "a face with no area",
            [{ corners: Array(9).fill(1), area: 0, tint: [1, 1, 1] }],
            0,
        ],
    ];
    for (const [name, faces, count] of cases)
        expect([name, gatherFixtures(faces).length]).toEqual([name, count]);
    const [lamp] = gatherFixtures(readDiamond([0.55, 3, 0.55]));
    expect(lamp).toMatchObject({ isLamp: true });
    expect(lamp?.x).toBeCloseTo(0.55);
    expect(lamp?.y).toBeCloseTo(3);
    expect(lamp?.color[1]).toBeCloseTo(0.6);
    expect(gatherFixtures(readPane(0))[0]).toMatchObject({
        isLamp: false,
        area: 1.2,
    });
    expect(gatherFixtures(readArch(0))).toMatchObject([{ isLamp: false }]);
});

const { Home, Course, Practice, Match } = VenueScreen;
const every = [Home, Course, Practice, Match];
const litOn = [Home, Course];
const still = { bob: 0, sail: 0, phase: 0 };
const byArea = { lamp: Fixture.Lamp, window: Fixture.Window };
const ship = { lamp: Fixture.ShipLamp, window: Fixture.ShipWindow };
const only = (kind: Fixture) => ({ lamp: kind, window: kind });

/** Faces moved `x`, `y`, `z` metres. */
function moved(faces: LitFace[], x: number, y = 0, z = 0): LitFace[] {
    return faces.map((face) => ({
        ...face,
        corners: face.corners.map(
            (value, i) => value + ([x, y, z][i % 3] ?? 0),
        ),
    }));
}

function readSpot(x: number, y: number, z: number, faceHalf = 0.5) {
    return { x, y, z, color: [1, 0.5, 0.2], faceHalf, drift: still };
}

/** Each source as the venue gives it, and the halos and streaks each of the
 *  four screens draws of it: home, course, practice, match. Every source
 *  stands over the sea, 20 m from the next. */
const sources: [
    string,
    Omit<GlowPiece<VenueScreen>, "id">,
    { halos: number[]; streaks: number[] },
][] = [
    [
        "a town lamp",
        {
            faces: readDiamond([0, 4, 0]),
            kinds: byArea,
            screens: every,
            drift: still,
        },
        { halos: [1, 1, 1, 1], streaks: [1, 1, 1, 1] },
    ],
    [
        "a lit window",
        { faces: readPane(0), kinds: byArea, screens: every, drift: still },
        { halos: [0, 0, 0, 0], streaks: [1, 1, 1, 1] },
    ],
    //  Its heads' faces are a window's, and its halo is a lit place's.
    [
        "a breakwater head",
        {
            faces: readPane(0),
            kinds: only(Fixture.HarbourLamp),
            screens: every,
            drift: still,
        },
        { halos: [1, 1, 0, 0], streaks: [1, 1, 1, 1] },
    ],
    [
        "a moored boat's lamp and its cabin",
        {
            faces: [...readDiamond([0, 3, 0]), ...readPane(4)],
            kinds: ship,
            screens: every,
            drift: still,
        },
        { halos: [1, 1, 1, 1], streaks: [2, 2, 2, 2] },
    ],
    [
        "an uplight on the home and the course",
        {
            faces: readDiamond([0, 0.2, 0], 0.05),
            kinds: only(Fixture.Uplight),
            screens: litOn,
            drift: still,
        },
        { halos: [1, 1, 0, 0], streaks: [0, 0, 0, 0] },
    ],
    //  Marks along one long lit band cast no streak.
    [
        "the coaster's bulbs",
        {
            faces: moved(readPane(-2, 8, 0.6), 0, 8.7),
            kinds: only(Fixture.Trim),
            screens: litOn,
            drift: still,
            marks: {
                shape: MarkShape.Band,
                kind: Fixture.Bulb,
                spots: [readSpot(0, 9, 0), readSpot(3, 9, 0)],
            },
        },
        { halos: [2, 2, 0, 0], streaks: [0, 0, 0, 0] },
    ],
    //  Marks with no lit face under them glow nowhere.
    [
        "marks over nothing drawn",
        {
            faces: [],
            kinds: only(Fixture.Bulb),
            screens: litOn,
            drift: still,
            marks: {
                shape: MarkShape.Band,
                kind: Fixture.Bulb,
                spots: [readSpot(0, 9, 0)],
            },
        },
        { halos: [0, 0, 0, 0], streaks: [0, 0, 0, 0] },
    ],
    //  Its cottage window is lit, and its lantern's glass is not.
    [
        "a lighthouse whose lantern is dark",
        {
            faces: readPane(6),
            kinds: byArea,
            screens: every,
            drift: still,
            marks: {
                shape: MarkShape.Lone,
                kind: Fixture.Lamp,
                spots: [readSpot(0.5, 20.6, 0, 1)],
            },
        },
        { halos: [0, 0, 0, 0], streaks: [1, 1, 1, 1] },
    ],
    //  The lantern's glass and its mark are one fixture, and the cottage's
    //  window beside it another.
    [
        "the lighthouse",
        {
            faces: [...moved(readPane(0), 0, 20), ...readPane(6)],
            kinds: byArea,
            screens: every,
            drift: still,
            marks: {
                shape: MarkShape.Lone,
                kind: Fixture.Lamp,
                spots: [readSpot(0.5, 20.6, 0, 1)],
            },
        },
        { halos: [1, 1, 1, 1], streaks: [2, 2, 2, 2] },
    ],
    [
        "a far light up the hills",
        {
            faces: readPane(0, 1, 1),
            kinds: only(Fixture.Far),
            screens: litOn,
            drift: still,
        },
        { halos: [1, 1, 0, 0], streaks: [0, 0, 0, 0] },
    ],
    [
        "an evening room",
        {
            faces: readPane(0, 0.95, 1.45),
            kinds: only(Fixture.Room),
            screens: litOn,
            drift: still,
        },
        { halos: [1, 1, 0, 0], streaks: [1, 1, 0, 0] },
    ],
    //  A lone mark stands at the middle of the fixture it names.
    [
        "a lantern mark 2 m off its glass",
        {
            faces: readPane(0),
            kinds: byArea,
            screens: every,
            drift: still,
            marks: {
                shape: MarkShape.Lone,
                kind: Fixture.Lamp,
                spots: [readSpot(0.5, 0.6, 2, 1)],
            },
        },
        { halos: [0, 0, 0, 0], streaks: [1, 1, 1, 1] },
    ],
    //  A fixture takes one lone mark.
    [
        "two marks on one pane",
        {
            faces: readPane(0),
            kinds: byArea,
            screens: every,
            drift: still,
            marks: {
                shape: MarkShape.Lone,
                kind: Fixture.Lamp,
                spots: [readSpot(0.5, 0.6, 0, 1), readSpot(0.5, 0.6, 0, 1)],
            },
        },
        { halos: [1, 1, 1, 1], streaks: [1, 1, 1, 1] },
    ],
    [
        "an unlit copy",
        { faces: [], kinds: byArea, screens: [Match, Practice], drift: still },
        { halos: [0, 0, 0, 0], streaks: [0, 0, 0, 0] },
    ],
    //  Beside the dim shared lamp, the home's brighter one casts the streak
    //  there, and the shared one keeps the match's.
    [
        "a dim lamp beside a brighter one of the home's",
        {
            faces: [
                ...readDiamond([0, 4, 0]).map((face) => ({
                    ...face,
                    tint: [0.2, 0.1, 0],
                })),
            ],
            kinds: byArea,
            screens: every,
            drift: still,
        },
        { halos: [1, 1, 1, 1], streaks: [0, 0, 1, 1] },
    ],
    [
        "the brighter lamp of the home's beside it",
        {
            faces: readDiamond([1, 4, 0]),
            kinds: byArea,
            screens: litOn,
            drift: still,
        },
        { halos: [1, 1, 0, 0], streaks: [1, 1, 0, 0] },
    ],
];

/** Marks moved `x` metres. */
function movedMarks(marks: GlowMarks, x: number): GlowMarks {
    const move = (spot: GlowSpot) => ({ ...spot, x: spot.x + x });
    return { ...marks, spots: marks.spots.map(move) };
}

function readPieces() {
    return sources.map(([id, piece], i) => {
        //  The last two stand side by side, every other source 20 m apart.
        const at = Math.min(i, sources.length - 2) * 20;
        return {
            ...piece,
            id,
            faces: moved([...piece.faces], at),
            ...(piece.marks ? { marks: movedMarks(piece.marks, at) } : {}),
        };
    });
}

const options = { litOn, order: every, isOverSea: () => true };

it("draws one halo to each lit fixture and its streaks, each only on the screens its fixture is lit on", () => {
    const { records, faults } = collectGlows(readPieces(), options);
    expect(faults).toEqual([
        "marks over nothing drawn/marks#0 stands on no lit face",
        "a lighthouse whose lantern is dark/marks#0 stands at no fixture's middle",
        "a lantern mark 2 m off its glass/marks#0 stands at no fixture's middle",
        "two marks on one pane/marks#1 names a fixture already marked",
    ]);
    const sets = placeGlows(records, every);
    //  A drawn glow's owner, by where it stands.
    const key = ({ x, y, z }: { x: number; y: number; z: number }) =>
        [x, y, z].map((value) => value.toFixed(3)).join();
    every.forEach((screen, s) => {
        const drawn = sets.filter(({ screens }) => screens.includes(screen));
        const halos = drawn.flatMap(({ halos: list }) => list.map(key));
        const streaks = drawn.flatMap(({ streaks: list }) => list);
        for (const [name, , expected] of sources) {
            const own = records.filter(({ id }) => id.startsWith(`${name}/`));
            const ownHalos = own.flatMap(({ halos: list, haloScreens }) =>
                haloScreens.includes(screen) ? list.map(key) : [],
            );
            const ownStreaks = own.flatMap(({ streaks: list }) =>
                list.map(key),
            );
            expect([name, screen, "halos", ownHalos.length]).toEqual([
                name,
                screen,
                "halos",
                expected.halos[s],
            ]);
            expect([
                name,
                screen,
                "streaks",
                streaks.filter((streak) => ownStreaks.includes(key(streak)))
                    .length,
            ]).toEqual([name, screen, "streaks", expected.streaks[s]]);
        }
        //  Every halo drawn has one fixture, lit on this screen.
        const owners = halos.map(
            (halo) =>
                records.filter(
                    ({ halos: list, haloScreens }) =>
                        haloScreens.includes(screen) &&
                        list.some((spot) => key(spot) === halo),
                ).length,
        );
        expect(owners.filter((count) => count !== 1)).toEqual([]);
        expect(halos.length).toBe(
            sources.reduce(
                (sum, [, , { halos: counts }]) => sum + (counts[s] ?? 0),
                0,
            ),
        );
        //  No two streaks on one screen within the gap.
        for (const [i, a] of streaks.entries())
            for (const b of streaks.slice(i + 1))
                expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(
                    2.5,
                );
    });
    //  What only the rides light never shows on a ball screen.
    for (const { kind, haloScreens } of records)
        if (glowRules[kind].halo === GlowOn.Lit)
            expect([kind, haloScreens.filter(isBallScreen)]).toEqual([
                kind,
                [],
            ]);
});

it("refuses a mark whose kind draws no halo, and a band of anything but bulbs", () => {
    expect(() =>
        collectGlows(
            [
                {
                    id: "a sign",
                    faces: [],
                    kinds: byArea,
                    screens: every,
                    drift: still,
                    marks: {
                        shape: MarkShape.Lone,
                        kind: Fixture.Window,
                        spots: [readSpot(0, 1, 0)],
                    },
                },
            ],
            options,
        ),
    ).toThrow(/draws no halo/);
    expect(readBandKind("a coaster", Fixture.Bulb)).toBe(Fixture.Bulb);
    expect(() => readBandKind("a coaster", Fixture.Lamp)).toThrow(
        /only bulbs lay a band/,
    );
});

it("draws each lone mark as its own fixture's record, at that fixture's middle", () => {
    const { records, faults } = collectGlows(
        [
            {
                id: "lanterns",
                faces: [...readPane(0), ...readPane(6)],
                kinds: byArea,
                screens: every,
                drift: still,
                marks: {
                    shape: MarkShape.Lone,
                    kind: Fixture.Lamp,
                    spots: [
                        readSpot(0.549, 0.6, 0, 1),
                        readSpot(0.5, 0.6, 0, 1),
                        readSpot(6.5, 0.6, 0, 1),
                    ],
                },
            },
        ],
        options,
    );
    expect(faults).toEqual(["lanterns/marks#0 names a fixture already marked"]);
    expect(
        records.map(({ id, kind, halos }) => [
            id,
            kind,
            halos.map(({ x, y, z }) =>
                [x, y, z].map((value) => +value.toFixed(3)),
            ),
        ]),
    ).toEqual([
        ["lanterns/marks/0", Fixture.Lamp, [[0.5, 0.6, 0]]],
        ["lanterns/marks/1", Fixture.Lamp, [[6.5, 0.6, 0]]],
    ]);
});

it("measures from a point to the nearest point of a face", () => {
    const face = [0, 0, 0, 4, 0, 0, 0, 4, 0];
    const cases: [string, [number, number, number], number][] = [
        ["over its middle", [1, 1, 2], 2],
        ["past an edge", [2, -3, 0], 3],
        ["past a corner", [-3, -4, 0], 5],
        ["past its long edge", [3, 3, 0], Math.SQRT2],
        ["on it", [1, 2, 0], 0],
    ];
    for (const [name, [x, y, z], metres] of cases)
        expect([name, measureToFace({ x, y, z }, face)]).toEqual([
            name,
            expect.closeTo(metres, 6),
        ]);
});

it("binds each mark to the fixture it names, and reports every one that names none", () => {
    const pane = [readTriangle([0, 0, 0], [1, 0, 0], [0, 1, 0])];
    const lone = (...spots: GlowSpot[]): GlowMarks => ({
        shape: MarkShape.Lone,
        kind: Fixture.Lamp,
        spots,
    });
    const band = (spots: GlowSpot[]): GlowMarks => ({
        shape: MarkShape.Band,
        kind: Fixture.Bulb,
        spots,
    });
    //  Turning marks round a hub at 20 m, two of them on the ring at rest.
    const ring = [0, 1, 2, 3].map((i) => ({
        ...readSpot(0, 20, 0, 0.5),
        orbit: [5, (i * Math.PI) / 2, 0, 0.3] as const,
    }));
    const ringFaces = [
        ...readDiamond([5, 20, 0]),
        ...readDiamond([0, 25, 0]),
        ...readDiamond([-5, 20, 0]),
        ...readDiamond([0, 15, 0]),
    ];
    const cases: [
        string,
        LitFace[],
        GlowMarks,
        {
            halos: number;
            claimed: number;
            faults: string[];
        },
    ][] = [
        //  Marks near a pane.
        [
            "two lamp marks on one pane, 0.5 m apart",
            pane,
            lone(readSpot(0.15, 0.2, 0, 0.25), readSpot(0.65, 0.2, 0, 0.25)),
            {
                halos: 0,
                claimed: 0,
                faults: [
                    "marks#0 stands at no fixture's middle",
                    "marks#1 stands at no fixture's middle",
                ],
            },
        ],
        [
            "a lantern mark whose glass is gone, 0.6 m from a pane",
            moved(readPane(0), 0.6),
            lone(readSpot(0, 0.6, 0, 1)),
            {
                halos: 0,
                claimed: 0,
                faults: ["marks#0 stands at no fixture's middle"],
            },
        ],
        //  The shipped pieces' shapes.
        [
            "a lantern, its mark at its glass's middle",
            readPane(0),
            lone(readSpot(0.5, 0.6, 0, 2)),
            { halos: 1, claimed: 1, faults: [] },
        ],
        [
            "two marks at one lantern's middle",
            readPane(0),
            lone(readSpot(0.5, 0.6, 0, 2), readSpot(0.5, 0.6, 0, 2)),
            {
                halos: 1,
                claimed: 1,
                faults: ["marks#1 names a fixture already marked"],
            },
        ],
        [
            "a mark 4.9 cm off a lantern's middle, before one at it",
            readPane(0),
            lone(readSpot(0.549, 0.6, 0, 2), readSpot(0.5, 0.6, 0, 2)),
            {
                halos: 1,
                claimed: 1,
                faults: ["marks#0 names a fixture already marked"],
            },
        ],
        [
            "two lanterns 6 m apart, a mark at each one's middle",
            [...readPane(0), ...readPane(6)],
            lone(readSpot(0.5, 0.6, 0, 2), readSpot(6.5, 0.6, 0, 2)),
            { halos: 2, claimed: 2, faults: [] },
        ],
        [
            "a coaster's marks along its band",
            moved(readPane(-2, 8, 0.6), 0, 8.7),
            band([readSpot(0, 9, 0, 0.3), readSpot(3, 9, 0, 0.3)]),
            { halos: 2, claimed: 1, faults: [] },
        ],
        [
            "two band marks closer than their half width",
            moved(readPane(-2, 8, 0.6), 0, 8.7),
            band([readSpot(0, 9, 0, 0.3), readSpot(0.2, 9, 0, 0.3)]),
            {
                halos: 1,
                claimed: 1,
                faults: ["marks#1 repeats a mark beside it"],
            },
        ],
        [
            "a wheel's turning marks on its ring",
            ringFaces,
            band(ring),
            {
                halos: 4,
                claimed: 4,
                faults: [],
            },
        ],
        [
            "marks with nothing lit under them",
            [],
            band([readSpot(0, 9, 0)]),
            {
                halos: 0,
                claimed: 0,
                faults: ["marks#0 stands on no lit face"],
            },
        ],
    ];
    for (const [name, faces, marks, expected] of cases) {
        const owned = ownMarks(marks, gatherFixtures(faces), faces);
        expect([
            name,
            {
                halos: owned.halos.length,
                claimed: owned.claimed.length,
                faults: owned.faults,
            },
        ]).toEqual([name, expected]);
    }
});

it("finds a turning mark's bulb where it rests", () => {
    //  Four metres up the ring from its hub, where its bulb is drawn.
    const spot = {
        ...readSpot(0, 10, 0),
        orbit: [4, Math.PI / 2, 0, 1] as const,
    };
    const { records, faults } = collectGlows(
        [
            {
                id: "wheel",
                faces: [...readDiamond([0, 14, 0]), ...readDiamond([0, 10, 0])],
                kinds: only(Fixture.Bulb),
                screens: litOn,
                drift: still,
                marks: {
                    shape: MarkShape.Band,
                    kind: Fixture.Bulb,
                    spots: [spot],
                },
            },
        ],
        options,
    );
    expect(faults).toEqual([]);
    //  The bulb at the hub is no mark's, so it is its own.
    expect(records.map(({ id, halos }) => [id, halos.length])).toEqual([
        ["wheel/marks", 1],
        ["wheel/1", 1],
    ]);
});

it("casts no streak from a fixture away from the sea", () => {
    const { records } = collectGlows(
        [
            {
                id: "inland",
                faces: readDiamond([0, 4, 0]),
                kinds: byArea,
                screens: every,
                drift: still,
            },
        ],
        { ...options, isOverSea: () => false },
    );
    expect(
        records.map(({ halos, streaks, streakScreens }) => [
            halos.length,
            streaks.length,
            streakScreens,
        ]),
    ).toEqual([[1, 0, []]]);
});
