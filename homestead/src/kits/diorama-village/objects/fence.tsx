import {
    box,
    defineMapObject,
    MapObjectPlacement,
    type ColliderOptions,
    type MapObjectBuildContext,
    type MapObjectViewProps,
    createSeededRandom,
} from "@spawnite/engine";
import { z } from "@spawnite/schema";
import { useMemo } from "react";
import { KitMesh } from "../kitMesh";
import { createMeshBuilder, type Point } from "../meshes";
import { planks } from "../painters/buildings";
import { trimWood } from "../painters/furniture";
import { drawBetween } from "../palette";

export const fenceFields = z.strictObject({
    height: z
        ._default(z.number().check(z.gte(0.6), z.lte(1.5)), 0.95)
        .check(z.describe("Metres from the ground to a post's square top.")),
    spacing: z
        ._default(z.number().check(z.gte(0.5), z.lte(2)), 1)
        .check(
            z.describe(
                "Metres between posts, rounded so the posts space evenly from end to end.",
            ),
        ),
    startPost: z
        ._default(z.boolean(), true)
        .check(
            z.describe(
                "A post at its start; leave it out where the run starts at another's end, so the corner stands one post.",
            ),
        ),
    railCount: z
        ._default(z.literal([1, 2]), 2)
        .check(z.describe("One rail between posts, or two.")),
});

//  The reference's fence: posts 0.15 m square every metre, each 0.05
//  lower to 0.04 higher than the fence and leaning ±0.04 radians, rooted
//  0.05 deep under a point 0.12 m high; two rails at 0.34 and 0.7 of a
//  0.95 m fence or one at 0.62, 0.1 high and 0.06 deep, 0.09 m in front
//  of the posts' middle. Its end posts stand upright at the fence's
//  height, so two runs that meet draw one post.
export const fenceProportions = {
    post: 0.15,
    root: 0.05,
    point: 0.12,
    rails: { 1: [0.62], 2: [0.34, 0.7] },
    railHeight: 0.1,
    railDepth: 0.06,
    railOffset: 0.09,
};

/** What the fence's build and view take. */
export type FenceShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Line, typeof fenceFields>,
    "fields" | "seed" | "placement" | "readGroundHeight"
>;

/** One post of a fence: where it stands along the run, its ground, its
 *  height over that ground and its lean across and along. */
export interface FencePost {
    x: number;
    base: number;
    height: number;
    leanRadians: [along: number, across: number];
    /** Drawn, unless it is a run's start the run leaves out. */
    isDrawn: boolean;
}

/** The fence's posts, the same from one seed in the build and the view:
 *  evenly spaced from end to end, each on the ground under it. */
export function measureFence({
    fields,
    seed,
    placement,
    readGroundHeight,
}: FenceShapeOptions) {
    const random = createSeededRandom(seed);
    const { length } = placement;
    const spans =
        length < 0.01 ? 0 : Math.max(1, Math.round(length / fields.spacing));
    const posts: FencePost[] = [];
    for (let index = 0; index <= spans; index += 1) {
        const x = spans === 0 ? 0 : (index / spans) * length;
        const isEnd = index === 0 || index === spans;
        posts.push({
            isDrawn: index > 0 || fields.startPost,
            x,
            base: readGroundHeight(x, 0),
            height: isEnd
                ? fields.height
                : fields.height + drawBetween(random, -0.05, 0.04),
            leanRadians: isEnd
                ? [0, 0]
                : [
                      drawBetween(random, -0.04, 0.04),
                      drawBetween(random, -0.04, 0.04),
                  ],
        });
    }
    return { posts };
}

/** The fence's faces by texture: its posts and their points, and its
 *  rails from post to post along the ground's slope. */
export function shapeFence(options: FenceShapeOptions) {
    const { posts } = measureFence(options);
    const { post, root, point, rails, railHeight, railDepth, railOffset } =
        fenceProportions;
    const builder = createMeshBuilder({
        ground: Math.min(...posts.map(({ base }) => base)),
    });
    const half = post / 2;
    for (const { x, base, height, leanRadians, isDrawn } of posts) {
        if (!isDrawn) continue;
        //  A lean tips the post's top along and across from its foot.
        const lean = ([px, py, pz]: Point): Point => [
            px + (py - base) * Math.tan(leanRadians[0]),
            py,
            pz + (py - base) * Math.tan(leanRadians[1]),
        ];
        const top = base + height;
        builder.addBox(
            trimWood,
            [x - half, base - root, -half],
            [x + half, top, half],
            ["top", "bottom"],
            lean,
        );
        const peak = lean([x, top + point, 0]);
        const corners = [
            lean([x - half, top, half]),
            lean([x + half, top, half]),
            lean([x + half, top, -half]),
            lean([x - half, top, -half]),
        ];
        for (let side = 0; side < 4; side += 1) {
            const a = corners[side];
            const b = corners[(side + 1) % 4];
            builder.addTriangle(
                trimWood,
                [a, b, peak],
                [
                    [0, 0],
                    [post, 0],
                    [half, point],
                ],
            );
        }
    }
    for (let index = 0; index + 1 < posts.length; index += 1) {
        const from = posts[index];
        const to = posts[index + 1];
        const slope = (to.base - from.base) / (to.x - from.x);
        for (const share of rails[options.fields.railCount]) {
            //  The rail's height scales with the posts it joins.
            const y = from.base + share * ((from.height + to.height) / 2);
            builder.addBox(
                planks,
                [from.x - 0.06, y - railHeight / 2, railOffset - railDepth / 2],
                [to.x + 0.06, y + railHeight / 2, railOffset + railDepth / 2],
                [],
                ([px, py, pz]) => [px, py + (px - from.x) * slope, pz],
            );
        }
    }
    return builder.build();
}

function FenceView(
    props: MapObjectViewProps<typeof fenceFields, MapObjectPlacement.Line>,
) {
    const { fields, seed, placement, readGroundHeight } = props;
    const parts = useMemo(
        () => shapeFence({ fields, seed, placement, readGroundHeight }),
        //  A new ground read comes with each change of the ground under it.
        [fields, seed, placement, readGroundHeight],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

/** One slab of a fence's collider: its size, its middle and its tilt
 *  along the run's slope. */
export interface FenceSlab {
    size: [length: number, height: number, depth: number];
    offset: [x: number, y: number, z: number];
    tiltRadians: number;
}

/** A slab along each span, turned to its slope, from the lower post's
 *  foot to the higher post's point. */
export function measureFenceSlabs(options: FenceShapeOptions): FenceSlab[] {
    const { posts } = measureFence(options);
    const slabs: FenceSlab[] = [];
    for (let index = 0; index + 1 < posts.length; index += 1) {
        const from = posts[index];
        const to = posts[index + 1];
        const run = to.x - from.x;
        const height =
            Math.max(from.height, to.height) + fenceProportions.point;
        slabs.push({
            size: [Math.hypot(run, to.base - from.base), height, 0.2],
            offset: [
                (from.x + to.x) / 2,
                (from.base + to.base) / 2 + height / 2,
                0,
            ],
            tiltRadians: Math.atan2(to.base - from.base, run),
        });
    }
    return slabs;
}

/** The fence's colliders and its bounds, as its build returns them. */
export function measureFenceBuild(options: FenceShapeOptions) {
    const { posts } = measureFence(options);
    const { point, root } = fenceProportions;
    const collider: ColliderOptions[] = measureFenceSlabs(options).map(
        ({ size, offset, tiltRadians }) => ({
            shape: box({ size }),
            offset,
            rotation: [0, 0, tiltRadians],
        }),
    );
    const bottom = Math.min(...posts.map(({ base }) => base)) - root;
    const top =
        Math.max(...posts.map(({ base, height }) => base + height)) +
        point +
        0.08;
    const length = options.placement.length;
    return {
        collider,
        bounds: {
            size: [length + 0.4, top - bottom, 0.4] as const,
            offset: [length / 2, (top + bottom) / 2, 0] as const,
        },
    };
}

export const fence = defineMapObject("fence", {
    category: "props",
    placement: MapObjectPlacement.Line,
    icon: { glyph: "‡", color: "#5b4230" },
    help: "Pointed wooden posts along a line, joined by one rail or two.",
    fields: fenceFields,
    build: measureFenceBuild,
    view: FenceView,
});
