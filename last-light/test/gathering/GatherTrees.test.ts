// @vitest-environment node
import { Color, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { oldGrowthWiden } from "../../src/forest/biome";
import { readSiteId } from "../../src/gathering/bands";
import {
    deepBlazeScale,
    placeGatherTree,
    sortGatherTrees,
    stumpEmbedding,
} from "../../src/gathering/GatherTrees";
import {
    PremiumTrunk,
    premiumTrunkColliders,
    readLivingKind,
    readStandModel,
} from "../../src/forest/standTrees";
import {
    readDeepTrunkRadius,
    type PlacedSite,
} from "../../src/gathering/forestSites";
import { NodeKind } from "../../src/gathering/resources";
import models from "../../src/models.json";

/** A marked tree's site at a map point, with its stand tree's draws. */
const markedSite = (
    x: number,
    z: number,
    tree: Extract<NonNullable<PlacedSite["tree"]>, { age: number }>,
) =>
    ({
        id: readSiteId(NodeKind.MarkedTree, x, z),
        kind: NodeKind.MarkedTree,
        x,
        z,
        y: 0,
        reach: 2,
        tree,
    }) satisfies PlacedSite;

const flat = () => 0;

describe("a marked tree", () => {
    it("stands a young tree as the dressing's valley spruce at its height", () => {
        //  Pick 0.3: the first valley spruce, at its middle width.
        const tree = placeGatherTree(
            markedSite(150, -150, { height: 18, age: 0.8, pick: 0.3 }),
            flat,
        );
        const width = 0.85 + 0.3 * ((0.3 * 53) % 1);
        const size = 18 / 24;
        //  Its kind, whole or as its band burnt it.
        expect(readLivingKind(tree!.model)).toBe("spruce-valley-a-v2");
        expect(tree?.placement.scale).toEqual([
            width * size,
            size,
            width * size,
        ]);
        expect(tree?.radius).toBeCloseTo(0.67 * width * size, 6);
    });

    it("stands an old tree as the dressing's widened old-growth spruce", () => {
        //  Pick 0.5: not lifted, the second old-growth kind, 23 m at scale 1,
        //  at the middle width.
        const tree = placeGatherTree(
            markedSite(150, -150, { height: 26, age: 1.5, pick: 0.5 }),
            flat,
        );
        const size = 26 / 23;
        const across = oldGrowthWiden * size;
        //  Its kind, whole or as its band burnt it.
        expect(readLivingKind(tree!.model)).toBe("spruce-old-b-v2");
        expect(tree?.placement.scale).toEqual([across, size, across]);
        expect(tree?.radius).toBeCloseTo(0.74 * across, 6);
    });

    it("stands a tall tree deep in the stand as the dressing's lifted crown", () => {
        //  Pick 0.2 draws the lifted crown's share, 150 m out of the cut.
        const tree = placeGatherTree(
            markedSite(150, -150, { height: 25, age: 1.5, pick: 0.2 }),
            flat,
        );
        const width = 0.85 + 0.3 * ((0.2 * 53) % 1);
        const size = 25 / models["spruce-old-d-v2"].capsule.height;
        //  Its kind, whole or as its band burnt it.
        expect(readLivingKind(tree!.model)).toBe("spruce-old-d-v2");
        expect(tree?.placement.scale).toEqual([
            width * size,
            size,
            width * size,
        ]);
        expect(tree?.radius).toBeCloseTo(0.84 * width * size, 6);
    });

    it("cuts its blaze on its trunk's collider, front and back", () => {
        //  Pick 0.3: the first valley spruce, as the first case stands it.
        const site = markedSite(150, -150, {
            height: 18,
            age: 0.8,
            pick: 0.3,
        });
        const tree = placeGatherTree({ ...site, y: 2 }, flat);
        const [across] = readStandModel({
            ...site.tree,
            x: 150,
            z: -150,
        }).scale;
        const { shape, offset } = models["spruce-valley-a-v2"].collider;
        const bark = shape.radius * across;
        //  The solid's axis: the manifest's offset scaled and turned with
        //  the copy, as three turns the copy's model.
        const axis = new Vector3(offset[0], 0, offset[2])
            .multiplyScalar(across)
            .applyAxisAngle(
                new Vector3(0, 1, 0),
                tree!.placement.yawRadians ?? 0,
            )
            .add(new Vector3(150, 0, -150));
        expect(tree?.blazes).toHaveLength(2);
        for (const blaze of tree!.blazes) {
            const [x, y, z] = blaze.position;
            const outX = x - axis.x;
            const outZ = z - axis.z;
            //  On the trunk's collider, the bark a ray met, at the cut's foot.
            expect(Math.hypot(outX, outZ)).toBeCloseTo(bark, 6);
            expect(y).toBeCloseTo(2 + 1.15, 6);
            //  Facing out of the trunk along the bark's normal.
            expect(blaze.yawRadians).toBeCloseTo(Math.atan2(outX, outZ), 6);
        }
        const [front, back] = tree!.blazes;
        expect(front.position[0] - axis.x).toBeCloseTo(
            -(back.position[0] - axis.x),
            6,
        );
    });

    it("stands no lifted crown within the spawn's frame", () => {
        //  The same draws 40 m from the spot: the old growth instead.
        const tree = placeGatherTree(
            markedSite(40, 0, { height: 25, age: 1.5, pick: 0.2 }),
            flat,
        );
        expect(readLivingKind(tree!.model)).toMatch(/^spruce-old-[abc]-v2$/);
    });
});

/** A Deep node's site at a map point. */
const deepSite = (kind: NodeKind, x: number, z: number): PlacedSite => ({
    id: readSiteId(kind, x, z),
    kind,
    x,
    z,
    y: 0,
    reach: 2,
});

const deepKinds = [NodeKind.Blackwood, NodeKind.Heartwood] as const;

describe("a Deep node", () => {
    it("stands as its kind's premium trunk, its trunk at the node's radius, with its node's entity carrying its solid", () => {
        for (const [kind, trunk] of [
            [NodeKind.Blackwood, PremiumTrunk.Blackwood],
            [NodeKind.Heartwood, PremiumTrunk.Heartwood],
        ] as const)
            for (let index = 0; index < 10; index++) {
                const site = deepSite(
                    kind,
                    30 + index * 7.3,
                    800 - index * 3.1,
                );
                const tree = placeGatherTree(site, flat)!;
                expect(tree.model, kind).toBe(trunk);
                const [across] = tree.placement.scale as number[];
                const bole = premiumTrunkColliders[trunk].shape.radius;
                expect(bole * across).toBeCloseTo(
                    readDeepTrunkRadius(kind)!,
                    6,
                );
                expect(tree.hasOwnSolid).toBe(false);
            }
    });

    it("stands Heartwood the wider of the two premium trunks", () => {
        const [black, heart] = deepKinds.map((kind) =>
            placeGatherTree(deepSite(kind, 40, 900), flat)!,
        );
        expect(heart.radius).toBeGreaterThan(black.radius);
    });

    it("draws a premium trunk in its own wood, with no burnt band's tint over it", () => {
        const trees = deepKinds.map((kind) =>
            placeGatherTree(deepSite(kind, 40, 900), flat)!,
        );
        const sorted = sortGatherTrees(trees, new Map());
        const copies = [...sorted.nodeSnags.values()].flat();
        expect(copies).toHaveLength(2);
        for (const copy of copies) expect(copy.tint).toBeUndefined();
    });

    it("cuts a larger, paler blaze on three sides of a blackwood and a heartwood, the heartwood's red heart showing in it", () => {
        const black = placeGatherTree(
            deepSite(NodeKind.Blackwood, 40, 800),
            flat,
        );
        const heart = placeGatherTree(
            deepSite(NodeKind.Heartwood, 40, 900),
            flat,
        );
        //  By colour, not by object: the cut a pale cream, every channel
        //  lifted past the model's own, red over green over blue; the heart
        //  a red, its red at least twice its green and its blue.
        const readTint = (blaze: { tint?: unknown }) =>
            blaze.tint instanceof Color ? blaze.tint : null;
        const isCut = (blaze: { tint?: unknown }) => {
            const tint = readTint(blaze);
            return (
                tint !== null &&
                tint.b > 1 &&
                tint.r >= tint.g &&
                tint.g >= tint.b
            );
        };
        const isHeart = (blaze: { tint?: unknown }) => {
            const tint = readTint(blaze);
            return (
                tint !== null &&
                tint.r < 1 &&
                tint.r > 2 * tint.g &&
                tint.r > 2 * tint.b
            );
        };
        //  Three pale cuts, a third of a turn apart, wider than the bowl's.
        expect(black?.blazes).toHaveLength(3);
        expect(black?.blazes.every(isCut)).toBe(true);
        expect(
            black?.blazes.every(({ scale }) => scale === deepBlazeScale),
        ).toBe(true);
        expect(deepBlazeScale).toBeGreaterThan(1.2);
        //  A heartwood's three cuts each show its red heart, a smaller
        //  copy just proud of the cut.
        expect(heart?.blazes.filter(isCut)).toHaveLength(3);
        expect(heart?.blazes.filter(isHeart)).toHaveLength(3);
        //  On the trunk's solid, the node's radius from its axis, at the
        //  cut's height on the trunk's model, as tall as its copy stands.
        const [, up] = heart!.placement.scale as number[];
        for (const blaze of heart!.blazes.filter(isCut)) {
            const [x, y, z] = blaze.position;
            expect(y).toBeCloseTo(1.15 * up, 6);
            expect(Math.hypot(x - 40, z - 900)).toBeCloseTo(
                readDeepTrunkRadius(NodeKind.Heartwood)!,
                1,
            );
        }
        for (const blaze of heart!.blazes.filter(isHeart))
            expect(
                Math.hypot(blaze.position[0] - 40, blaze.position[2] - 900),
            ).toBeGreaterThan(readDeepTrunkRadius(NodeKind.Heartwood)!);
    });

    it("places nothing for a node that is no tree", () => {
        expect(
            placeGatherTree(deepSite(NodeKind.OreOutcrop, 40, 800), flat),
        ).toBe(null);
    });
});

describe("the gathering's trees by state", () => {
    const marked = placeGatherTree(
        markedSite(150, -150, { height: 18, age: 0.8, pick: 0.3 }),
        flat,
    )!;
    const heart = placeGatherTree(deepSite(NodeKind.Heartwood, 40, 900), flat)!;
    const black = placeGatherTree(deepSite(NodeKind.Blackwood, 40, 700), flat)!;
    const count = (sets: Map<string, unknown[]>) =>
        [...sets.values()].reduce((sum, list) => sum + list.length, 0);

    it("draws whole trees in the batches, a Deep node's with no solid of its own", () => {
        const sorted = sortGatherTrees([marked, heart, black], new Map());
        expect(count(sorted.solid)).toBe(1);
        expect(count(sorted.nodeSnags)).toBe(2);
        expect(sorted.stumps).toEqual([]);
        //  The marked tree's two, the heartwood's six and the blackwood's three.
        expect(sorted.blazes).toHaveLength(11);
    });

    it("leaves a tree a home's land cleared no solid, no stump and no blaze, felled or whole", () => {
        for (const states of [
            new Map(),
            new Map([[marked.id, { entity: null, health: 0 }]]),
        ]) {
            const sorted = sortGatherTrees(
                [marked, heart],
                states,
                new Set([marked.id]),
            );
            expect(count(sorted.solid)).toBe(0);
            expect(count(sorted.struck)).toBe(0);
            expect(sorted.stumps).toEqual([]);
            //  The heartwood's six alone.
            expect(sorted.blazes).toHaveLength(6);
        }
    });

    it("leaves a felled Deep node a stump, read from the ledger where the page holds no entity, and no solid on the page", () => {
        const sorted = sortGatherTrees(
            [marked, heart, black],
            new Map([[heart.id, { entity: null, health: 0 }]]),
        );
        expect(count(sorted.solid)).toBe(1);
        expect(count(sorted.nodeSnags)).toBe(1);
        expect(count(sorted.struck)).toBe(0);
        expect(sorted.stumps).toHaveLength(1);
        expect(sorted.stumps[0].position).toEqual(heart.placement.position);
    });

    it("stands a felled tree's stump from the ground at its axis on a slope, sunk no more than its embedding, for both trunk widths and both slope directions", () => {
        for (const kind of [NodeKind.Blackwood, NodeKind.Heartwood])
            for (const fall of [-1, 1]) {
                //  A 1 in 2 slope, down toward +x or toward -x.
                const ground = (x: number) => 10 + (fall * x) / 2;
                const site = { ...deepSite(kind, 0, 0), y: ground(0) };
                const tree = placeGatherTree(site, (x) => ground(x))!;
                //  The snag sits on its seat, lower than its axis's ground.
                expect(tree.placement.position[1]).toBeLessThan(
                    ground(0) - 0.15,
                );
                const { stumps } = sortGatherTrees(
                    [tree],
                    new Map([[tree.id, { entity: null, health: 0 }]]),
                );
                expect(stumps[0].position[1]).toBeCloseTo(
                    ground(0) - stumpEmbedding,
                    6,
                );
            }
        //  On flat ground the stump stands where the tree stood.
        const flatTree = placeGatherTree(
            deepSite(NodeKind.Heartwood, 0, 0),
            flat,
        )!;
        const { stumps } = sortGatherTrees(
            [flatTree],
            new Map([[flatTree.id, { entity: null, health: 0 }]]),
        );
        expect(stumps[0].position[1]).toBeCloseTo(
            flatTree.placement.position[1],
            6,
        );
    });

    it("stands a struck Deep node's invisible solid nowhere, since its entity carries it", () => {
        const sorted = sortGatherTrees(
            [marked, heart],
            new Map([
                [marked.id, { entity: null, health: 6 }],
                [heart.id, { entity: null, health: 6 }],
            ]),
        );
        expect(count(sorted.struck)).toBe(1);
        expect(count(sorted.solid) + count(sorted.nodeSnags)).toBe(0);
    });
});

describe("the gathering's trees sorted again after one tree's change", () => {
    //  Marked trees of every height and age along one row, so they stand
    //  as several models, and two Deep nodes.
    const trees = [
        ...Array.from({ length: 48 }, (_, at) =>
            placeGatherTree(
                markedSite(100 + at * 7, -150, {
                    height: 8 + (at % 12) * 3,
                    age: ((at * 7) % 10) / 10,
                    pick: ((at * 13) % 17) / 17,
                }),
                flat,
            ),
        ),
        placeGatherTree(deepSite(NodeKind.Heartwood, 40, 900), flat),
        placeGatherTree(deepSite(NodeKind.Blackwood, 60, 900), flat),
    ].filter((tree) => tree !== null);
    const chopped = trees[5];
    const whole = sortGatherTrees(trees, new Map());
    type Sorted = ReturnType<typeof sortGatherTrees>;
    /** The solid batch's key that holds `tree`'s whole copy. */
    const keyOf = (tree: (typeof trees)[number]) =>
        [...whole.solid].find(([, list]) =>
            list.some(
                (copy) =>
                    copy.position[0] === tree.placement.position[0] &&
                    copy.position[2] === tree.placement.position[2],
            ),
        )?.[0];
    const struck = new Map([[chopped.id, { entity: null, health: 5 }]]);
    const felled = new Map([[chopped.id, { entity: null, health: 0 }]]);
    /** Expects every batch's list of `sorted` to be `was`'s own array, but
     *  the solid batch `solid` and the struck batch `struck`. */
    const expectKept = (
        sorted: Sorted,
        was: Sorted,
        { solid, struck: struckModel }: { solid?: string; struck?: string },
    ) => {
        for (const name of ["solid", "nodeSnags", "struck"] as const)
            for (const [batch, list] of sorted[name]) {
                if (name === "solid" && batch === solid) continue;
                if (name === "struck" && batch === struckModel) continue;
                expect(list, `${name} ${batch} kept`).toBe(
                    was[name].get(batch),
                );
            }
    };
    /** Every copy `sorted` lists. */
    const countCopies = (sorted: Sorted) =>
        [
            ...sorted.solid.values(),
            ...sorted.nodeSnags.values(),
            ...sorted.struck.values(),
            sorted.stumps,
            sorted.blazes,
        ].reduce((sum, list) => sum + list.length, 0);

    it("builds again only the struck tree's whole batch and its struck batch at a first stroke, and keeps every other list as it was", () => {
        const key = keyOf(chopped)!;
        const sorted = sortGatherTrees(trees, struck, undefined, whole);
        expectKept(sorted, whole, { solid: key, struck: chopped.model });
        expect(sorted.stumps).toBe(whole.stumps);
        expect(sorted.blazes).toBe(whole.blazes);
        //  The copies placed are the two lists built again, and no more.
        expect(sorted.placed).toBe(
            sorted.solid.get(key)!.length +
                sorted.struck.get(chopped.model)!.length,
        );
        expect(sorted).toEqual({
            ...sortGatherTrees(trees, struck),
            placed: sorted.placed,
        });
    });

    it("builds again only the struck batch, the stumps and the blazes at a fall, and keeps every whole batch as it was", () => {
        const before = sortGatherTrees(trees, struck, undefined, whole);
        const sorted = sortGatherTrees(trees, felled, undefined, before);
        expectKept(sorted, before, { struck: chopped.model });
        expect(sorted.stumps).toHaveLength(1);
        expect(sorted.blazes).toHaveLength(whole.blazes.length - 2);
        expect(sorted.placed).toBe(
            sorted.struck.get(chopped.model)!.length +
                sorted.stumps.length +
                sorted.blazes.length,
        );
        expect(sorted).toEqual({
            ...sortGatherTrees(trees, felled),
            placed: sorted.placed,
        });
    });

    it("builds nothing again for a hit that leaves the tree standing", () => {
        const before = sortGatherTrees(trees, struck, undefined, whole);
        const sorted = sortGatherTrees(
            trees,
            new Map([[chopped.id, { entity: null, health: 4 }]]),
            undefined,
            before,
        );
        for (const name of [
            "solid",
            "nodeSnags",
            "struck",
            "stumps",
            "blazes",
        ] as const)
            expect(sorted[name]).toBe(before[name]);
        expect(sorted.placed).toBe(0);
    });

    it("builds again only the batch of a whole tree a home's land clears", () => {
        const key = keyOf(chopped)!;
        const cleared = new Set([chopped.id]);
        const sorted = sortGatherTrees(trees, new Map(), cleared, whole);
        expectKept(sorted, whole, { solid: key });
        expect(sorted).toEqual({
            ...sortGatherTrees(trees, new Map(), cleared),
            placed: sorted.placed,
        });
    });

    it("sorts every tree again for another list of trees", () => {
        const fewer = trees.slice(1);
        const sorted = sortGatherTrees(fewer, new Map(), undefined, whole);
        expect(sorted).toEqual(sortGatherTrees(fewer, new Map()));
        expect(sorted.placed).toBe(countCopies(sorted));
        //  The tree the new list leaves out stands nowhere.
        const [x, , z] = trees[0].placement.position;
        expect(
            [...sorted.solid.values()]
                .flat()
                .some(
                    (copy) => copy.position[0] === x && copy.position[2] === z,
                ),
        ).toBe(false);
    });

    it("reads the change from the states as the last sort found them, though their records changed since", () => {
        const record = { entity: null, health: 5 };
        const before = sortGatherTrees(
            trees,
            new Map([[chopped.id, record]]),
            undefined,
            whole,
        );
        //  The same record, felled in place, in a new map.
        record.health = 0;
        const sorted = sortGatherTrees(
            trees,
            new Map([[chopped.id, record]]),
            undefined,
            before,
        );
        expect(sorted.stumps).toHaveLength(1);
        expect(sorted.struck.get(chopped.model)).toEqual([]);
        expect(sorted).toEqual({
            ...sortGatherTrees(trees, felled),
            placed: sorted.placed,
        });
    });
});

it("releases obsolete tree indexes even when their lists are still referenced", () => {
    const versions = Array.from({ length: 12 }, (_, version) =>
        Array.from({ length: 48 }, (_, index) =>
            placeGatherTree(
                markedSite(100 + index * 7, -150 - version, {
                    height: 18,
                    age: 0.8,
                    pick: 0.3,
                }),
                flat,
            ),
        ).filter((tree) => tree !== null),
    );
    expect(versions.map((trees) => trees.length)).toEqual(Array(12).fill(48));
    const obsolete = new Set<object>(versions.slice(0, -1));
    const caches = new Set<WeakMap<object, { byId: Map<string, unknown> }>>();
    const remember = WeakMap.prototype.set;
    // oxlint-disable-next-line eslint/no-extend-native -- Observe existing caches without retaining their keys in production. Restored below.
    WeakMap.prototype.set = function (key, value) {
        if (obsolete.has(key) && value?.byId instanceof Map) caches.add(this);
        return remember.call(this, key, value);
    };
    try {
        let before: ReturnType<typeof sortGatherTrees> | undefined;
        for (const trees of versions)
            before = sortGatherTrees(trees, new Map(), undefined, before);
        let retainedEntries = 0;
        for (const cache of caches)
            for (const trees of obsolete)
                retainedEntries += cache.get(trees)?.byId.size ?? 0;
        expect(retainedEntries).toBe(0);
    } finally {
        // oxlint-disable-next-line eslint/no-extend-native -- Restore the native method after the observation.
        WeakMap.prototype.set = remember;
    }
});
