// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MeshStandardMaterial, Texture } from "three";
import {
    isUnburntKind,
    nodeTrunkModels,
    PremiumTrunk,
    readBurntModel,
    readLivingKind,
    readNodeTrunk,
    readStandCollider,
    readStandFile,
    readStandModel,
    readStandPaint,
    readTreeBurn,
    standModels,
    TreeBurn,
} from "../../src/forest/standTrees";
import { readStandFileLook, readStandLook } from "../../src/forest/standLooks";
import { premiumTrunkMaterials } from "../../src/forest/premiumTrunkLooks";
import type { StandTree } from "../../src/forest/biome";
import { readDeepTrunkRadius } from "../../src/gathering/forestSites";
import { NodeKind } from "../../src/gathering/kinds";
import { Burn } from "../../src/deep/burn";
import { designValley, gameValley } from "../../src/lantern/valley";
import models from "../../src/models.json";

/** Stand trees `depth` design metres from the Pine, on the map the game
 *  plays, picks spread evenly over 0 to 1: the line at 600, bands 2, 3 and
 *  4 from 750, 900 and 1,050. */
const treesAt = (depth: number, count = 400): StandTree[] =>
    Array.from({ length: count }, (_, index) => ({
        x: gameValley.pine.x,
        z: gameValley.pine.z + depth * gameValley.scale,
        height: 20,
        age: 0.8,
        pick: (index + 0.5) / count,
    }));

/** The share of `trees` that stand as `burn` left them. */
const shareOf = (trees: StandTree[], burn: TreeBurn) =>
    trees.filter((tree) => readTreeBurn(tree) === burn).length / trees.length;

/** A baked cylinder collider's shape and offset. */
interface Cylinder {
    shape: { type: string; radius: number; height: number };
    offset: number[];
}
/** A stand model's baked collider. */
const readCylinder = (name: string) =>
    (models[name as keyof typeof models] as { collider?: unknown })
        .collider as Cylinder;

describe("the Deep's stand by band", () => {
    it("stands the woods whole", () => {
        expect(designValley.lineRadius).toBe(600);
        expect(shareOf(treesAt(300), TreeBurn.Living)).toBe(1);
    });

    it("scorches most of band 1's crowns, strongest nearest the Deep, with its first snags from 30 m past the line", () => {
        //  15 m past the line: a fifth thinned, about half scorched, no snag.
        const edge = treesAt(615);
        expect(shareOf(edge, TreeBurn.Snag)).toBe(0);
        expect(shareOf(edge, TreeBurn.Thin)).toBeCloseTo(0.2, 1);
        expect(shareOf(edge, TreeBurn.Scorch)).toBeCloseTo(0.45, 1);
        //  50 m past it: a fifth snags, a fifth thinned, the rest nearly
        //  all scorched.
        const belt = treesAt(650);
        expect(shareOf(belt, TreeBurn.Snag)).toBeCloseTo(0.2, 1);
        expect(shareOf(belt, TreeBurn.Scorch)).toBeGreaterThan(
            shareOf(edge, TreeBurn.Scorch),
        );
        expect(shareOf(belt, TreeBurn.Living)).toBeLessThan(0.1);
    });

    it("leaves band 2 half snags and half thinned crowns", () => {
        const band2 = treesAt(780);
        expect(shareOf(band2, TreeBurn.Snag)).toBeCloseTo(0.5, 1);
        expect(shareOf(band2, TreeBurn.Thin)).toBeCloseTo(0.5, 1);
    });

    it("stands bands 3 and 4 as snags, with a few thinned crowns", () => {
        for (const depth of [920, 1100]) {
            const deep = treesAt(depth);
            expect(shareOf(deep, TreeBurn.Snag)).toBeCloseTo(0.9, 1);
            expect(shareOf(deep, TreeBurn.Living)).toBe(0);
        }
    });

    it("keeps each burnt tree's trunk where its kind's stands: its turn, its scale, its foot and its collider", () => {
        const inside = gameValley.pine.z + 300 * gameValley.scale;
        for (const tree of treesAt(920, 60)) {
            const burnt = readStandModel(tree);
            //  The same tree inside the line stands as its living kind.
            const living = readStandModel({ ...tree, z: inside });
            expect(readLivingKind(burnt.name)).toBe(living.name);
            expect(burnt.yawRadians).toBe(living.yawRadians);
            expect(burnt.scale).toEqual(living.scale);
            expect(burnt.radius).toBe(living.radius);
            expect(burnt.collider).toEqual(living.collider);
        }
    });

    it("draws every thinned and snag model from its own files in its kind's paint", () => {
        const burnt = standModels.filter(
            (name) =>
                name !== readLivingKind(name) &&
                !name.endsWith(`-${TreeBurn.Scorch}`),
        );
        expect(burnt.length).toBeGreaterThan(0);
        for (const name of burnt) {
            for (const level of ["", "-far", "-impostor"])
                expect(models).toHaveProperty(`${name}${level}`);
            const look = readStandLook(name, false, Burn.Foot);
            expect(look.file).toBe(name);
            expect(look.levels.map(({ model }) => model)).toEqual([
                `assets/forest/${name}-far.glb`,
                `assets/forest/${name}-impostor.glb`,
            ]);
            expect(look.material).toBe(
                readStandLook(readLivingKind(name), false, Burn.Foot).material,
            );
        }
    });

    it("draws a scorched tree from its living kind's own files in a paint of its own", () => {
        const scorched = standModels.filter((name) =>
            name.endsWith(`-${TreeBurn.Scorch}`),
        );
        expect(scorched.length).toBeGreaterThan(0);
        for (const name of scorched) {
            const kind = readLivingKind(name);
            const look = readStandLook(name, false, Burn.Foot);
            const living = readStandLook(kind, false, Burn.Foot);
            //  No file of its own to fetch: the kind's file and levels.
            expect(look.file).toBe(kind);
            expect(look.levels.map(({ model }) => model)).toEqual(
                living.levels.map(({ model }) => model),
            );
            expect(look.collider).toEqual(living.collider);
            //  Its needles dead: a paint apart from the Deep's living one.
            expect(look.material).not.toBe(living.material);
        }
    });

    it("stands each burnt model's solid round its kind's trunk, up to its own drawn top", () => {
        //  A kind no fire reaches has no burnt model to stand.
        const kinds = new Set(
            standModels
                .map(readLivingKind)
                .filter((kind) => !isUnburntKind(kind)),
        );
        for (const kind of kinds)
            for (const burn of [TreeBurn.Thin, TreeBurn.Snag]) {
                const name = readBurntModel(kind, burn);
                const solid = readStandCollider(name) as Cylinder;
                const living = readCylinder(kind);
                //  Its kind's trunk: the same radius and axis across the
                //  ground, so it hides and stops what the kind's does.
                expect(solid.shape.radius).toBe(living.shape.radius);
                expect([solid.offset[0], solid.offset[2]]).toEqual([
                    living.offset[0],
                    living.offset[2],
                ]);
                //  Its own top: the solid reaches the drawn tree's top and
                //  no higher, so a broken snag stops nothing over its break.
                const top = solid.offset[1] + solid.shape.height / 2;
                const drawn = models[name as keyof typeof models].bounds.max[1];
                expect(top).toBeCloseTo(drawn, 1);
            }
    });

    it("names a burnt model by its kind and how it burned", () => {
        expect(readBurntModel("spruce-old-a-v2", TreeBurn.Living)).toBe(
            "spruce-old-a-v2",
        );
        expect(readBurntModel("spruce-old-a-v2", TreeBurn.Snag)).toBe(
            "spruce-old-a-v2-snag",
        );
    });
});

describe("a stand file's one set", () => {
    it.each([false, true])(
        "draws each model and burn of a file in its own paint at every level, Low %s",
        (low) => {
            for (const name of standModels)
                for (const burn of [Burn.None, Burn.Foot]) {
                    const look = readStandLook(name, low, burn);
                    const file = readStandFileLook(readStandFile(name), low);
                    const variant = readStandPaint(name, burn);

                    expect(file.variants[variant]).toBe(look.material);
                    expect(file.collider).toEqual(look.collider);
                    file.levels.forEach((level, index) => {
                        expect(level.model).toBe(look.levels[index].model);
                        //  A file of one paint at every burn draws
                        //  its level in that paint, with no variants.
                        expect(
                            level.variants?.[variant] ?? level.material,
                        ).toBe(look.levels[index].material);
                    });
                }
        },
    );

    it("gives the scorched paint to a living kind's file alone", () => {
        for (const name of standModels) {
            const file = readStandFile(name);
            const count = readStandFileLook(file, false).variants.length;
            expect(count).toBe(
                readLivingKind(file) === file && !isUnburntKind(file) ? 3 : 2,
            );
        }
    });
});

describe("the Deep's premium trunks", () => {
    it("stands every node kind with a Deep trunk radius as its kind's own trunk, its solid the node's radius", () => {
        const trunks: Partial<Record<NodeKind, PremiumTrunk>> = {
            [NodeKind.Blackwood]: PremiumTrunk.Blackwood,
            [NodeKind.Heartwood]: PremiumTrunk.Heartwood,
        };
        const withTrunks = Object.values(NodeKind).filter(
            (kind) => readDeepTrunkRadius(kind) !== null,
        );

        expect(withTrunks.sort()).toEqual(Object.keys(trunks).sort());
        for (const kind of withTrunks) {
            const trunk = trunks[kind];
            const radius = readDeepTrunkRadius(kind)!;
            const drawn = readNodeTrunk({ kind, x: 41.5, z: 812.3, radius });

            expect(drawn.name).toBe(trunk);
            expect(drawn.collider.radius).toBeCloseTo(radius, 6);
            expect(nodeTrunkModels).toContain(trunk);
        }
    });

    it("stands Heartwood the wider of the two, both on a giant's height", () => {
        const at = { x: 3, z: 900 };
        const [black, heart] = [NodeKind.Blackwood, NodeKind.Heartwood].map(
            (kind) =>
                readNodeTrunk({
                    kind,
                    ...at,
                    radius: readDeepTrunkRadius(kind)!,
                }),
        );
        const height = (trunk: typeof black) =>
            models[trunk.name as PremiumTrunk].bounds.max[1] * trunk.scale[1];

        expect(heart.radius).toBeGreaterThan(black.radius);
        for (const trunk of [black, heart])
            expect(height(trunk)).toBeGreaterThan(12);
    });

    it("stands each premium trunk on an upright cylinder round its bole, from its foot to its top", () => {
        for (const trunk of Object.values(PremiumTrunk)) {
            const solid = readStandCollider(trunk) as Cylinder;
            const height = models[trunk].bounds.max[1];
            expect(solid.shape.type).toBe("cylinder");
            expect(solid.shape.radius).toBeGreaterThan(0.85);
            expect(solid.shape.radius).toBeLessThan(1.15);
            expect(solid.shape.height).toBe(height);
            expect(solid.offset).toEqual([0, height / 2, 0]);
        }
    });

    it("refuses a node kind that stands no trunk", () => {
        expect(() =>
            readNodeTrunk({
                kind: NodeKind.OreOutcrop,
                x: 0,
                z: 0,
                radius: 0.5,
            }),
        ).toThrow(/no trunk/);
    });

    it.each([false, true])(
        "draws each trunk in its family's one material at its one level, in every paint, Low %s",
        (low) => {
            for (const trunk of Object.values(PremiumTrunk)) {
                const file = readStandFileLook(trunk, low);
                for (const burn of [Burn.None, Burn.Foot]) {
                    const look = readStandLook(trunk, low, burn);
                    expect(look.file).toBe(trunk);
                    expect(look.material).toBe(premiumTrunkMaterials[trunk]);
                    expect(look.levels).toEqual([]);
                    expect(file.variants[readStandPaint(trunk, burn)]).toBe(
                        look.material,
                    );
                }
                expect(file.levels).toEqual([]);
                expect(file.collider).toEqual(readStandCollider(trunk));
            }
        },
    );

    it("keeps each file's glow map lit and makes one material for the family", () => {
        for (const trunk of Object.values(PremiumTrunk)) {
            const emissiveMap = new Texture();
            const original = new MeshStandardMaterial({ emissiveMap });
            const worn = premiumTrunkMaterials[trunk](
                original,
            ) as MeshStandardMaterial;

            expect(worn).not.toBe(original);
            expect(worn.emissiveMap).toBe(emissiveMap);
            expect(worn.emissive.r).toBeGreaterThan(0);
            expect(premiumTrunkMaterials[trunk](original.clone())).toBe(worn);
        }
    });
});
