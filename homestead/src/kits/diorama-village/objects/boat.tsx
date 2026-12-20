import {
    convexHull,
    cosine,
    cylinder,
    defineMapObject,
    sine,
    type ColliderOptions,
    type MapObjectBuildContext,
    type MapObjectPlacement,
    type MapObjectViewProps,
    type PixelTexture,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import { createMeshBuilder, type MeshBuilder, type Point } from "../meshes";
import { planks } from "../painters/buildings";
import {
    hullBlue,
    hullGreen,
    hullNatural,
    hullRed,
    hullWhite,
    trimWood,
} from "../painters/furniture";
import { canvas } from "../painters/props";

/** The paint on a boat's planks. */
export enum BoatPaint {
    Natural = "natural",
    White = "white",
    Blue = "blue",
    Red = "red",
    Green = "green",
}

/** The planks each paint lays. */
export const hullTextures: Record<BoatPaint, PixelTexture> = {
    [BoatPaint.Natural]: hullNatural,
    [BoatPaint.White]: hullWhite,
    [BoatPaint.Blue]: hullBlue,
    [BoatPaint.Red]: hullRed,
    [BoatPaint.Green]: hullGreen,
};

/** Where a boat's mooring post stands: beside its bow on its own left,
 *  +x, or its right, -x, or ahead of its bow. */
export enum MooringPost {
    None = "none",
    Left = "left",
    Right = "right",
    Ahead = "ahead",
}

export const boatFields = z.strictObject({
    length: z
        ._default(z.number().check(z.gte(2.6), z.lte(5)), 3.6)
        .check(z.describe("Metres from stern to bow, the bow at its front.")),
    paint: z
        ._default(z.enum(BoatPaint), BoatPaint.White)
        .check(z.describe("The paint on its hull's planks.")),
    oars: z
        ._default(z.boolean(), true)
        .check(z.describe("A pair of oars lying in it along its length.")),
    post: z
        ._default(z.enum(MooringPost), MooringPost.None)
        .check(
            z.describe(
                "A mooring post with a rope to its bow: on its own left (+x) or right beside the bow, or ahead of it, standing on the ground under it, a deck or the bed.",
            ),
        ),
});

//  A harbour's rowing boat, as Stardew Valley's and Animal Crossing's
//  docks moor one: about 3.6 m long and 1.3 m in the beam, 0.5 m from
//  keel to gunwale amidships, its sheer rising 0.2 m to the bow and 0.08
//  m to the transom, drawing 0.12 m. Stations run stern to bow, each a
//  share of the length and of the half beam.
export const boatProportions = {
    beamShare: 0.36,
    depth: 0.5,
    draught: 0.12,
    sheer: { bow: 0.2, stern: 0.08 },
    stations: [
        [0, 0.62],
        [0.12, 0.86],
        [0.3, 0.98],
        [0.5, 1],
        [0.7, 0.9],
        [0.86, 0.6],
        [1, 0.03],
    ],
    //  The bilge's turn: a share of the half beam, and metres over the keel.
    bilge: { across: 0.78, up: 0.14 },
    //  The keel lifts this far at the bow, from 0.7 of the length.
    keelRise: 0.22,
    //  Pulled up on dry ground, it lies over on its bilge.
    listRadians: 0.11,
    thwarts: [0.3, 0.6],
    //  The inside's paint, a little in its own shade.
    insideShade: 0.9,
    //  Floorboards over the bilge, over the waterline, so the water's
    //  surface never shows inside the hull.
    floor: 0.18,
    rail: 0.035,
    //  The stem's post stands this far inside the bow's point.
    stem: 0.04,
    post: { radius: 0.09, over: 0.75, gap: 0.35, ahead: 0.55, along: 0.25 },
    rope: 0.018,
} as const;

/** What the boat's build and view take. */
export type BoatShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Point, typeof boatFields>,
    "fields" | "readGroundHeight" | "findWaterHeight"
>;

const square = (value: number) => value * value;

/** What shapes a hull's planks, a rowing boat's or a ship's: its beam as
 *  a share of its length, its depth, its sheer at each end, its stations
 *  stern to bow as shares of the length and of the half beam, its
 *  bilge's turn and the keel's rise at the bow. */
export interface HullProportions {
    beamShare: number;
    depth: number;
    draught: number;
    sheer: { bow: number; stern: number };
    stations: readonly (readonly [number, number])[];
    bilge: { across: number; up: number };
    keelRise: number;
}

/** A cross-section's corners across the hull, from its left gunwale over
 *  the keel to its right, as x and y over the keel. */
export const sectionAt = (
    share: number,
    halfBeam: number,
    proportions: HullProportions = boatProportions,
) => {
    const { depth, sheer, stations, bilge, keelRise } = proportions;
    let index = 0;
    while (index < stations.length - 2 && stations[index + 1][0] < share)
        index += 1;
    const [from, fromWidth] = stations[index];
    const [to, toWidth] = stations[index + 1];
    const t = (share - from) / (to - from);
    const half = halfBeam * (fromWidth + (toWidth - fromWidth) * t);
    const top =
        depth +
        (share < 0.5
            ? sheer.stern * square(1 - share / 0.5)
            : sheer.bow * square((share - 0.5) / 0.5));
    const bottom = keelRise * square(Math.max(0, (share - 0.7) / 0.3));
    const turn = bottom + bilge.up;
    return {
        half,
        top,
        bottom,
        corners: [
            [half, top],
            [half * bilge.across, turn],
            [0, bottom],
            [-half * bilge.across, turn],
            [-half, top],
        ] as const,
    };
};

/** Metres down the hull's skin from the gunwale to each corner of a
 *  section, so the strakes run along the sheer. */
const girths = [0, 0.4, 0.66, 0.4, 0] as const;

/** Where the boat floats or lies, its list, where its post stands and
 *  its rope runs: the same in the build and the view. */
export function measureBoat({
    fields,
    readGroundHeight,
    findWaterHeight,
}: BoatShapeOptions) {
    const { length } = fields;
    const halfBeam = (length * boatProportions.beamShare) / 2;
    const water = findWaterHeight(0, 0);
    const listRadians = water === null ? boatProportions.listRadians : 0;
    const cos = cosine(listRadians);
    const sin = sine(listRadians);
    /** A point of the hull, x across and y over the keel, laid over by the
     *  list about the keel. */
    const lay = ([x, y, z]: Point): Point => [
        x * cos - y * sin,
        x * sin + y * cos,
        z,
    ];
    const support = measureSupport({
        length,
        halfBeam,
        lay,
        readGroundHeight,
    });
    const isAfloat =
        water !== null && water - boatProportions.draught > support;
    const keel = isAfloat ? water - boatProportions.draught : support;
    const place = (point: Point): Point => {
        const [x, y, z] = lay(point);
        return [x, keel + y, z];
    };
    const { post: postProportions } = boatProportions;
    const postAt: Record<Exclude<MooringPost, MooringPost.None>, Point> = {
        [MooringPost.Left]: [
            halfBeam + postProportions.gap,
            0,
            length * postProportions.along,
        ],
        [MooringPost.Right]: [
            -halfBeam - postProportions.gap,
            0,
            length * postProportions.along,
        ],
        [MooringPost.Ahead]: [0, 0, length / 2 + postProportions.ahead],
    };
    let post: { foot: Point; top: number } | null = null;
    //  The rope from the bow's top, sagging to the post, never under the
    //  water: its start, its middle and its end.
    let rope: readonly [Point, Point, Point] | null = null;
    if (fields.post !== MooringPost.None) {
        const [x, , z] = postAt[fields.post];
        const foot = readGroundHeight(x, z);
        const surface = findWaterHeight(x, z);
        const top = Math.max(foot, surface ?? foot) + postProportions.over;
        post = { foot: [x, foot, z], top };
        const start = place([
            0,
            sectionAt(1, halfBeam).top,
            length / 2 - boatProportions.stem,
        ]);
        const end: Point = [x, top - 0.15, z];
        const [middleX, middleZ] = [
            (start[0] + end[0]) / 2,
            (start[2] + end[2]) / 2,
        ];
        const below = findWaterHeight(middleX, middleZ);
        rope = [
            start,
            [
                middleX,
                Math.max(
                    (start[1] + end[1]) / 2 - 0.12,
                    (below ?? -Infinity) + 0.05,
                ),
                middleZ,
            ],
            end,
        ];
    }
    return {
        length,
        halfBeam,
        keel,
        isAfloat,
        listRadians,
        place,
        post,
        rope,
    };
}

/** What `measureSupport` reads. */
interface SupportOptions extends Pick<BoatShapeOptions, "readGroundHeight"> {
    length: number;
    halfBeam: number;
    /** A point over the keel, as the list lays it. */
    lay: (point: Point) => Point;
}

/** The lowest keel at which the hull's underside clears the ground over
 *  its whole plan, from the keel up its bilges to its gunwales, so a
 *  raised cell, a step or a deck's edge anywhere under it never cuts the
 *  hull. A grid of points a fifth of a metre apart covers the plan, and
 *  each square of four takes its highest ground against its lowest
 *  underside, so an edge that falls between two points still counts.
 *  ponytail: a raised sliver narrower than a fifth of a metre can fall
 *  inside one square unseen; a walk of the cells the plan crosses would
 *  close it. */
export function measureSupport({
    length,
    halfBeam,
    lay,
    readGroundHeight,
}: SupportOptions) {
    const spacing = 0.2;
    const alongCount = Math.ceil(length / spacing);
    const acrossCount = Math.ceil(halfBeam / spacing);
    //  Each point's ground and laid underside, row by row from the stern.
    const grounds: number[][] = [];
    const undersides: number[][] = [];
    for (let along = 0; along <= alongCount; along += 1) {
        const share = along / alongCount;
        const z = -length / 2 + share * length;
        const { half, top, bottom, corners } = sectionAt(share, halfBeam);
        const [turnX, turnY] = corners[1];
        const groundRow: number[] = [];
        const undersideRow: number[] = [];
        for (let across = -acrossCount; across <= acrossCount; across += 1) {
            const x = (half * across) / acrossCount;
            const out = Math.abs(x);
            //  Straight from the keel to the bilge and from the bilge to
            //  the gunwale, as the planks run.
            const height =
                out <= turnX
                    ? bottom + ((turnY - bottom) * out) / Math.max(turnX, 1e-6)
                    : turnY +
                      ((top - turnY) * (out - turnX)) /
                          Math.max(half - turnX, 1e-6);
            const [laidX, laidY] = lay([x, height, z]);
            groundRow.push(readGroundHeight(laidX, z));
            undersideRow.push(laidY);
        }
        grounds.push(groundRow);
        undersides.push(undersideRow);
    }
    let support = -Infinity;
    for (let along = 0; along < alongCount; along += 1)
        for (let across = 0; across < acrossCount * 2; across += 1) {
            const square = [
                [along, across],
                [along, across + 1],
                [along + 1, across],
                [along + 1, across + 1],
            ];
            const ground = Math.max(
                ...square.map(([row, column]) => grounds[row][column]),
            );
            const underside = Math.min(
                ...square.map(([row, column]) => undersides[row][column]),
            );
            support = Math.max(support, ground - underside);
        }
    return support;
}

/** What `measureHull` and `addHull` take: the hull's length and half
 *  beam, how a point over its keel is placed, and its proportions, a
 *  rowing boat's unless given. */
export interface HullOptions extends Pick<
    ReturnType<typeof measureBoat>,
    "length" | "halfBeam" | "place"
> {
    proportions?: HullProportions;
}

/** Each station's z and cross-section, stern to bow, and its corners as
 *  the list lays them: the same for the drawn hull and its collider. */
export function measureHull({
    length,
    halfBeam,
    place,
    proportions = boatProportions,
}: HullOptions) {
    const sections = proportions.stations.map(([share]) => ({
        z: -length / 2 + share * length,
        ...sectionAt(share, halfBeam, proportions),
    }));
    /** A corner over the keel, before the list. */
    const local = (index: number, which: number): Point => {
        const { corners, z } = sections[index];
        return [corners[which][0], corners[which][1], z];
    };
    const corner = (index: number, which: number) => place(local(index, which));
    return { sections, local, corner };
}

/** Where the plane `height` over the keel cuts `skin`'s triangles: the
 *  floor's outline as x and z, up its right side and back down its left. */
export function measureSection(
    skin: readonly (readonly [Point, Point, Point])[],
    height: number,
) {
    const cuts: [number, number][] = [];
    for (const triangle of skin)
        for (let index = 0; index < 3; index += 1) {
            const from = triangle[index];
            const to = triangle[(index + 1) % 3];
            if (from[1] < height === to[1] < height) continue;
            const t = (height - from[1]) / (to[1] - from[1]);
            const x = from[0] + (to[0] - from[0]) * t;
            const z = from[2] + (to[2] - from[2]) * t;
            //  A shared edge cuts the plane once for each triangle.
            if (
                !cuts.some(
                    ([cutX, cutZ]) =>
                        Math.abs(cutX - x) < 1e-6 && Math.abs(cutZ - z) < 1e-6,
                )
            )
                cuts.push([x, z]);
        }
    const right = cuts.filter(([x]) => x >= 0).sort((a, b) => a[1] - b[1]);
    const left = cuts.filter(([x]) => x < 0).sort((a, b) => b[1] - a[1]);
    return [...right, ...left];
}

/** A tube of `texture` from `from` to `to`, `sides` faces round. */
export const addRod = (
    builder: MeshBuilder,
    texture: PixelTexture,
    from: Point,
    to: Point,
    radius: number,
    sides = 4,
) =>
    builder.addRings(texture, {
        rings: [
            { center: from, radius },
            { center: to, radius },
        ],
        sides,
    });

/** What `addHull` takes: the hull's measures and proportions, and the
 *  paint on its planks. */
export interface AddHullOptions extends HullOptions {
    paint: BoatPaint;
    /** Metres of gunwale rail; a rowing boat's unless given. */
    rail?: number;
}

/** Lays a hull's planks into `builder`, outside and painted in, with a
 *  rail along each gunwale, the transom across the stern and the stem up
 *  the bow, as a rowing boat's or a ship's. Returns the outer skin's
 *  triangles over the keel, before the list, from which a floor or a
 *  deck is cut. */
export function addHull(
    builder: MeshBuilder,
    {
        length,
        halfBeam,
        place,
        proportions = boatProportions,
        paint,
        rail: railOverride,
    }: AddHullOptions,
) {
    const hull = hullTextures[paint];
    const { insideShade, stem } = boatProportions;
    const rail = railOverride ?? boatProportions.rail;
    const { sections, local, corner } = measureHull({
        length,
        halfBeam,
        place,
        proportions,
    });
    //  The outer skin's triangles over the keel, before the list: the
    //  inside reverses the same ones and the floor is cut from them, so
    //  neither shows through the outside.
    const skin: (readonly [Point, Point, Point])[] = [];
    const inside = [insideShade, insideShade, insideShade] as const;
    for (let index = 0; index + 1 < sections.length; index += 1) {
        const [near, far] = [sections[index].z, sections[index + 1].z];
        for (let which = 0; which < 4; which += 1) {
            const [a, b, c, d] = [
                local(index, which),
                local(index, which + 1),
                local(index + 1, which + 1),
                local(index + 1, which),
            ];
            skin.push([a, d, c], [a, c, b]);
            const [inner, outer] = [girths[which], girths[which + 1]];
            builder.addQuad(hull, {
                corners: [a, d, c, b].map(place) as [
                    Point,
                    Point,
                    Point,
                    Point,
                ],
                from: [near, inner],
                to: [far, outer],
            });
            //  Painted inside too, so the paint reads from above.
            builder.addTriangle(
                hull,
                [place(c), place(d), place(a)],
                [
                    [far, outer],
                    [far, inner],
                    [near, inner],
                ],
                inside,
            );
            builder.addTriangle(
                hull,
                [place(c), place(a), place(b)],
                [
                    [far, outer],
                    [near, inner],
                    [near, outer],
                ],
                inside,
            );
        }
        for (const side of [0, 4])
            addRod(
                builder,
                trimWood,
                corner(index, side),
                corner(index + 1, side),
                rail,
            );
    }
    //  The transom across the stern, outside and in.
    const stern = [0, 1, 2, 3, 4].map((which) => local(0, which));
    skin.push(
        [stern[0], stern[1], stern[3]],
        [stern[0], stern[3], stern[4]],
        [stern[1], stern[2], stern[3]],
    );
    const [gunLeft, turnLeft, keelPoint, turnRight, gunRight] =
        stern.map(place);
    const flat = (point: Point) => [point[0], point[1]] as const;
    builder.addQuad(hull, {
        corners: [gunLeft, turnLeft, turnRight, gunRight],
        from: [gunLeft[0], 0],
        to: [gunRight[0], gunLeft[1] - turnLeft[1]],
    });
    builder.addTriangle(
        hull,
        [turnLeft, keelPoint, turnRight],
        [flat(turnLeft), flat(keelPoint), flat(turnRight)],
    );
    builder.addQuad(hull, {
        corners: [gunRight, turnRight, turnLeft, gunLeft],
        from: [gunRight[0], 0],
        to: [gunLeft[0], gunLeft[1] - turnLeft[1]],
        shade: insideShade,
    });
    builder.addTriangle(
        hull,
        [turnRight, keelPoint, turnLeft],
        [flat(turnRight), flat(keelPoint), flat(turnLeft)],
        inside,
    );
    //  The stem up the bow, closing its point.
    const bow = sections[sections.length - 1];
    const stemZ = bow.z - stem;
    addRod(
        builder,
        trimWood,
        place([0, bow.bottom, stemZ]),
        place([0, bow.top + 0.06, stemZ]),
        0.04,
    );
    return skin;
}

/** The boat's faces by texture: its hull, rails, thwarts, oars, and its
 *  post and rope. */
export function shapeBoat(options: BoatShapeOptions) {
    const { fields } = options;
    const measured = measureBoat(options);
    const { length, halfBeam, keel, place, post, rope } = measured;
    const builder = createMeshBuilder({ ground: keel });
    const hull = hullTextures[fields.paint];
    const { thwarts } = boatProportions;
    const zAt = (share: number) => -length / 2 + share * length;
    const skin = addHull(builder, { ...measured, paint: fields.paint });
    //  The floorboards, level over the waterline: the outline where that
    //  height cuts the skin, laid as a fan from its middle.
    const outline = measureSection(skin, boatProportions.floor);
    const [middleX, middleZ] = outline
        .reduce(([x, z], [cutX, cutZ]) => [x + cutX, z + cutZ], [0, 0])
        .map((sum) => sum / outline.length);
    const at = ([x, z]: readonly [number, number]) =>
        place([x, boatProportions.floor, z]);
    for (let index = 0; index < outline.length; index += 1) {
        const from = outline[index];
        const to = outline[(index + 1) % outline.length];
        builder.addTriangle(
            planks,
            [at([middleX, middleZ]), at(to), at(from)],
            [
                [middleZ, middleX],
                [to[1], to[0]],
                [from[1], from[0]],
            ],
            [0.85, 0.85, 0.85],
        );
    }
    //  Thwarts across, a seat 0.16 m under the gunwale, each as wide as
    //  the hull is there.
    for (const share of thwarts) {
        const { half, top, corners } = sectionAt(share, halfBeam);
        const seat = top - 0.16;
        const across =
            half - (half - corners[1][0]) * (0.16 / (top - corners[1][1]));
        const z = zAt(share);
        builder.addBox(
            hull,
            [-across, seat - 0.045, z - 0.12],
            [across, seat, z + 0.12],
            [],
            place,
        );
    }
    //  Oars lying on the thwarts, their blades toward the stern.
    if (fields.oars) {
        const seat = sectionAt(thwarts[0], halfBeam).top - 0.16 + 0.03;
        const [from, to] = [-0.42 * length, 0.3 * length];
        for (const x of [-0.2, 0.2]) {
            addRod(
                builder,
                planks,
                place([x, seat, from + 0.5]),
                place([x, seat, to]),
                0.025,
            );
            builder.addBox(
                planks,
                [x - 0.07, seat - 0.012, from],
                [x + 0.07, seat + 0.012, from + 0.5],
                [],
                place,
            );
        }
    }
    //  The post on the ground under it, and a rope from the bow's top
    //  sagging to it, never under the water.
    if (post && rope) {
        const [x, foot, z] = post.foot;
        const { radius } = boatProportions.post;
        builder.setGround(foot);
        builder.addRings(trimWood, {
            rings: [
                { center: [x, foot, z], radius },
                { center: [x, post.top, z], radius: radius * 0.9 },
            ],
            sides: 6,
        });
        builder.addDisc(trimWood, {
            center: [x, post.top, z],
            normal: [0, 1, 0],
            radius: radius * 0.9,
            sides: 6,
            shade: 1.1,
        });
        const [start, middle, end] = rope;
        addRod(builder, canvas, start, middle, boatProportions.rope, 3);
        addRod(builder, canvas, middle, end, boatProportions.rope, 3);
    }
    return builder.build();
}

function BoatView({
    fields,
    readGroundHeight,
    findWaterHeight,
}: MapObjectViewProps<typeof boatFields>) {
    const parts = useMemo(
        () => shapeBoat({ fields, readGroundHeight, findWaterHeight }),
        //  New ground and water reads come with each change under it.
        [fields, readGroundHeight, findWaterHeight],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

export const boat = defineMapObject("boat", {
    category: "water",
    icon: { glyph: "◡", color: "#3f6489" },
    scales: false,
    help: "A rowing boat of painted planks, afloat on water or pulled up on dry ground, with oars in it and a mooring post if you give it one.",
    fields: boatFields,
    build: (options) => {
        const measured = measureBoat(options);
        const { length, halfBeam, keel, isAfloat, post, rope } = measured;
        const { depth, sheer } = boatProportions;
        //  The hull's own corners, so the collider narrows to the bow as
        //  the planks do, with the stem's top.
        const { sections, corner } = measureHull(measured);
        const points = sections.flatMap((_, index) =>
            [0, 1, 2, 3, 4].flatMap((which) => corner(index, which)),
        );
        const bow = sections[sections.length - 1];
        points.push(...measured.place([0, bow.top + 0.06, bow.z]));
        const collider: ColliderOptions[] = [{ shape: convexHull({ points }) }];
        const reach = halfBeam + 0.12;
        let [left, right, low, high, back, front] = [
            -reach,
            reach,
            keel - 0.05,
            keel + depth + sheer.bow + 0.12,
            -length / 2 - 0.08,
            length / 2 + 0.08,
        ];
        if (post) {
            const [x, foot, z] = post.foot;
            const { radius } = boatProportions.post;
            collider.push({
                shape: cylinder({
                    radius: radius + 0.03,
                    height: post.top - foot,
                }),
                offset: [x, (foot + post.top) / 2, z],
            });
            left = Math.min(left, x - radius - 0.05);
            right = Math.max(right, x + radius + 0.05);
            low = Math.min(low, foot - 0.05);
            high = Math.max(high, post.top + 0.05);
            back = Math.min(back, z - radius - 0.05);
            front = Math.max(front, z + radius + 0.05);
        }
        //  The rope rides over the water under its middle, wherever that
        //  stands.
        const thick = boatProportions.rope + 0.02;
        for (const [x, y, z] of rope ?? []) {
            left = Math.min(left, x - thick);
            right = Math.max(right, x + thick);
            low = Math.min(low, y - thick);
            high = Math.max(high, y + thick);
            back = Math.min(back, z - thick);
            front = Math.max(front, z + thick);
        }
        return {
            collider,
            bounds: {
                size: [right - left, high - low, front - back],
                offset: [
                    (left + right) / 2,
                    (low + high) / 2,
                    (back + front) / 2,
                ],
            },
            //  Afloat, nobody walks to it.
            ...(isAfloat && { approachPoint: null }),
        };
    },
    view: BoatView,
});
