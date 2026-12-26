// @vitest-environment node
import { Ray, Vector3 } from "three";
import { beforeAll, expect, it } from "vitest";
import {
    measureShotDistance,
    type HitZone,
    type ShotTest,
} from "@spawnite/engine";
import {
    ashenWardenFile,
    HeavyClip,
    WardenClip,
} from "../../src/creatures/kinds";
import { shadeCapsules, ShadeKind } from "../../src/night/shades";
import {
    coreMultiplier,
    CreatureZone,
    type KindHead,
    KindPose,
    KindTimeline,
    readKindBlowPose,
    readKindTimelinePose,
    readKindZones,
} from "../../src/weapons/cores";
import { wardenParts } from "../../src/weapons/wardenParts";
import { wardenZoneData } from "../../src/weapons/wardenZones";
import { listRows, type LoadedHead } from "./headCoverage";
import {
    castForward,
    loadRayMesh,
    MeshPart,
    poseRayMesh,
    type RayMesh,
} from "./meshRays";

//  Rays at the warden's drawn mesh against the zones the room holds for
//  it, frame by frame through every clip it has zones for, feet at the
//  origin: what a shot at the warden on screen meets first, and what the
//  room judges it. Each frame is shot from its front, both sides and its
//  back, each ray level from 12 m out.

/** The warden's antlers in its bind pose, apart from its skull: from
 *  1.7 m up beside the middle, and all of it past the crown's 1.76 m. */
const isWardenAntler = ({ x, y }: { x: number; y: number }) =>
    (y > 1.7 && Math.abs(x) > 0.07) || y > 1.76;

let mesh: RayMesh;
/** The mesh's skull alone: its whole outline, whatever stands before it. */
let skullMesh: RayMesh;
let rowsOf: (clip: string, isIn?: (seconds: number) => boolean) => number[];

beforeAll(async () => {
    mesh = await loadRayMesh(ashenWardenFile, isWardenAntler);
    const kept: number[] = [];
    mesh.parts.forEach((part, t) => {
        if (part === MeshPart.Skull) kept.push(t);
    });
    skullMesh = {
        ...mesh,
        index: Uint32Array.from(
            kept.flatMap((t) => [0, 1, 2].map((k) => mesh.index[t * 3 + k])),
        ),
        parts: new Uint8Array(kept.length).fill(MeshPart.Skull),
    };
    const head = { bake: mesh.bake } as unknown as LoadedHead;
    rowsOf = (clip, isIn) => listRows(head, clip, isIn);
}, 120_000);

/** A zone the room holds, with the bounds of its shadow across a view, so
 *  a ray outside them is never measured against it. */
interface ViewedZone {
    zone: HitZone;
    lowX: number;
    highX: number;
    lowY: number;
    highY: number;
}

/** `zones` as a view shot along (-`sin`, 0, `cos`) sees them. */
function viewZones(
    zones: readonly HitZone[],
    cos: number,
    sin: number,
): ViewedZone[] {
    return zones.map((zone) => {
        const { at, to = at, radius } = zone;
        const across = [at, to].map(({ x, z }) => x * cos + z * sin);
        //  A micrometre over, so rounding never leaves a grazed zone out.
        const reach = radius + 1e-6;
        return {
            zone,
            lowX: Math.min(...across) - reach,
            highX: Math.max(...across) + reach,
            lowY: Math.min(at.y, to.y) - reach,
            highY: Math.max(at.y, to.y) + reach,
        };
    });
}

/** The room's judgement of a ray from `origin` along `direction` at a
 *  warden that holds `zones`: whether it hits, and whether for double
 *  damage. */
function judgeRay(
    origin: Vector3,
    direction: Vector3,
    zones: readonly HitZone[],
) {
    const test: ShotTest = {
        ray: new Ray(origin, direction),
        range: 100,
        feet: new Vector3(),
        body: shadeCapsules[ShadeKind.Warden],
        zones,
    };
    const distance = measureShotDistance(test);
    return {
        isHit: Number.isFinite(distance),
        isDouble: test.zone?.multiplier === coreMultiplier,
        isPart: (test.zone?.multiplier ?? coreMultiplier) !== coreMultiplier,
        distance,
    };
}

/** Rays on a 5 cm grid over the whole warden, from its root feet and hem
 *  on the ground to its antlers, across the view each is shot in: wide
 *  enough for the blow's hand, 3.1 m out from the side. */
const starts: { x: number; y: number }[] = [];
for (let x = -3.4; x <= 3.4; x += 0.05)
    for (let y = 0.025; y <= 7; y += 0.05) starts.push({ x, y });

/** Degrees each view turns the warden by: its front, sides and back. */
const views = [0, 90, 180, 270];

/** The side of the cells `measureToDrawn` reads the drawn mesh in. */
const cellSize = 0.05;

/** A cell's key, for cells within 512 of the origin: 25 m of its feet. */
const keyOf = (i: number, j: number, k: number) =>
    ((i + 512) * 1024 + (j + 512)) * 1024 + (k + 512);

/** The cell holding `x`, `y`, `z`, as a key. */
const readCell = (x: number, y: number, z: number) =>
    keyOf(
        Math.round(x / cellSize),
        Math.round(y / cellSize),
        Math.round(z / cellSize),
    );

/** How far `point` stands from the nearest of the `drawn` cells, to the
 *  cell's middle, searched out to 1.2 m. */
function measureToDrawn(drawn: ReadonlySet<number>, point: Vector3) {
    const ci = Math.round(point.x / cellSize);
    const cj = Math.round(point.y / cellSize);
    const ck = Math.round(point.z / cellSize);
    let best = Infinity;
    for (let r = 0; r <= 24 && best > (r - 0.5) * cellSize; r++)
        for (let i = -r; i <= r; i++)
            for (let j = -r; j <= r; j++) {
                //  The shell alone: its near and far cells, and every cell
                //  between them on its other sides.
                const isSide = Math.abs(i) === r || Math.abs(j) === r;
                for (let k = -r; k <= r; k += isSide ? 1 : 2 * r) {
                    if (!drawn.has(keyOf(ci + i, cj + j, ck + k))) continue;
                    best = Math.min(
                        best,
                        Math.hypot(
                            (ci + i) * cellSize - point.x,
                            (cj + j) * cellSize - point.y,
                            (ck + k) * cellSize - point.z,
                        ),
                    );
                }
            }
    return Math.min(best, 1.2);
}

/** The nearest of `points` to (`x`, `y`). */
function measureNearest(
    points: readonly { x: number; y: number }[],
    x: number,
    y: number,
) {
    let nearest = Infinity;
    for (const point of points)
        nearest = Math.min(nearest, Math.hypot(point.x - x, point.y - y));
    return nearest;
}

/** How the room judges the grid's rays in each view of each of `frames`,
 *  a bake row and the pose the room holds at it: the share of rays on the
 *  skull it doubles; the rays on the rest of the mesh it misses, which
 *  stand outside the movement capsule; how far from the skull's whole
 *  outline it doubles a ray that passes no skull, at most; and how far
 *  from the drawn mesh a part's zone stops a ray, at most, in metres
 *  between where it stops and the mesh in any frame that holds its pose,
 *  so a gait's set is judged against its whole stride. */
function measureFrames(frames: readonly (readonly [number, KindHead])[]) {
    let skull = 0;
    let skullDouble = 0;
    let misses = 0;
    let spill = 0;
    //  Per pose: the cells its mesh fills in any frame that holds it, and
    //  where a part's zone stopped a ray.
    const drawn = new Map<string, Set<number>>();
    const stops = new Map<string, Map<number, Vector3>>();
    for (const [row, pose] of frames) {
        const posed = poseRayMesh(mesh, row);
        const zones = readKindZones(ShadeKind.Warden, pose);
        const cells = drawn.get(String(pose)) ?? new Set<number>();
        drawn.set(String(pose), cells);
        for (let i = 0; i < posed.length; i += 3)
            cells.add(readCell(posed[i], posed[i + 1], posed[i + 2]));
        const stopped = stops.get(String(pose)) ?? new Map<number, Vector3>();
        stops.set(String(pose), stopped);
        const turned = new Float32Array(posed.length);
        for (const degrees of views) {
            const cos = Math.cos((degrees * Math.PI) / 180);
            const sin = Math.sin((degrees * Math.PI) / 180);
            for (let i = 0; i < posed.length; i += 3) {
                turned[i] = posed[i] * cos + posed[i + 2] * sin;
                turned[i + 1] = posed[i + 1];
                turned[i + 2] = -posed[i] * sin + posed[i + 2] * cos;
            }
            const hits = castForward(mesh, turned, starts, -12);
            const skullHits = castForward(skullMesh, turned, starts, -12);
            const outline = starts.filter((_, i) => skullHits[i]);
            //  Each ray in the warden's own frame: the view's turn undone.
            const direction = new Vector3(-sin, 0, cos);
            const viewed = viewZones(zones, cos, sin);
            starts.forEach(({ x, y }, i) => {
                const origin = new Vector3(
                    x * cos + 12 * sin,
                    y,
                    x * sin - 12 * cos,
                );
                const { isHit, isDouble, isPart, distance } = judgeRay(
                    origin,
                    direction,
                    viewed
                        .filter(
                            (zone) =>
                                x >= zone.lowX &&
                                x <= zone.highX &&
                                y >= zone.lowY &&
                                y <= zone.highY,
                        )
                        .map(({ zone }) => zone),
                );
                const part = hits[i]?.part;
                if (isPart) {
                    const stop = origin
                        .clone()
                        .addScaledVector(direction, distance);
                    stopped.set(readCell(stop.x, stop.y, stop.z), stop);
                }
                if (part === MeshPart.Skull) {
                    skull++;
                    if (isDouble) skullDouble++;
                } else if (part !== undefined && !isHit) misses++;
                if (isDouble && !skullHits[i])
                    spill = Math.max(spill, measureNearest(outline, x, y));
            });
        }
    }
    let partSpill = 0;
    for (const [pose, stopped] of stops)
        for (const stop of stopped.values())
            partSpill = Math.max(
                partSpill,
                measureToDrawn(drawn.get(pose)!, stop),
            );
    return { skull: skullDouble / skull, misses, spill, partSpill };
}

/** Each row of `clip` with the pose the room holds at its seconds. The
 *  last row is read just inside the clip's end, where a timeline that
 *  ends with its clip still holds it. */
function timeFrames(
    clip: string,
    readPose: (seconds: number) => KindHead | null,
): (readonly [number, KindHead])[] {
    const baked = mesh.bake.clips[clip];
    return rowsOf(clip).flatMap((row, frame) => {
        const pose = readPose(
            Math.min(
                (frame * baked.seconds) / (baked.frames - 1),
                baked.seconds - insideEnd,
            ),
        );
        return pose === null ? [] : [[row, pose] as const];
    });
}

/** Seconds before a clip's end that its last row is read at. */
const insideEnd = 1e-3;

/** The most metres off the drawn mesh a part's zone stops a ray, in any
 *  case. A part deals the body's damage, which the movement capsule deals
 *  up to about a metre off the drawn body, so it stays inside that. */
const partSpillBound = 0.75;

/** Each case: its name, its frames, the least share of its skull's rays
 *  it doubles, and the most metres off the skull's outline it doubles a
 *  ray. A gait holds one set of zones over its whole stride, whose phase
 *  the room does not know; a timeline holds each frame's own. */
const cases: readonly (readonly [
    string,
    () => (readonly [number, KindHead])[],
    number,
    number,
])[] = [
    [
        "standing",
        () =>
            rowsOf(HeavyClip.Idle)
                .filter((_, i) => i % 3 === 0)
                .map((row) => [row, KindPose.Standing]),
        0.95,
        0.3,
    ],
    [
        "walking",
        () => rowsOf(HeavyClip.Walk).map((row) => [row, KindPose.Walking]),
        0.95,
        0.3,
    ],
    //  The bound is the head's travel over the stride, about 0.6 m.
    [
        "the gallop",
        () => rowsOf(HeavyClip.Gallop).map((row) => [row, KindPose.Running]),
        0.975,
        0.6,
    ],
    [
        "the notice",
        () =>
            timeFrames(HeavyClip.Notice, (s) =>
                readKindTimelinePose(ShadeKind.Warden, KindTimeline.Notice, s),
            ),
        0.95,
        0.3,
    ],
    ...(
        [
            [
                "its turn to the left",
                WardenClip.TurnLeft,
                KindTimeline.TurnLeft,
            ],
            [
                "its turn to the right",
                WardenClip.TurnRight,
                KindTimeline.TurnRight,
            ],
            ["its roar", WardenClip.Roar, KindTimeline.Roar],
            ["its throw", WardenClip.Throw, KindTimeline.Throw],
        ] as const
    ).map(
        ([name, clip, timeline]) =>
            [
                name,
                () =>
                    timeFrames(clip, (s) =>
                        readKindTimelinePose(ShadeKind.Warden, timeline, s),
                    ),
                0.95,
                0.3,
            ] as const,
    ),
    [
        "the blow",
        () =>
            timeFrames(HeavyClip.Blow, (s) =>
                readKindBlowPose(ShadeKind.Warden, s),
            ),
        0.95,
        0.3,
    ],
    [
        "the flinch from the left",
        () =>
            timeFrames(HeavyClip.HitLeft, (s) =>
                readKindTimelinePose(
                    ShadeKind.Warden,
                    KindTimeline.FlinchLeft,
                    s,
                ),
            ),
        0.94,
        0.3,
    ],
    [
        "the flinch from the right",
        () =>
            timeFrames(HeavyClip.HitRight, (s) =>
                readKindTimelinePose(
                    ShadeKind.Warden,
                    KindTimeline.FlinchRight,
                    s,
                ),
            ),
        0.94,
        0.3,
    ],
];

it.each(cases)(
    "doubles the warden's skull, hits all it shows and spills little through %s",
    (name, frames, skull, spill) => {
        const measured = measureFrames(frames());
        expect(measured.skull, name).toBeGreaterThanOrEqual(skull);
        expect(measured.misses, name).toBe(0);
        expect(measured.spill, name).toBeLessThan(spill);
        expect(measured.partSpill, name).toBeLessThan(partSpillBound);
    },
    300_000,
);

//  A kneel takes no damage, so a head hit there marks and deals nothing:
//  its marks still fall where it is drawn.
it("marks the warden's skull, hits all it shows and spills little through its kneel", () => {
    const measured = measureFrames(
        timeFrames(WardenClip.Kneel, (s) =>
            readKindTimelinePose(ShadeKind.Warden, KindTimeline.Kneel, s),
        ),
    );
    expect(measured.skull).toBeGreaterThan(0.95);
    expect(measured.misses).toBe(0);
    expect(measured.spill).toBeLessThan(0.3);
    expect(measured.partSpill).toBeLessThan(partSpillBound);
}, 300_000);

it("names the warden's skull at twice its damage and the rest at its body damage", () => {
    for (const pose of [
        KindPose.Standing,
        KindPose.Walking,
        KindPose.Running,
        "notice:0",
        "kneel:0",
        "flinch-left:0",
        0,
    ] as const) {
        const [head, ...parts] = readKindZones(ShadeKind.Warden, pose);
        expect(head?.name, `${pose}`).toBe(CreatureZone.Core);
        //  An antler takes a zone only where it stands outside the movement
        //  capsule, as its tips do standing.
        if (pose === KindPose.Standing)
            expect(
                parts.some((part) => part.name === CreatureZone.Antler),
            ).toBe(true);
        for (const part of parts) {
            expect([
                CreatureZone.Core,
                CreatureZone.Antler,
                CreatureZone.Arm,
                CreatureZone.Hand,
                CreatureZone.Robe,
            ]).toContain(part.name);
            expect(part.multiplier).toBe(
                part.name === CreatureZone.Core ? coreMultiplier : 1,
            );
        }
    }
});

//  The room sends a timed frame's whole list to every page near the
//  warden each time the frame changes, and a gait's only when the gait
//  changes. A hem of 72 capsules a frame cost 53.6 kB a page per blow.
const timedRobeBound = 20;
const gaitRobeBound = 100;

it("keeps the warden's hem to a few capsules a timed frame", () => {
    const robes = (parts: readonly (readonly [string, unknown])[]) =>
        parts.filter(([name]) => name === CreatureZone.Robe).length;
    for (const [name, frames] of Object.entries(wardenParts.timelines))
        frames.forEach((parts, frame) =>
            expect(robes(parts), `${name} frame ${frame}`).toBeLessThanOrEqual(
                timedRobeBound,
            ),
        );
    const { standing } = wardenZoneData.poses;
    for (const [name, parts] of [
        ["standing", standing.parts] as const,
        ...Object.entries(wardenParts.poses),
    ])
        expect(robes(parts), name).toBeLessThanOrEqual(gaitRobeBound);
});
