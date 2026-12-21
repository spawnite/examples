// @vitest-environment node
import { measureEndStands } from "../../../src/views/court/standLayout";
import { buildFlags, flagFeet } from "../../../src/views/venue/FestivalFlags";
import { buildFestivalRig } from "../../../src/views/venue/FestivalRig";
import { expect, it } from "vitest";
import {
    maxDampReach,
    measureWaterline,
    seaSide,
} from "../../../src/arena/coast";
import { readLineup } from "../../../src/views/lobby/lobbyStage";
import {
    type ArenaNumbers,
    readArenaNumbers,
} from "../../../src/arena/dimensions";
import {
    buildArenaSurface,
    measureFlatWallTop,
    measureShell,
    readKeptCuts,
} from "../../../src/arena/surface";
import { tuningDefaults } from "../../../src/tuning/defaults";
import { readBoardTop } from "../../../src/views/court/boardRun";
import {
    backPanel,
    buildEndStands,
} from "../../../src/views/court/standGeometry";

const numbers = readArenaNumbers(tuningDefaults);

it("groups shirts across several seats without making a solid row", () => {
    const seats = buildEndStands(numbers).seats;
    const shirts = seats.map((seat) => seat.shirt);
    expect(shirts.slice(0, shirts.length / 2)).toEqual(
        shirts.slice(shirts.length / 2),
    );
    expect(new Set(shirts).size).toBeGreaterThanOrEqual(6);
    let run = 1;
    let longest = 0;
    for (let i = 1; i < shirts.length; i++) {
        run = shirts[i] === shirts[i - 1] ? run + 1 : 1;
        longest = Math.max(longest, run);
    }
    expect(longest).toBeGreaterThanOrEqual(6);
    expect(longest).toBeLessThanOrEqual(12);
});

/** Every vertex of the stands' build, or of the uprights and their
 *  fittings, as [x, y, z, glow]. */
function readVertices(
    arena: ArenaNumbers = numbers,
    part: "geometry" | "fittings" = "geometry",
) {
    const geometry = buildEndStands(arena)[part];
    const position = geometry.getAttribute("position");
    const glow = geometry.getAttribute("glow");
    return Array.from({ length: position.count }, (_, index) => ({
        x: position.getX(index),
        y: position.getY(index),
        z: position.getZ(index),
        glow: glow.getX(index),
    }));
}

/** The other end's chase eye, read with `spawnite play aim` behind a car
 *  5 m off its own end wall: metres inside that wall and up. */
const eye = { inside: 1.9, height: 1.56 };

it.each([
    ["the default court", numbers],
    ["the flat court", { ...numbers, curveRadius: 0 }],
    ["a 4 m curve", { ...numbers, curveRadius: 4 }],
    ["the 32 m court", { ...numbers, length: 32 }],
])(
    "keeps every tier light and spectator out of the sightline of a ball up to 3.5 m within 5 m of the far wall on %s",
    (_, arena) => {
        const ballTop = 3.5 + tuningDefaults.ballRadius;
        const eyeAlong = arena.length / 2 - eye.inside;
        //  Where the eye's ray to a point at `along`, `y` crosses the
        //  nearest plane of the band, where it rises most steeply.
        const crossing = (along: number, y: number) =>
            eye.height +
            ((y - eye.height) * (arena.length / 2 - 5 + eyeAlong)) /
                (along + eyeAlong);
        //  The stands' backs face the world outside, behind their walls.
        const stands = measureEndStands(arena);
        const isBack = ({ x, z }: { x: number; z: number }) =>
            Math.abs(x) >=
            (Math.abs(z) < stands.middle.half - 1e-6
                ? stands.back
                : stands.outerBlocks.wall) +
                backPanel -
                1e-6;
        const lit = readVertices(arena).filter(
            (vertex) => vertex.glow > 0 && !isBack(vertex),
        );
        expect(lit.length).toBeGreaterThan(0);
        for (const { x, y } of lit)
            expect(crossing(Math.abs(x), y)).toBeGreaterThan(ballTop);
        for (const { at } of buildEndStands(arena).seats)
            expect(crossing(Math.abs(at.x), at.y)).toBeGreaterThan(ballTop);
    },
);

it("rises in tiers well above the board, the outer blocks stepped down", () => {
    const heights = (keep: (z: number) => boolean) =>
        readVertices()
            .filter(
                ({ x, y }) => Math.abs(x) > numbers.length / 2 + 1 && y < 15,
            )
            .filter(({ z }) => keep(Math.abs(z)))
            .map(({ y }) => y);
    const top = Math.max(...heights(() => true));
    const outerTop = Math.max(...heights((z) => z > 8));
    expect(top).toBeGreaterThan(10);
    expect(outerTop).toBeLessThan(top - 1);
});

/** How far a point stands inside the drawn court's rounded shell,
 *  negative behind it. */
function measureClearance(
    arena: ArenaNumbers,
    x: number,
    y: number,
    z: number,
) {
    return measureShell(buildArenaSurface(arena), { x, y, z }).clearance;
}

/** An upright reaches this far into the wall it stands against. */
const overlap = 0.01;

/** Whether a point is the overlap inside a flat stretch of the shell: on
 *  a rounded stretch the shell falls away from the upright's flat face. */
function isOnFlatFace(arena: ArenaNumbers, x: number, y: number, z: number) {
    return Math.abs(measureClearance(arena, x, y, z) - overlap) < 1e-3;
}

it.each([
    ["the default court", numbers, 8],
    ["the flat court", { ...numbers, curveRadius: 0 }, 8],
    ["sharp square corners", { ...numbers, cornerCut: 0, curveRadius: 0 }, 4],
    ["square corners the curve rounds", { ...numbers, cornerCut: 0 }, 8],
    ["no top edge", { ...numbers, topEdge: 0 }, 8],
    ["cuts the curve absorbs", { ...numbers, cornerCut: 0.5, topEdge: 1 }, 8],
    [
        "a narrow end with no flat face",
        { ...numbers, width: 30, cornerCut: 14 },
        4,
    ],
])(
    "ends each upright in a low clamp on the board's rail, on the shell's flat faces, on %s",
    (_, arena, count) => {
        const { uprights } = buildEndStands(arena);
        expect(uprights).toHaveLength(count);
        const boardTop = readBoardTop(arena);
        const fittings = readVertices(arena, "fittings");
        for (const upright of uprights) {
            const own = fittings.filter(
                ({ x, z }) =>
                    Math.abs(x - upright.x) < 0.5 &&
                    Math.abs(z - upright.z) < 0.5,
            );
            //  The collar's 0.16 m and the cap's 0.04 m over the board's top.
            const top = Math.max(...own.map(({ y }) => y));
            expect(top).toBeCloseTo(boardTop + 0.2, 5);
            //  The post's own section, under the plate at the board's top.
            const post = own.filter(({ y }) => y < boardTop - 0.01);
            const xs = post.map(({ x }) => x);
            const zs = post.map(({ z }) => z);
            //  The post's two inner edges, on the court's side, carried up to
            //  the cap's height.
            const innerX = upright.x > 0 ? Math.min(...xs) : Math.max(...xs);
            const innerZ = upright.z > 0 ? Math.min(...zs) : Math.max(...zs);
            const edges = [
                [innerX, Math.min(...zs)],
                [innerX, Math.max(...zs)],
                [Math.min(...xs), innerZ],
                [Math.max(...xs), innerZ],
            ];
            //  Some inner edge of the post reaches the overlap into a flat
            //  stretch of the shell at the cap.
            const touching = edges.filter(([x = 0, z = 0]) =>
                isOnFlatFace(arena, x, top - 0.05, z),
            );
            expect(touching.length).toBeGreaterThanOrEqual(1);
        }
    },
);

/** The fittings' boxes, each as its least and most x, y and z: the
 *  batch writes 30 vertices a box, five faces with no floor. */
function readFittingBoxes(arena: ArenaNumbers) {
    const corners = readVertices(arena, "fittings");
    expect(corners.length % 30).toBe(0);
    return Array.from({ length: corners.length / 30 }, (_, box) => {
        const own = corners.slice(box * 30, box * 30 + 30);
        const span = (axis: "x" | "y" | "z") => {
            const values = own.map((corner) => corner[axis]);
            return [Math.min(...values), Math.max(...values)] as const;
        };
        return { x: span("x"), y: span("y"), z: span("z") };
    });
}

it.each([
    ["the default court", numbers],
    ["the flat court", { ...numbers, curveRadius: 0 }],
    ["sharp square corners", { ...numbers, cornerCut: 0, curveRadius: 0 }],
    ["square corners the curve rounds", { ...numbers, cornerCut: 0 }],
    ["cuts the curve absorbs", { ...numbers, cornerCut: 0.5, topEdge: 1 }],
    [
        "square corners a tight curve rounds",
        { ...numbers, cornerCut: 0, curveRadius: 0.05 },
    ],
    [
        "a narrow end with a short flat face",
        { ...numbers, width: 30, cornerCut: 14, curveRadius: 1.5 },
    ],
])(
    "stacks each upright's fittings without overlap, none nearer the court than the upright, on %s",
    (_, arena) => {
        const boxes = readFittingBoxes(arena);
        //  Two boxes overlap where they share some volume, so their faces
        //  over it fight in the depth buffer.
        const share = (a: readonly number[], b: readonly number[]) =>
            Math.min(a[1] ?? 0, b[1] ?? 0) - Math.max(a[0] ?? 0, b[0] ?? 0);
        for (const [index, a] of boxes.entries())
            for (const b of boxes.slice(index + 1))
                expect(
                    Math.min(share(a.x, b.x), share(a.y, b.y), share(a.z, b.z)),
                ).toBeLessThanOrEqual(1e-4);
        const half = 0.14;
        const { uprights } = buildEndStands(arena);
        expect(uprights.length).toBeGreaterThan(0);
        for (const { x, z } of boxes) {
            const middle = { x: (x[0] + x[1]) / 2, z: (z[0] + z[1]) / 2 };
            const away = (one: { x: number; z: number }) =>
                Math.hypot(one.x - middle.x, one.z - middle.z);
            const upright = uprights.reduce((best, one) =>
                away(one) < away(best) ? one : best,
            );
            //  An axis faces the court where the upright stands past the
            //  court's edge along it, as on an end wall for x.
            const nearest = (span: readonly number[], at: number) =>
                Math.min(...span.map((value) => Math.sign(at) * value));
            if (Math.abs(upright.x) > arena.length / 2)
                expect(nearest(x, upright.x)).toBeGreaterThanOrEqual(
                    Math.abs(upright.x) - half - 1e-4,
                );
            if (Math.abs(upright.z) > arena.width / 2)
                expect(nearest(z, upright.z)).toBeGreaterThanOrEqual(
                    Math.abs(upright.z) - half - 1e-4,
                );
        }
    },
);

//  The cage frame line's height: where a wall's flat face ends under its
//  top edge or the roof, at a point on a side, an end or a corner wall.
it.each([
    ["the default court", numbers],
    ["the flat court", { ...numbers, curveRadius: 0 }],
    ["a 4 m curve", { ...numbers, curveRadius: 4 }],
    ["no top edge", { ...numbers, topEdge: 0 }],
    ["cuts the curve absorbs", { ...numbers, cornerCut: 0.5, topEdge: 1 }],
    ["a wide top edge", { ...numbers, topEdge: 8 }],
])("finds each wall's flat top on %s", (_, arena) => {
    const { length, width, cornerCut } = arena;
    const half = Math.SQRT1_2;
    const walls = [
        { at: { x: 3, z: width / 2 }, normal: { x: 0, z: 1 } },
        { at: { x: length / 2, z: -2 }, normal: { x: 1, z: 0 } },
        ...(readKeptCuts(arena).keepsCorner
            ? [
                  {
                      at: {
                          x: length / 2 - cornerCut / 2,
                          z: -(width / 2 - cornerCut / 2),
                      },
                      normal: { x: half, z: -half },
                  },
              ]
            : []),
    ];
    for (const wall of walls) {
        const top = measureFlatWallTop(arena, wall);
        const inX = wall.at.x - wall.normal.x * overlap;
        const inZ = wall.at.z - wall.normal.z * overlap;
        expect(isOnFlatFace(arena, inX, top - 0.05, inZ)).toBe(true);
        expect(isOnFlatFace(arena, inX, 6, inZ)).toBe(true);
        expect(isOnFlatFace(arena, inX, top + 0.3, inZ)).toBe(false);
    }
});

it("winds every face of both stands to face the way its normal points", () => {
    //  The stand draws its faces from one side only, so a face wound
    //  against its normal shows its back through the piece, as a mirrored
    //  slab once did on the orange end's cheeks.
    const { geometry } = buildEndStands(numbers);
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const corner = (index: number) =>
        [
            position.getX(index),
            position.getY(index),
            position.getZ(index),
        ] as const;
    let against = 0;
    for (let index = 0; index < position.count; index += 3) {
        const [ax, ay, az] = corner(index);
        const [bx, by, bz] = corner(index + 1);
        const [cx, cy, cz] = corner(index + 2);
        const [ux, uy, uz] = [bx - ax, by - ay, bz - az];
        const [vx, vy, vz] = [cx - ax, cy - ay, cz - az];
        const facing =
            (uy * vz - uz * vy) * normal.getX(index) +
            (uz * vx - ux * vz) * normal.getY(index) +
            (ux * vy - uy * vx) * normal.getZ(index);
        if (facing < 0) against++;
    }
    expect(against).toBe(0);
});

it.each([numbers, { ...numbers, length: 32, width: 30, cornerCut: 14 }])(
    "keeps the festival rig over the far stand and off the court",
    (arena) => {
        const stand = measureEndStands(arena);
        const { home: rig, play, opposite } = buildFestivalRig(stand, true);
        expect(play.getAttribute("position")).toBe(
            rig.getAttribute("position"),
        );
        expect(opposite.index).toBe(play.index);
        expect(opposite.getAttribute("position")).toBe(
            play.getAttribute("position"),
        );
        expect(play.index?.count).toBeLessThan(700 * 3);
        const night = play.getAttribute("color");
        const orange = opposite.getAttribute("color");
        let dyed = 0;
        expect(night.count).toBe(rig.getAttribute("position").count);
        for (let i = 0; i < night.count; i++) {
            if (night.getZ(i) > orange.getZ(i) + 0.05) {
                expect(orange.getX(i)).toBeGreaterThan(night.getX(i));
                dyed++;
            }
            expect(night.getX(i)).toBeLessThanOrEqual(0.25);
            expect(night.getY(i)).toBeLessThan(0.33);
            expect(night.getZ(i)).toBeLessThan(0.25);
        }
        expect(dyed).toBeGreaterThan(100);
        opposite.dispose();
        rig.computeBoundingBox();
        const box = rig.boundingBox;
        expect(box?.min.x).toBeGreaterThanOrEqual(stand.front);
        expect(box?.max.x).toBeLessThanOrEqual(stand.outer);
        expect(box?.min.y).toBeGreaterThan(stand.railTop);
        expect(box?.min.z).toBeGreaterThanOrEqual(-stand.outerBlocks.half);
        expect(box?.max.z).toBeLessThanOrEqual(stand.outerBlocks.half);
        rig.dispose();
        play.dispose();
    },
);

it("keeps four banners on dry sand between the rear and right bays", () => {
    const posts: number[] = [];
    const slots = [...readLineup(4, 16 / 9), ...readLineup(4, 3440 / 1440)];
    let clearance = Infinity;
    for (let i = 0; i < flagFeet.length; i += 3) {
        const x = flagFeet[i];
        const z = flagFeet[i + 2] ?? 0;
        expect(x).toBeGreaterThan(-41.72);
        expect(measureWaterline(numbers, x) - z * seaSide).toBeGreaterThan(
            maxDampReach,
        );
        for (const slot of slots)
            clearance = Math.min(clearance, Math.hypot(x - slot.x, z - slot.z));
        if (
            (flagFeet[i + 1] ?? 1) <= 0 &&
            !posts.some((at) => Math.abs(z - at) < 0.03)
        )
            posts.push(z);
    }
    expect(posts).toHaveLength(4);
    expect(clearance).toBeGreaterThan(2);
});
it("keeps all four distant flags in fewer than 500 triangles", () => {
    const { geometry } = buildFlags(true);
    expect(geometry.index?.count).toBeLessThan(1500);
    const uv = geometry.getAttribute("uv");
    const faces = new Set<number>();
    for (let vertex = 0; vertex < uv.count; vertex++)
        faces.add(Math.min(3, Math.floor(4 * uv.getX(vertex))));
    expect(faces.size).toBe(4);
    geometry.dispose();
});

it("shades the folds across the printed banners below the bloom threshold", () => {
    const { geometry } = buildFlags();
    const color = geometry.getAttribute("color");
    const light = Array.from(
        { length: color.count },
        (_, i) =>
            0.2126 * color.getX(i) +
            0.7152 * color.getY(i) +
            0.0722 * color.getZ(i),
    );
    expect(Math.max(...light)).toBeLessThan(1.25);
    const uv = geometry.getAttribute("uv");
    const across = light.filter(
        (_, i) => uv.getY(i) === 0.5 && uv.getX(i) < 0.25,
    );
    expect(Math.max(...across) - Math.min(...across)).toBeGreaterThan(0.25);
    geometry.dispose();
});

it("moves the free hems and their light while the poles stay planted", () => {
    const { geometry } = buildFlags();
    const at = geometry.getAttribute("position");
    const gust = geometry.getAttribute("gustPosition");
    const light = geometry.getAttribute("color");
    const lit = geometry.getAttribute("gustLight");
    const uv = geometry.getAttribute("uv");
    const changed = new Set<number>();
    for (let i = 0; i < at.count; i++) {
        const motion = Math.hypot(
            at.getX(i) - gust.getX(i),
            at.getY(i) - gust.getY(i),
            at.getZ(i) - gust.getZ(i),
        );
        if (uv.getY(i) === 1 || at.getY(i) < 0 || (uv.getX(i) * 4) % 1 < 0.02)
            expect(motion).toBe(0);
        if (motion > 0.025 && Math.abs(light.getX(i) - lit.getX(i)) > 0.1)
            changed.add(Math.floor(uv.getX(i) * 4));
    }
    expect(changed.size).toBe(4);
    geometry.dispose();
});

it("lets sunlight through the pitched folds of the orange canopy", () => {
    const stand = measureEndStands(numbers);
    const { home: rig, play, opposite } = buildFestivalRig(stand, false);
    opposite.dispose();
    play.dispose();
    const at = rig.getAttribute("position");
    const color = rig.getAttribute("color");
    const reds: number[] = [];
    for (let i = 0; i < color.count; i++) {
        if (
            at.getY(i) > stand.middle.top + 2 &&
            color.getZ(i) < 0.01 &&
            color.getY(i) < 0.12
        )
            reds.push(color.getX(i));
    }
    expect(Math.max(...reds)).toBeGreaterThan(1.1);
    expect(Math.min(...reds)).toBeLessThan(0.5);
    rig.dispose();
});
