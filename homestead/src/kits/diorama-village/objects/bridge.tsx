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
import { createMeshBuilder, type MeshBuilder, type Point } from "../meshes";
import { planks } from "../painters/buildings";
import { deck as deckTexture, trimWood } from "../painters/furniture";

export const bridgeFields = z.strictObject({
    width: z
        ._default(z.number().check(z.gte(1.2), z.lte(3.5)), 2)
        .check(z.describe("Metres across the deck.")),
    arch: z
        ._default(z.number().check(z.gte(0), z.lte(0.6)), 0.25)
        .check(z.describe("Metres the deck rises at its middle.")),
    deckHeight: z
        ._default(z.nullable(z.number().check(z.gte(-2), z.lte(10))), null)
        .check(
            z.describe(
                "Null: the deck runs from bank to bank, a tenth of a metre clear of any water under it. A number: the deck's height over the start's ground, its end that plus the line's rise.",
            ),
        ),
    rails: z
        ._default(z.boolean(), true)
        .check(
            z.describe(
                "Rails along both sides; without them the posts stand and the edges still hold a character on.",
            ),
        ),
});

//  The reference's bridge: planks every half metre, 0.11 m thick, laid
//  on two stringers 0.18 by 0.2 at 0.3 m in from the edges and 0.2 under
//  the deck; posts each side every 1.6 m, 0.2 square at the ends and 0.15
//  between, 1.15 and 1.02 m over the deck; rails at 0.5 and 0.95, 0.08
//  wide. It levels its deck at the higher bank; ours runs bank to bank,
//  so the lower approach has no step, and its posts reach the ground
//  under each rather than a fixed 1.4 m.
export const bridgeProportions = {
    plankPitch: 0.5,
    plankThickness: 0.11,
    clearance: 0.1,
    bankReach: 0.5,
    postSpacing: 1.6,
    endPost: { size: 0.2, over: 1.15 },
    post: { size: 0.15, over: 1.02 },
    rails: [0.5, 0.95],
    shortest: 0.5,
};

/** What the bridge's build and view take. */
export type BridgeShapeOptions = Pick<
    MapObjectBuildContext<MapObjectPlacement.Line, typeof bridgeFields>,
    "fields" | "placement" | "readGroundHeight" | "findWaterHeight"
>;

/** The deck's top along the bridge and where its posts stand: the same in
 *  the build and the view. */
export function measureBridge({
    fields,
    placement,
    readGroundHeight,
    findWaterHeight,
}: BridgeShapeOptions) {
    const { length, rise } = placement;
    //  A deck needs a plank's run either side of its crown; the refusal
    //  comes back named by its entry.
    if (length < bridgeProportions.shortest)
        throw new Error(
            `bridge: a line ${length.toFixed(2)} m long, under the ${bridgeProportions.shortest} m a deck needs: move its end further from its position`,
        );
    const { clearance, bankReach } = bridgeProportions;
    const across = [-fields.width / 2, 0, fields.width / 2];
    const highest = (read: (z: number) => number) =>
        Math.max(...across.map(read));
    let start: number;
    let end: number;
    if (fields.deckHeight === null) {
        //  Each bank half a metre past its end, its highest across the deck.
        start = highest((z) => readGroundHeight(-bankReach, z));
        end = highest((z) => readGroundHeight(length + bankReach, z));
        let lift = 0;
        for (let x = 0; x <= length; x += 0.25)
            for (const z of across) {
                const water = findWaterHeight(x, z);
                const baseline =
                    start + ((end - start) * x) / Math.max(length, 1e-6);
                if (water !== null)
                    lift = Math.max(lift, water + clearance - baseline);
            }
        start += lift;
        end += lift;
    } else {
        start = fields.deckHeight;
        end = fields.deckHeight + rise;
    }
    const deck = (x: number) =>
        start +
        ((end - start) * x) / Math.max(length, 1e-6) +
        fields.arch *
            Math.sin(
                (Math.PI * Math.min(Math.max(x, 0), length)) /
                    Math.max(length, 1e-6),
            );
    return { deck };
}

/** Each plank's middle along the run, from one end to the other. */
const listPlanks = (length: number) => {
    const count = Math.max(
        2,
        Math.round(length / bridgeProportions.plankPitch),
    );
    return Array.from({ length: count }, (_, index) => ({
        x: ((index + 0.5) * length) / count,
        pitch: length / count,
    }));
};

/** Each side's posts along the run, the ends first and last. */
const listPosts = (length: number) => {
    const count = Math.max(
        2,
        Math.round(length / bridgeProportions.postSpacing) + 1,
    );
    return Array.from({ length: count }, (_, index) => ({
        x: (index * length) / (count - 1),
        isEnd: index === 0 || index === count - 1,
    }));
};

/** A box from `fromX` to `toX` riding the deck's line: each corner lifted
 *  by the deck's height at its own x over the height at `at`. */
function addRiding(
    builder: MeshBuilder,
    texture: Parameters<MeshBuilder["addBox"]>[0],
    min: Point,
    max: Point,
    deck: (x: number) => number,
    at: number,
) {
    builder.addBox(texture, min, max, [], ([x, y, z]) => [
        x,
        y + deck(x) - deck(at),
        z,
    ]);
}

/** The bridge's faces by texture: its planks, stringers, posts and
 *  rails. */
export function shapeBridge(options: BridgeShapeOptions & { seed: number }) {
    const { fields, placement, readGroundHeight } = options;
    const { deck } = measureBridge(options);
    const builder = createMeshBuilder({
        ground: Math.min(deck(0), deck(placement.length)) - 2,
    });
    const random = createSeededRandom(options.seed);
    const { length } = placement;
    const half = fields.width / 2;
    const { plankThickness, endPost, post, rails } = bridgeProportions;
    for (const { x, pitch } of listPlanks(length)) {
        const width = half + (random() * 0.16 - 0.06) / 2;
        const top = deck(x);
        addRiding(
            builder,
            deckTexture,
            [x - pitch / 2 + 0.0175, top - plankThickness, -width],
            [x + pitch / 2 - 0.0175, top, width],
            deck,
            x,
        );
    }
    //  The stringers under the planks, a plank's run at a time, so they
    //  follow the arch.
    for (const side of [-1, 1]) {
        const z = side * (half - 0.3);
        for (const { x, pitch } of listPlanks(length))
            addRiding(
                builder,
                trimWood,
                [x - pitch / 2, deck(x) - plankThickness - 0.2, z - 0.09],
                [x + pitch / 2, deck(x) - plankThickness, z + 0.09],
                deck,
                x,
            );
    }
    const posts = listPosts(length);
    for (const side of [-1, 1]) {
        const z = side * (half + 0.02);
        for (const { x, isEnd } of posts) {
            const { size, over } = isEnd ? endPost : post;
            const top = deck(x) + over;
            //  Down to the ground under it, a stilt over a gully.
            const foot = Math.min(deck(x) - 0.35, readGroundHeight(x, z));
            builder.addBox(
                trimWood,
                [x - size / 2, foot, z - size / 2],
                [x + size / 2, top, z + size / 2],
            );
        }
        if (fields.rails)
            for (let index = 0; index + 1 < posts.length; index += 1) {
                const from = posts[index].x;
                const to = posts[index + 1].x;
                for (const [level, thick] of [
                    [rails[0], 0.09],
                    [rails[1], 0.12],
                ] as const) {
                    const y = deck(from) + level + (random() - 0.5) * 0.03;
                    const slope = (deck(to) - deck(from)) / (to - from);
                    builder.addBox(
                        planks,
                        [from, y - thick / 2, z - 0.04],
                        [to, y + thick / 2, z + 0.04],
                        [],
                        ([px, py, pz]) => [px, py + (px - from) * slope, pz],
                    );
                }
            }
    }
    return builder.build();
}

function BridgeView(
    props: MapObjectViewProps<typeof bridgeFields, MapObjectPlacement.Line>,
) {
    const { fields, seed, placement, readGroundHeight, findWaterHeight } =
        props;
    const parts = useMemo(
        () =>
            shapeBridge({
                fields,
                seed,
                placement,
                readGroundHeight,
                findWaterHeight,
            }),
        //  New ground reads come with each change of the ground under it.
        [fields, seed, placement, readGroundHeight, findWaterHeight],
    );
    return parts.map(({ texture, geometry }) => (
        <KitMesh key={texture.name} texture={texture} geometry={geometry} />
    ));
}

export const bridge = defineMapObject("bridge", {
    category: "props",
    placement: MapObjectPlacement.Line,
    icon: { glyph: "⌒", color: "#694829" },
    help: "An arched plank bridge between two banks, with posts and rails along both sides.",
    fields: bridgeFields,
    build: (options) => {
        const { deck } = measureBridge(options);
        const { length } = options.placement;
        const half = options.fields.width / 2;
        const { plankThickness, endPost } = bridgeProportions;
        //  A thin slab under each plank, turned to the deck's slope, so a
        //  character walks the arch and the space under the deck stays open.
        //  Each slab runs between its plank's own end heights, as the plank
        //  it holds up does.
        const collider: ColliderOptions[] = listPlanks(length).map(
            ({ x, pitch }) => {
                const [from, to] = [x - pitch / 2, x + pitch / 2];
                const rise = deck(to) - deck(from);
                const angle = Math.atan2(rise, pitch);
                return {
                    shape: box({
                        size: [
                            Math.hypot(pitch, rise) + 0.02,
                            0.15,
                            half * 2 - 0.2,
                        ],
                    }),
                    offset: [
                        x + 0.075 * Math.sin(angle),
                        (deck(from) + deck(to)) / 2 - 0.075 * Math.cos(angle),
                        0,
                    ],
                    rotation: [0, 0, angle],
                };
            },
        );
        //  An edge each side along every post's span, rails or none.
        const posts = listPosts(length);
        for (const side of [-1, 1])
            for (let index = 0; index + 1 < posts.length; index += 1) {
                const from = posts[index].x;
                const to = posts[index + 1].x;
                const angle = Math.atan2(deck(to) - deck(from), to - from);
                collider.push({
                    shape: box({
                        size: [
                            Math.hypot(to - from, deck(to) - deck(from)),
                            1,
                            0.24,
                        ],
                    }),
                    offset: [
                        (from + to) / 2,
                        (deck(from) + deck(to)) / 2 + 0.5,
                        side * (half + 0.02),
                    ],
                    rotation: [0, 0, angle],
                });
            }
        //  A post standing in water holds it, so the water draws its wake;
        //  over dry ground the space under the deck stays open.
        for (const side of [-1, 1])
            for (const { x, isEnd } of posts) {
                const z = side * (half + 0.02);
                if (options.findWaterHeight(x, z) === null) continue;
                const { size } = isEnd ? endPost : bridgeProportions.post;
                const foot = Math.min(
                    deck(x) - 0.35,
                    options.readGroundHeight(x, z),
                );
                const top = deck(x) - plankThickness;
                collider.push({
                    shape: box({ size: [size, top - foot, size] }),
                    offset: [x, (top + foot) / 2, z],
                });
            }
        let lowest = Infinity;
        let highest = -Infinity;
        for (const { x } of posts)
            for (const z of [-half - 0.02, half + 0.02]) {
                lowest = Math.min(
                    lowest,
                    options.readGroundHeight(x, z),
                    deck(x) - 0.35,
                );
                highest = Math.max(highest, deck(x) + endPost.over);
            }
        lowest = Math.min(lowest, deck(0) - plankThickness - 0.2);
        return {
            collider,
            bounds: {
                size: [length + 0.4, highest - lowest + 0.1, half * 2 + 0.4],
                offset: [length / 2, (highest + lowest) / 2, 0],
            },
        };
    },
    view: BridgeView,
});
