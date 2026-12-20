// @vitest-environment node
import { describe, expect, vi } from "vitest";
import {
    addOrSetTrait,
    createGroundSurface,
    destroy,
    InteractChoiceTrait,
    InteractTrait,
    maximumListLength,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    spawn,
    teleport,
} from "@spawnite/engine/core";
import { heightfieldMapSchema } from "@spawnite/schema";
import valleyMap from "../../src/maps/valley.json";
import {
    addPlayer,
    captureWorldForTest,
    it,
    type CreateTestWorld,
    restoreWorldForTest,
    setUnixSeconds,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { mineralRockRadius } from "../../src/content/mineral-rock";
import {
    lineRadius,
    mapHalfSize,
    pinePosition,
} from "../../src/lantern/claims";
import {
    Band,
    bandStarts,
    isFellableStandTree,
    listDeepSites,
    readBand,
    readSiteId,
} from "../../src/gathering/bands";
import {
    fellable,
    findNodeEntity,
    findStandingNode,
    GatherNodeTrait,
    GatheringDayTrait,
    FelledTreeLedgerTrait,
    felledTreePartitionSize,
    isListedFelledTree,
    nodeStateSave,
    readFelledTrees,
    settleNodeStates,
    indexNode,
    NodeStatesTrait,
    readNodeCollider,
    readNodeIndex,
    renewAtDawn,
    renewByClock,
    isWhole,
    readNodeState,
    writeNodeState,
} from "../../src/gathering/nodes";
import {
    listForestSites,
    placeSite,
    readBarkRadius,
    readDeepTrunkRadius,
    readNodeInteractRadius,
    readNodeReach,
    readStoneFaceRadius,
    readStoneSite,
    rockReachPast,
} from "../../src/gathering/forestSites";
import {
    isWithinPickReach,
    readMeanFaceRadius,
} from "../../src/gathering/stoneFace";
import {
    pickReachPastFace,
    swingReachPastBark,
} from "../../src/gathering/bite";
import { placeGatherTree } from "../../src/gathering/GatherTrees";
import {
    readNodeTrunk,
    readStandHeight,
    readStandModel,
} from "../../src/forest/standTrees";
import { forestEdge } from "../../src/maps/forestEdgeBiome";
import { isInLandmarkCut } from "../../src/landmarks/sites";
import { GatherSitesTrait } from "../../src/gathering/scatter";
import { smallTreeHeight } from "../../src/gathering/clearing";
import { spawnTestLantern } from "../group/fixtures";
import {
    isStruckWholeAtDawn,
    nodeHealth,
    NodeKind,
    nodeGathers,
} from "../../src/gathering/resources";

const { plugins } = game;

/** A point `past` metres past the line, east of the Pine. */
const pastLine = (past: number): [number, number] => [
    pinePosition.x + lineRadius + past,
    pinePosition.z,
];

describe("the bands", () => {
    it("reads the woods on the line and inside it, and each band from its start to the next", () => {
        expect(readBand(pinePosition.x, pinePosition.z)).toBe(Band.Woods);
        expect(readBand(...pastLine(0))).toBe(Band.Woods);
        expect(readBand(...pastLine(0.01))).toBe(Band.First);
        const edges = [
            [bandStarts[Band.Second], Band.First, Band.Second],
            [bandStarts[Band.Third], Band.Second, Band.Third],
            [bandStarts[Band.Fourth], Band.Third, Band.Fourth],
        ] as const;
        //  The design's 150, 300 and 450 m, scaled with the line.
        expect(lineRadius).toBe(240);
        expect(edges.map(([at]) => at)).toEqual([60, 120, 180]);
        for (const [at, before, after] of edges) {
            expect(readBand(...pastLine(at - 0.01))).toBe(before);
            expect(readBand(...pastLine(at))).toBe(after);
        }
        expect(readBand(...pastLine(5_000))).toBe(Band.Fourth);
    });

    it("places blackwood in band 2 and heartwood in band 3, and nothing in band 1 or inside the line", () => {
        //  The forest edge, 300 m from its middle to each side.
        const sites = listDeepSites(mapHalfSize);
        expect(sites.length).toBeGreaterThan(20);
        const kindsIn = (band: Band) =>
            new Set(
                sites
                    .filter(({ x, z }) => readBand(x, z) === band)
                    .map(({ kind }) => kind),
            );
        expect(kindsIn(Band.Woods)).toEqual(new Set());
        expect(kindsIn(Band.First)).toEqual(new Set());
        expect(kindsIn(Band.Second)).toEqual(new Set([NodeKind.Blackwood]));
        expect(kindsIn(Band.Third)).toEqual(new Set([NodeKind.Heartwood]));
        expect(kindsIn(Band.Fourth)).toEqual(new Set());
        //  The same rule gives the same list, and a key each.
        expect(listDeepSites(mapHalfSize)).toEqual(sites);
        expect(new Set(sites.map(({ id }) => id)).size).toBe(sites.length);
    });

    it("lays every band on the forest edge, and band 1 a short walk from the spawn", () => {
        const seen = new Set<Band>();
        for (let x = -mapHalfSize; x <= mapHalfSize; x += 10)
            for (let z = -mapHalfSize; z <= mapHalfSize; z += 10)
                seen.add(readBand(x, z));
        expect(seen).toEqual(
            new Set([
                Band.Woods,
                Band.First,
                Band.Second,
                Band.Third,
                Band.Fourth,
            ]),
        );
        //  The spawn, `spawnPosition` in `src/scenes/ForestEdge.tsx`, at
        //  the map's middle: the line is 132 m from it, about 35 s at the
        //  keeper's 3.75 m/s jog.
        const spawnToLine =
            lineRadius - Math.hypot(pinePosition.x, pinePosition.z);
        expect(spawnToLine).toBeGreaterThan(0);
        expect(spawnToLine).toBeLessThan(150);
    });
});

describe("a saved node across the rings' move", () => {
    it("drops at the next step a restored state of a Deep node whose cell the rings now give another kind, keeps the rest, and stands the cell's new node whole", ({
        createTestWorld,
    }) => {
        //  103 m past the forest edge's line: band 3 while band 3 started
        //  100 m past it, band 2 now it starts 120 m past it.
        const gone = "heartwood:545:-2534";
        expect(readBand(54.5, -253.4)).toBe(Band.Second);
        const deep = listDeepSites(mapHalfSize);
        expect(deep.map(({ id }) => id)).not.toContain(gone);
        const blackwood = deep.find(({ id }) => id === "blackwood:545:-2534");
        if (!blackwood) throw new Error("The cell stands no blackwood.");
        const tree = {
            id: readSiteId(NodeKind.MarkedTree, 3, 0),
            kind: NodeKind.MarkedTree,
            x: 3,
            z: 0,
        };
        const made = createTestWorld({ plugins });
        const writer = requireAuthority(made.world);
        addOrSetTrait(writer, made.world, GatherSitesTrait, {
            sites: [tree, blackwood],
        });
        //  As a record kept on the old rings left them: a spent heartwood
        //  on the cell, and a felled tree, checked on another scatter.
        const felled = { kind: NodeKind.MarkedTree, health: 0, dawnsLeft: 2 };
        setTrait(writer, made.world, NodeStatesTrait, {
            checkedKey: "0badc0de",
            nodes: new Map([
                [
                    gone,
                    {
                        kind: NodeKind.Heartwood,
                        health: 0,
                        dawnsLeft:
                            nodeGathers[NodeKind.Heartwood].renewDawns ?? 0,
                    },
                ],
                [tree.id, felled],
            ]),
        });
        //  Restored into its own world, as a room's restart restores its
        //  checkpoint, before any step settles it.
        const checkpoint = captureWorldForTest(made.world);
        expect(restoreWorldForTest(made.world, checkpoint).problems).toEqual(
            [],
        );
        //  A player beside the cell, so the step stands its node.
        const character = spawnBareCharacter(made.world, {
            position: { x: blackwood.x, y: 0, z: blackwood.z },
            facing: 0,
            health: { current: 100, maximum: 100 },
        });
        addPlayer(made.world, {
            name: "Keeper",
            account: "keeper",
            controlled: character,
        });
        made.step();
        expect([...(made.world.get(NodeStatesTrait)?.nodes ?? [])]).toEqual([
            [tree.id, felled],
        ]);
        expect(
            isWhole(readNodeState(made.world, blackwood.id, blackwood.kind)),
        ).toBe(true);
        const node = findStandingNode(made.world, blackwood.id)?.get(
            GatherNodeTrait,
        );
        expect(node?.kind).toBe(NodeKind.Blackwood);
        expect(node?.health).toBe(nodeHealth);
    });
});

describe("the woods' nodes", () => {
    //  The forest edge's stand on level ground, which places a tree on
    //  every cell its rules keep.
    const ground = {
        readHeight: () => 10,
        readSlope: () => 0,
        half: mapHalfSize,
    };
    const sites = listForestSites(ground, 0);
    const half = mapHalfSize;
    const stand = forestEdge
        .listStand(
            ground,
            half * Math.SQRT2,
            (x, z) => Math.abs(x) < half - 1 && Math.abs(z) < half - 1,
        )
        .filter(
            (tree) =>
                Math.abs(tree.x) < half - 1 && Math.abs(tree.z) < half - 1,
        );

    it("grows no blackwood or heartwood inside the line, where the wood is", () => {
        const deep = sites.filter(
            ({ kind }) =>
                kind === NodeKind.Blackwood || kind === NodeKind.Heartwood,
        );
        expect(deep.length).toBeGreaterThan(20);
        expect(
            deep.filter(({ x, z }) => readBand(x, z) === Band.Woods),
        ).toEqual([]);
        const inside = (kind: NodeKind) =>
            sites.filter(
                (site) =>
                    site.kind === kind &&
                    readBand(site.x, site.z) === Band.Woods,
            ).length;
        expect(inside(NodeKind.MarkedTree)).toBeGreaterThan(50);
    });

    it("leaves no stand tree unfellable inside the line, and places no node on one left unmarked past it, in any band", () => {
        const unmarked = new Set(
            stand
                .filter((tree) => !isFellableStandTree(tree))
                .map(({ x, z }) => `${x},${z}`),
        );
        //  Every tree of the woods inside the line fells.
        expect(
            stand.filter(
                (tree) =>
                    readBand(tree.x, tree.z) === Band.Woods &&
                    !isFellableStandTree(tree),
            ),
        ).toEqual([]);
        for (const band of [Band.First, Band.Second, Band.Third, Band.Fourth]) {
            const trees = stand.filter(
                (tree) =>
                    readBand(tree.x, tree.z) === band &&
                    !isFellableStandTree(tree),
            );
            expect(trees.length).toBeGreaterThan(30);
            const onTrees = sites.filter(
                (site) =>
                    readBand(site.x, site.z) === band &&
                    unmarked.has(`${site.x},${site.z}`),
            );
            expect(onTrees.map(({ kind, id }) => `${kind} ${id}`)).toEqual([]);
        }
    });

    it("marks the stand's trees the dressing leaves to the gathering, and places the Deep's nodes on the bands past the line", () => {
        const marked = sites.filter(({ kind }) => kind === NodeKind.MarkedTree);
        //  The stand the dressing draws, out of the landmarks' cuts and
        //  the Pine's clearing.
        expect(marked.length).toBe(
            stand.filter(
                (tree) =>
                    isFellableStandTree(tree) &&
                    !isInLandmarkCut(tree.x, tree.z),
            ).length,
        );
        //  Each carries its tree, which the gathering draws as the stand
        //  would.
        expect(marked.every(({ tree }) => tree !== undefined)).toBe(true);
        const deep = new Set([NodeKind.Blackwood, NodeKind.Heartwood]);
        const deepSites = sites.filter(({ kind }) => deep.has(kind));
        expect(deepSites.length).toBeGreaterThan(20);
        expect(
            deepSites.every(({ x, z }) => readBand(x, z) !== Band.Woods),
        ).toBe(true);
        //  The same as the bands' rule lays them, by `lineRadius` and the
        //  bands of `src/lantern/valley.ts`.
        expect(deepSites.map(({ id }) => id).sort()).toEqual(
            listDeepSites(mapHalfSize)
                .filter(
                    ({ x, z }) =>
                        Math.abs(x) < half - 1 && Math.abs(z) < half - 1,
                )
                .map(({ id }) => id)
                .sort(),
        );
    });
});

describe("the daily renewal", () => {
    it("renews a felled tree at the second dawn, and keeps a tree struck short of felling as it was", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins });
        const authority = requireAuthority(world);
        //  Every node not whole, as the world's states hold it: none of
        //  them stands as an entity.
        const spent = (kind: NodeKind) => ({
            kind,
            health: 0,
            dawnsLeft: nodeGathers[kind].renewDawns,
        });
        setTrait(authority, world, NodeStatesTrait, {
            nodes: new Map([
                ["tree", spent(NodeKind.MarkedTree)],
                [
                    "struck",
                    { kind: NodeKind.MarkedTree, health: 3, dawnsLeft: 0 },
                ],
            ]),
        });
        const read = (site: string) =>
            world.get(NodeStatesTrait)?.nodes.get(site);
        const passDawn = () => {
            renewAtDawn(authority, world, false);
            renewAtDawn(authority, world, true);
            //  The dawn's every step counts it once.
            renewAtDawn(authority, world, true);
            renewAtDawn(authority, world, false);
        };
        passDawn();
        //  A tree's hits stay until it is felled.
        expect(isStruckWholeAtDawn).toBe(false);
        expect(read("struck")).toMatchObject({ health: 3, dawnsLeft: 0 });
        expect(read("tree")).toMatchObject({ health: 0, dawnsLeft: 1 });
        passDawn();
        expect(read("tree")).toBeUndefined();
        expect(read("struck")).toMatchObject({ health: 3 });
    });
});

describe("a planted claim", () => {
    it("keeps a large tree felled on a claim spent at every dawn, and renews it at the next dawn once the claim is gone", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins });
        const authority = requireAuthority(world);
        const lantern = spawnTestLantern(world, { position: [150, 0, 150] });
        const spent = {
            kind: NodeKind.MarkedTree,
            health: 0,
            dawnsLeft: nodeGathers[NodeKind.MarkedTree].renewDawns ?? 0,
        };
        //  One felled 6 m from the lantern, on its land, and one well off it.
        const onClaim = readSiteId(NodeKind.MarkedTree, 156, 150);
        const offClaim = readSiteId(NodeKind.MarkedTree, 250, 150);
        setTrait(authority, world, NodeStatesTrait, {
            nodes: new Map([
                [onClaim, spent],
                [offClaim, spent],
            ]),
        });
        const read = (site: string) =>
            world.get(NodeStatesTrait)?.nodes.get(site);
        const passDawn = () => {
            renewAtDawn(authority, world, false);
            renewAtDawn(authority, world, true);
            renewAtDawn(authority, world, false);
        };
        passDawn();
        passDawn();
        passDawn();
        expect(read(offClaim)).toBeUndefined();
        //  Held one dawn short of whole while the claim stands.
        expect(read(onClaim)).toMatchObject({ health: 0, dawnsLeft: 1 });
        destroy(authority, lantern);
        passDawn();
        expect(read(onClaim)).toBeUndefined();
    });

    it("holds every node a packed home's land cleared, whole, worked or spent, until the first dawn after it packs", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins });
        const authority = requireAuthority(world);
        const site = (x: number) => ({
            id: readSiteId(NodeKind.OreOutcrop, 150 + x, 150),
            kind: NodeKind.OreOutcrop,
            x: 150 + x,
            z: 150,
        });
        const [whole, worked, spent] = [site(4), site(6), site(8)];
        addOrSetTrait(authority, world, GatherSitesTrait, {
            sites: [whole, worked, spent],
        });
        const lantern = spawnTestLantern(world, { position: [150, 0, 150] });
        setTrait(authority, world, NodeStatesTrait, {
            nodes: new Map([
                [
                    worked.id,
                    { kind: NodeKind.OreOutcrop, health: 6, dawnsLeft: 0 },
                ],
                [
                    //  Mined just before the pack, its two dawns still ahead.
                    spent.id,
                    { kind: NodeKind.OreOutcrop, health: 0, dawnsLeft: 2 },
                ],
            ]),
        });
        const read = (id: string) => world.get(NodeStatesTrait)?.nodes.get(id);
        renewAtDawn(authority, world, false);
        destroy(authority, lantern);
        renewAtDawn(authority, world, false);
        for (const each of [whole, worked, spent])
            expect(read(each.id), each.id).toMatchObject({
                health: 0,
                dawnsLeft: 1,
            });
        renewAtDawn(authority, world, true);
        renewAtDawn(authority, world, false);
        for (const each of [whole, worked, spent])
            expect(read(each.id), each.id).toBeUndefined();
    });

    /** A dry claim at (150, 150) holding a large tree felled just before
     *  the pack, its two dawns still ahead, and a vein spent three days
     *  ago and held since by the claim, and a vein struck short of spent;
     *  the lantern, and a read of each site's state. */
    function feltAndSpent(createTestWorld: CreateTestWorld) {
        const { world } = createTestWorld({ plugins });
        const authority = requireAuthority(world);
        const tree = {
            id: readSiteId(NodeKind.MarkedTree, 155, 150),
            kind: NodeKind.MarkedTree,
            x: 155,
            z: 150,
            tree: { height: smallTreeHeight + 6, age: 1, pick: 0.4 },
        };
        const vein = {
            id: readSiteId(NodeKind.SulfurVein, 157, 150),
            kind: NodeKind.SulfurVein,
            x: 157,
            z: 150,
        };
        const worked = {
            id: readSiteId(NodeKind.SulfurVein, 159, 150),
            kind: NodeKind.SulfurVein,
            x: 159,
            z: 150,
        };
        addOrSetTrait(authority, world, GatherSitesTrait, {
            sites: [tree, vein, worked],
        });
        const lantern = spawnTestLantern(world, { position: [150, 0, 150] });
        const now = readUnixSeconds(world);
        setTrait(authority, world, NodeStatesTrait, {
            nodes: new Map([
                [
                    tree.id,
                    { kind: NodeKind.MarkedTree, health: 0, dawnsLeft: 2 },
                ],
                [
                    vein.id,
                    {
                        kind: NodeKind.SulfurVein,
                        health: 0,
                        dawnsLeft: 1,
                        spentAtSeconds: now - 3 * 24 * 3600,
                    },
                ],
                //  Struck twice, short of spent.
                [
                    worked.id,
                    { kind: NodeKind.SulfurVein, health: 6, dawnsLeft: 0 },
                ],
            ]),
        });
        const read = (id: string) => world.get(NodeStatesTrait)?.nodes.get(id);
        //  The room's step sees the land before the pack.
        renewAtDawn(authority, world, false);
        return { world, authority, lantern, now, tree, vein, worked, read };
    }

    it("frees a large tree felled on a packed claim and a vein spent on it at the first dawn after the pack, across a restart before it", ({
        createTestWorld,
    }) => {
        const { world, authority, lantern, now, tree, vein, read } =
            feltAndSpent(createTestWorld);
        destroy(authority, lantern);
        renewAtDawn(authority, world, false);
        expect(read(tree.id)).toEqual({
            kind: NodeKind.MarkedTree,
            health: 0,
            dawnsLeft: 1,
        });
        expect(read(vein.id)).toEqual({
            kind: NodeKind.SulfurVein,
            health: 0,
            dawnsLeft: 1,
            spentAtSeconds: now,
        });
        //  A restart, and its renewal by the clock, before the dawn.
        restoreWorldForTest(world, captureWorldForTest(world));
        renewByClock(authority, world, false);
        for (const each of [tree, vein])
            expect(read(each.id), each.id).toMatchObject({ health: 0 });
        setUnixSeconds(world, now + 60);
        renewAtDawn(authority, world, true);
        renewAtDawn(authority, world, false);
        for (const each of [tree, vein])
            expect(read(each.id), each.id).toBeUndefined();
    });

    it("frees a large tree felled on a packed claim and a vein spent on it at the dawn whose tick the home packs on, and a worked vein whole", ({
        createTestWorld,
    }) => {
        const { world, authority, lantern, tree, vein, worked, read } =
            feltAndSpent(createTestWorld);
        destroy(authority, lantern);
        renewAtDawn(authority, world, true);
        for (const each of [tree, vein, worked])
            expect(read(each.id), each.id).toBeUndefined();
    });

    it("reads a site at the land's rim by its own place, not the place its id rounds to", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins });
        const authority = requireAuthority(world);
        //  On a 20 m land at (150, 150): one 19.99 m off whose id rounds
        //  to 20.02 m, and one 20.04 m off whose id rounds to 20.0 m.
        const tree = (x: number, z: number) => ({
            id: readSiteId(NodeKind.MarkedTree, 150 + x, 150 + z),
            kind: NodeKind.MarkedTree,
            x: 150 + x,
            z: 150 + z,
        });
        const inside = tree(16.06, 11.91);
        const outside = tree(20.04, 0);
        addOrSetTrait(authority, world, GatherSitesTrait, {
            sites: [inside, outside],
        });
        spawnTestLantern(world, { position: [150, 0, 150] });
        const felled = { kind: NodeKind.MarkedTree, health: 0, dawnsLeft: 1 };
        setTrait(authority, world, NodeStatesTrait, {
            nodes: new Map([
                [inside.id, felled],
                [outside.id, felled],
            ]),
        });
        renewAtDawn(authority, world, false);
        renewAtDawn(authority, world, true);
        const read = (id: string) => world.get(NodeStatesTrait)?.nodes.get(id);
        expect(read(inside.id)).toMatchObject({ health: 0, dawnsLeft: 1 });
        expect(read(outside.id)).toBeUndefined();
    });
});

describe("a record made while trees carried a resin sheen", () => {
    it("settles a checkpoint that holds a sheen, as a restart or a replay's rerun restores one: the sheen's state and node go, the rest stay", ({
        createTestWorld,
    }) => {
        const made = createTestWorld({ plugins });
        const writer = requireAuthority(made.world);
        const tree = {
            id: readSiteId(NodeKind.MarkedTree, 3, 0),
            kind: NodeKind.MarkedTree,
            x: 3,
            z: 0,
        };
        addOrSetTrait(writer, made.world, GatherSitesTrait, { sites: [tree] });
        //  As an older build kept it: a plucked sheen standing as a node,
        //  its state on a scatter keyed with the sheen's site in it.
        const sheenId = "resin-sheen:1:0";
        const sheen = {
            kind: "resin-sheen" as NodeKind,
            health: 0,
            dawnsLeft: 1,
        };
        const felled = { kind: NodeKind.MarkedTree, health: 0, dawnsLeft: 2 };
        setTrait(writer, made.world, NodeStatesTrait, {
            checkedKey: "0badc0de",
            nodes: new Map([
                [sheenId, sheen],
                [tree.id, felled],
            ]),
        });
        spawn(writer, {
            position: [1, 0, 0],
            traits: [GatherNodeTrait({ siteId: sheenId, ...sheen, reach: 2 })],
        });
        //  Restored into its own world, as a room's restart or a replay's
        //  rerun restores its checkpoint, before any step settles it.
        const checkpoint = captureWorldForTest(made.world);
        const restored = made;
        expect(
            restoreWorldForTest(restored.world, checkpoint).problems,
        ).toEqual([]);
        restored.step();
        const authority = requireAuthority(restored.world);
        renewAtDawn(authority, restored.world, false);
        renewAtDawn(authority, restored.world, true);
        restored.step();
        expect([...(restored.world.get(NodeStatesTrait)?.nodes ?? [])]).toEqual(
            [[tree.id, { ...felled, dawnsLeft: 1 }]],
        );
        expect(
            restored.world
                .query(GatherNodeTrait)
                .map((node) => node.get(GatherNodeTrait)?.siteId),
        ).not.toContain(sheenId);
    });
});

describe("a chopped trunk's reach", () => {
    it("reaches from its own bark as far as the blade, and gives its bark back", () => {
        const young = { height: 14, age: 0.6, pick: 0.52 };
        const old = { height: 26, age: 1.3, pick: 0.78 };
        const reaches = [young, old].map((tree) => {
            const site = { kind: NodeKind.MarkedTree, x: 3, z: 4, tree };
            const reach = readNodeReach(site);
            //  The bark at the chop's height is 0.6 of the drawn foot.
            const bark = readBarkRadius({ kind: NodeKind.MarkedTree, reach });
            expect(bark).toBeCloseTo(
                readStandModel({ ...tree, x: 3, z: 4 }).radius * 0.6,
            );
            return { reach, bark };
        });
        //  A wider trunk reaches further, by its bark alone.
        expect(reaches[1].reach - reaches[0].reach).toBeCloseTo(
            reaches[1].bark - reaches[0].bark,
        );
        expect(
            readBarkRadius({
                kind: NodeKind.Heartwood,
                reach: readNodeReach({ kind: NodeKind.Heartwood, x: 0, z: 0 }),
            }),
        ).toBeCloseTo(0.9);
        expect(swingReachPastBark).toBeGreaterThan(1);
    });

    it("keeps a stone's mean face for a hit effect with no exact contact", () => {
        //  The body's allowance, 0.38 m past the Interact radius, where the
        //  prompt first shows (`promptBodyAllowance`).
        expect(rockReachPast + 0.38).toBeCloseTo(pickReachPastFace);
        const outcrops = listForestSites(
            { readHeight: () => 10, readSlope: () => 0, half: mapHalfSize },
            0,
        ).filter(({ kind }) => kind === NodeKind.OreOutcrop);
        expect(outcrops.length).toBeGreaterThan(10);
        //  Each outcrop holds its rock's poses, and the fallback is the
        //  whole rock's mean face at the point's height, inside its seat's
        //  radius on the ground.
        for (const outcrop of outcrops) {
            expect(outcrop.rock).toBeDefined();
            const face = readStoneFaceRadius(outcrop);
            expect(face).toBeCloseTo(
                readMeanFaceRadius(readStoneSite(outcrop, nodeHealth)),
                5,
            );
            expect(face).toBeGreaterThan(0.3 * mineralRockRadius);
            expect(face).toBeLessThan(1.2 * mineralRockRadius);
        }
        expect(
            readStoneFaceRadius({
                kind: NodeKind.SulfurVein,
                reach: 0.7 + rockReachPast,
            }),
        ).toBeCloseTo(0.7);
        expect(
            readStoneFaceRadius({ kind: NodeKind.MarkedTree, reach: 2 }),
        ).toBe(0);
    });

    it.each([0, 0.2])(
        "covers the stances its pick accepts in every stage on ground with slope %s",
        (slope) => {
            const readHeight = (x: number) => 10 + x * slope;
            const outcrops = listForestSites(
                { readHeight, readSlope: () => slope, half: mapHalfSize },
                0,
            ).filter(({ kind }) => kind === NodeKind.OreOutcrop);
            const missed: string[] = [];
            let stoodWithinReach = 0;
            for (const outcrop of outcrops)
                for (const health of [nodeHealth, 6, 3]) {
                    const stone = readStoneSite(outcrop, health);
                    const radius = readNodeInteractRadius(outcrop);
                    for (let bearing = 0; bearing < 360; bearing += 15) {
                        const angle = (bearing * Math.PI) / 180;
                        for (let away = 1; away <= 7; away += 0.25) {
                            const x = outcrop.x + away * Math.sin(angle);
                            const z = outcrop.z + away * Math.cos(angle);
                            const feet = { x, y: readHeight(x), z };
                            if (!isWithinPickReach(feet, stone)) continue;
                            stoodWithinReach++;
                            // The sphere contains the feet even before the engine
                            // accounts for the body.
                            if (Math.hypot(away, feet.y - outcrop.y) > radius)
                                missed.push(
                                    `${outcrop.id} at ${bearing}°, ${away} m`,
                                );
                        }
                    }
                }
            expect(stoodWithinReach).toBeGreaterThan(100);
            expect(missed.slice(0, 5)).toEqual([]);
        },
    );

    it("chooses a reachable prompt when a nearer outcrop is out of pick reach", ({
        createTestWorld,
    }) => {
        const { world, step } = createTestWorld({ plugins });
        const authority = requireAuthority(world);
        const site = {
            id: "outcrop",
            kind: NodeKind.OreOutcrop,
            x: 0,
            z: 0,
        };
        const stone = readStoneSite(
            placeSite(site, () => 0),
            nodeHealth,
        );
        world.add(GatherSitesTrait({ sites: [site] }));
        //  Off the rock's thin side, inside its Interact's sphere and past
        //  the pick's reach of its face.
        const feet = { x: 0, y: 0, z: 2.1 };
        const character = spawnBareCharacter(world, {
            position: feet,
            facing: 0,
            health: { current: 100, maximum: 100 },
        });
        const player = addPlayer(world, { name: "Ada", controlled: character });
        const other = spawn(authority, {
            position: [0, 0, 6],
            traits: [InteractTrait({ prompt: "Open", radius: 5 })],
        });
        step(2);

        const rock = findStandingNode(world, site.id);
        expect(rock?.get(InteractTrait)?.radius).toBeGreaterThan(
            Math.hypot(feet.x, feet.z),
        );
        expect(isWithinPickReach(feet, stone)).toBe(false);
        expect(player.get(InteractChoiceTrait)?.interactable).toBe(other);

        const longSide = { x: 1.6, y: 0, z: 0 };
        expect(isWithinPickReach(longSide, stone)).toBe(true);
        teleport(requireAuthority(world), character, { position: longSide });
        step(2);
        expect(player.get(InteractChoiceTrait)?.interactable).toBe(rock);
    });
});

/** The one collider `declared` stands, or a throw. */
function requireOne(declared: ReturnType<typeof readNodeCollider>) {
    if (!declared || !("shape" in declared))
        throw new Error("The node declared no single collider.");
    return declared;
}

describe("a Deep node's solid", () => {
    it("stands where its trunk is drawn: the node's radius round the trunk's axis, up to the trunk's top", () => {
        for (const kind of [NodeKind.Blackwood, NodeKind.Heartwood]) {
            const site = { kind, x: 41.5, z: 812.3, y: 3, seat: 3 };
            const snag = readNodeTrunk({
                kind,
                x: site.x,
                z: site.z,
                radius: readDeepTrunkRadius(kind)!,
            });
            const collider = requireOne(readNodeCollider(site, false));
            const drawn = readStandHeight(snag.name);
            const [, up] = snag.scale;
            expect(collider.shape, kind).toEqual({
                type: "cylinder",
                radius: readDeepTrunkRadius(kind),
                height: drawn * up,
            });
            expect(collider.offset).toEqual([
                snag.collider.x,
                (drawn * up) / 2,
                snag.collider.z,
            ]);
            expect(requireOne(readNodeCollider(site, true)).trigger).toBe(true);
        }
    });

    it("stands from the trunk's seat on a slope, where the page draws its foot", () => {
        //  A 1 in 2 slope down toward +x, and a heartwood's wide flare.
        const slope = (x: number) => 10 - x / 2;
        const site = placeSite(
            { id: "slope-heart", kind: NodeKind.Heartwood, x: 0, z: 0 },
            (x) => slope(x),
        );
        const drawn = placeGatherTree(site, (x) => slope(x));
        expect(site.seat).toBeLessThan(site.y - 0.3);
        expect(site.seat).toBeCloseTo(drawn!.placement.position[1], 6);
        const collider = requireOne(readNodeCollider(site, false));
        const height = (collider.shape as { height: number }).height;
        expect(collider.offset?.[1]).toBeCloseTo(
            site.seat! - site.y + height / 2,
            6,
        );
    });

    it("refuses a Deep trunk placed with no seat, rather than guess its foot", () => {
        expect(() =>
            readNodeCollider(
                { kind: NodeKind.Heartwood, x: 0, z: 0, y: 10 },
                false,
            ),
        ).toThrow(/no seat/);
    });

    it("stands none for a node with no body of its own", () => {
        expect(
            readNodeCollider(
                { kind: NodeKind.MarkedTree, x: 0, z: 0, y: 0 },
                false,
            ),
        ).toBeUndefined();
        expect(
            readNodeCollider(
                { kind: NodeKind.SulfurVein, x: 0, z: 0, y: 0 },
                false,
            ),
        ).toBeUndefined();
    });
});

describe("the trees the gathering fells", () => {
    it("publishes every restored Valley stump and removes the ledgers at ordinary dawns", async ({
        createTestWorld,
    }) => {
        //  The config pins the forest edge; the ledger's bound is the
        //  valley's, the map players play, read afresh on its own bands.
        vi.stubEnv("SCENE_GAME_MAP", "valley");
        vi.resetModules();
        const { listForestSites: listValleyForestSites } =
            await import("../../src/gathering/forestSites");
        const valley = createGroundSurface(
            heightfieldMapSchema.parse(valleyMap),
        );
        const sites = listValleyForestSites(
            {
                readHeight: (x, z) => valley.readHeightAt({ x, z }),
                readSlope: (x, z) => valley.readSlopeAt({ x, z }),
                half: valley.size / 2,
            },
            valley.sea,
        );
        const fellableSites = sites.filter(({ kind }) => fellable.has(kind));
        expect(fellableSites.length).toBeGreaterThan(maximumListLength);
        const home = createTestWorld();
        const writer = requireAuthority(home.world);
        addOrSetTrait(writer, home.world, GatheringDayTrait, {
            wasDawn: false,
            dawnEndsAtSeconds: 0,
        });
        // This is the same saved node record the old single-ledger version wrote.
        const saved = {
            nodes: fellableSites.map(({ id: siteId, kind }) => ({
                siteId,
                kind,
                health: 0,
                dawnsLeft: 2,
            })),
        };
        nodeStateSave.restore({ world: home.world, writer }, saved);
        const bySite = new Map(fellableSites.map(({ id, kind }) => [id, kind]));
        settleNodeStates(writer, home.world, "filled-valley", (siteId) =>
            bySite.get(siteId),
        );
        expect(felledTreePartitionSize).toBeLessThan(maximumListLength);
        const partitions = home.world
            .query(FelledTreeLedgerTrait)
            .map((entity) => entity.get(FelledTreeLedgerTrait)?.sites.length);
        expect(partitions).toHaveLength(
            Math.ceil(fellableSites.length / felledTreePartitionSize),
        );
        expect(
            partitions.every((size) => size !== undefined && size <= 8_000),
        ).toBe(true);
        const restored = readFelledTrees(home.world);
        expect(restored.length).toBe(fellableSites.length);
        const visible = new Set(restored);
        expect(visible.size).toBe(fellableSites.length);
        expect(fellableSites.every(({ id }) => visible.has(id))).toBe(true);
        expect(
            isListedFelledTree(
                home.world,
                fellableSites[fellableSites.length - 1].id,
            ),
        ).toBe(true);
        renewAtDawn(writer, home.world, true);
        expect(readFelledTrees(home.world).length).toBe(fellableSites.length);
        renewAtDawn(writer, home.world, false);
        renewAtDawn(writer, home.world, true);
        expect(readFelledTrees(home.world)).toEqual([]);
        expect(home.world.query(FelledTreeLedgerTrait)).toHaveLength(0);
        expect(isListedFelledTree(home.world, fellableSites[0].id)).toBe(false);
        //  Every outcrop fits the mined ledger when all are mined at once.
        expect(
            sites.filter(({ kind }) => kind === NodeKind.OreOutcrop).length,
        ).toBeLessThanOrEqual(maximumListLength);
        vi.unstubAllEnvs();
    });

    it("names the blackwood and the heartwood fellable beside the marked tree, and never a glowing run", () => {
        expect([...fellable].sort()).toEqual(
            [
                NodeKind.MarkedTree,
                NodeKind.Blackwood,
                NodeKind.Heartwood,
            ].sort(),
        );
    });
});

describe("the node index", () => {
    it("finds a node a restore into the same world brought back, which the index missed", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins });
        const authority = requireAuthority(world);
        readNodeIndex(world);
        const siteId = "marked-tree:70:80";
        const node = spawn(authority, {
            position: [70, 0.5, 80],
            traits: [
                GatherNodeTrait({
                    siteId,
                    kind: NodeKind.MarkedTree,
                    health: 3,
                    reach: 2,
                }),
            ],
        });
        expect(findNodeEntity(world, siteId)).toBe(node);
        const capture = captureWorldForTest(world);
        destroy(authority, node);
        restoreWorldForTest(world, capture);
        //  The restore adds its nodes with no listener.
        const restored = findStandingNode(world, siteId);
        expect(restored?.get(GatherNodeTrait)?.siteId).toBe(siteId);
        expect(findNodeEntity(world, siteId)).toBe(restored);
    });

    it("renews at dawn a felled node a restore brought back, which the index missed", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins });
        const authority = requireAuthority(world);
        readNodeIndex(world);
        const siteId = "marked-tree:70:80";
        const node = spawn(authority, {
            position: [70, 0.5, 80],
            traits: [
                GatherNodeTrait({
                    siteId,
                    kind: NodeKind.MarkedTree,
                    health: nodeHealth,
                    reach: 2,
                }),
            ],
        });
        writeNodeState(authority, world, node, { health: 0, dawnsLeft: 1 });
        const capture = captureWorldForTest(world);
        destroy(authority, node);
        restoreWorldForTest(world, capture);
        renewAtDawn(authority, world, false);
        renewAtDawn(authority, world, true);
        expect(world.get(NodeStatesTrait)?.nodes.get(siteId)).toBeUndefined();
        //  The restore adds its nodes with no listener, and the dawn still
        //  stands the felled tree up.
        expect(
            findStandingNode(world, siteId)?.get(GatherNodeTrait)?.health,
        ).toBe(nodeHealth);
    });

    it("takes in a node as it arrives and lets it go as it leaves, keeping the node that replaced it at its site", ({
        createTestWorld,
    }) => {
        const { world } = createTestWorld({ plugins });
        const authority = requireAuthority(world);
        const index = readNodeIndex(world);
        const spawnAt = (siteId: string) =>
            spawn(authority, {
                position: [10, 0.5, 20],
                traits: [
                    GatherNodeTrait({
                        siteId,
                        kind: NodeKind.MarkedTree,
                        health: 3,
                        reach: 2,
                    }),
                ],
            });
        const left = spawnAt("marked-tree:10:20");
        expect(findNodeEntity(world, "marked-tree:10:20")).toBe(left);
        destroy(authority, left);
        expect(index.has("marked-tree:10:20")).toBe(false);
        //  An entity that left after another took its site leaves the
        //  newer one in place.
        const old = spawnAt("marked-tree:30:40");
        const replacing = spawnAt("marked-tree:30:40");
        destroy(authority, old);
        expect(index.get("marked-tree:30:40")).toBe(replacing);
        //  An entity that comes to stand for another site, indexed again
        //  there, leaves its old one.
        const record = replacing.get(GatherNodeTrait);
        if (!record) throw new Error("The node lost its record.");
        setTrait(authority, replacing, GatherNodeTrait, {
            ...record,
            siteId: "marked-tree:50:60",
        });
        indexNode(world, "marked-tree:50:60", replacing);
        expect(index.has("marked-tree:30:40")).toBe(false);
        expect(findNodeEntity(world, "marked-tree:30:40")).toBeUndefined();
        expect(findNodeEntity(world, "marked-tree:50:60")).toBe(replacing);
        destroy(authority, replacing);
        expect(index.has("marked-tree:50:60")).toBe(false);
    });
});
