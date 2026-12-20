import { useMemo } from "react";
import {
    addRod,
    measureShip,
    sectionAt,
    shipFields,
    shipProportions,
} from "../kits/diorama-village";
import { KitMesh } from "../kits/diorama-village/kitMesh";
import {
    createMeshBuilder,
    type MeshBuilder,
    type Point,
} from "../kits/diorama-village/meshes";
import { planks } from "../kits/diorama-village/painters/buildings";
import { trimWood } from "../kits/diorama-village/painters/furniture";
import { canvas } from "../kits/diorama-village/painters/props";
import { harbourPlaces, harbourWaterOffset } from "../maps/harbourPlaces";

//  ponytail: the quay draws the ship's posts, ropes and gangplank, as the
//  kit's ship has no berth to moor to. A berth field on the kit's ship,
//  as its rowing boat's `post`, lifts it once a second scene moors one.

/** The lines' measures: the post's, as the kit's rowing boat's, the
 *  rope's, the ropes' sag, the shares of the ship's length the ropes and
 *  the plank leave its rail at, and the plank's. */
const lineProportions = {
    post: { radius: 0.1, over: 0.75 },
    rope: 0.022,
    sag: 0.14,
    shares: { bow: 0.86, stern: 0.12, plank: 0.48 },
    plank: { width: 0.55, thickness: 0.05 },
} as const;

/** A point on the ship's rail at `share` of its length from its stern,
 *  on the side facing the pier, where it lies moored: turned about, its
 *  bow points north and its own -x faces east. */
function readRail(length: number, share: number): Point {
    const { halfBeam, keel } = measureShip({
        fields: shipFields.parse({ length }),
        waterHeight: harbourWaterOffset,
    });
    const { half, top } = sectionAt(share, halfBeam, shipProportions);
    const [x, y, z] = harbourPlaces.mooring;
    return [x + half, y + keel + top, z + length / 2 - share * length];
}

/** The top of a mooring post, where a rope is made fast. */
const readPostTop = ([x, y, z]: readonly number[]): Point => [
    x,
    y + lineProportions.post.over - 0.12,
    z,
];

/** A rope from `from` to `to`, sagging at its middle. */
function addRope(builder: MeshBuilder, from: Point, to: Point) {
    const middle: Point = [
        (from[0] + to[0]) / 2,
        (from[1] + to[1]) / 2 - lineProportions.sag,
        (from[2] + to[2]) / 2,
    ];
    addRod(builder, canvas, from, middle, lineProportions.rope, 3);
    addRod(builder, canvas, middle, to, lineProportions.rope, 3);
}

/** A board from `from` to `to`, level across its width. */
function addPlank(builder: MeshBuilder, from: Point, to: Point) {
    const along = to.map((value, index) => value - from[index]);
    const run = Math.hypot(along[0], along[2]);
    const { width, thickness } = lineProportions.plank;
    //  Across the plank, level: the run turned a quarter about the up axis.
    const across = [-along[2] / run, 0, along[0] / run];
    const length = Math.hypot(...along);
    builder.addBox(
        planks,
        [0, -thickness, -width / 2],
        [length, 0, width / 2],
        [],
        ([u, v, w]) => [
            from[0] + (along[0] * u) / length + across[0] * w,
            from[1] + (along[1] * u) / length + v,
            from[2] + (along[2] * u) / length + across[2] * w,
        ],
    );
}

/** The pier's two mooring posts by the ship's berth. */
export function MooringPosts() {
    const parts = useMemo(() => {
        const posts = createMeshBuilder({ ground: harbourPlaces.berth[1] });
        const { radius, over } = lineProportions.post;
        for (const [x, y, z] of harbourPlaces.mooringPosts) {
            posts.addRings(trimWood, {
                rings: [
                    { center: [x, y, z], radius },
                    { center: [x, y + over, z], radius: radius * 0.9 },
                ],
                sides: 6,
            });
            posts.addDisc(trimWood, {
                center: [x, y + over, z],
                normal: [0, 1, 0],
                radius: radius * 0.9,
                sides: 6,
                shade: 1.1,
            });
        }
        return posts.build();
    }, []);
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

/** What `ShipLines` takes: the moored ship's length. */
interface ShipLinesProps {
    length: number;
}

/** The moored ship's bow and stern ropes to the pier's posts, and its
 *  gangplank from its rail amidships down to the pier's boards. */
export function ShipLines({ length }: ShipLinesProps) {
    const parts = useMemo(() => {
        const lines = createMeshBuilder({ ground: harbourPlaces.berth[1] });
        const { shares } = lineProportions;
        const [bowPost, sternPost] = harbourPlaces.mooringPosts;
        addRope(lines, readRail(length, shares.bow), readPostTop(bowPost));
        addRope(lines, readRail(length, shares.stern), readPostTop(sternPost));
        const [x, y] = readRail(length, shares.plank);
        const [footX, footY, footZ] = harbourPlaces.gangplankFoot;
        //  From over the rail, a hand inside it, down onto the boards.
        addPlank(
            lines,
            [x - 0.3, y + 0.08, footZ],
            [footX, footY + 0.05, footZ],
        );
        return lines.build();
    }, [length]);
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}
