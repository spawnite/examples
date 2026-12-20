// @vitest-environment node
import { createHash } from "node:crypto";
import {
    createGroundSurface,
    GroundTrait,
    readTrait,
    requireHeightfieldSurface,
    teleport,
    TransformTrait,
} from "@spawnite/engine/core";
import {
    runAuthoritativeSystemForTest,
    setUnixSeconds,
    test,
} from "@spawnite/engine/testing";
import { heightfieldMapSchema } from "@spawnite/schema";
import { Vector3 } from "three";
import { expect, vi } from "vitest";
import { readLogSpan } from "../../src/forest/fallenLog";
import { graniteRadii } from "../../src/forest/granite";
import { plantForest } from "../../src/forest/forestPlanting";
import { isWithinSwingReach } from "../../src/gathering/bite";
import { placeGatherTree } from "../../src/gathering/GatherTrees";
import { findOrSpawnNode } from "../../src/gathering/nodeEntities";
import { readHarvest } from "../../src/gathering/chunks";
import {
    isRichSite,
    readRichDraw,
    richYieldTimes,
} from "../../src/gathering/rich";
import { cycleSeconds } from "../../src/night/clock";
import {
    GatheringDayTrait,
    nodeStateSave,
    readNodeState,
    readSiteYield,
    renewAtDawn,
} from "../../src/gathering/nodes";
import {
    Band,
    isInWedge,
    readBand,
    readSiteId,
    readSitePlace,
} from "../../src/gathering/bands";
import {
    deepPlainWoodYield,
    Material,
    materialUnits,
    NodeKind,
    nodeGathers,
    nodeHealth,
    readBandYield,
    readStrokePay,
    toolTiers,
} from "../../src/gathering/kinds";
import {
    isInLandmarkCut,
    landmarkSites,
    placeInYard,
} from "../../src/landmarks/sites";
import {
    listForestSites,
    listForestSitesForWork,
    listForestSitesOn,
    readBarkRadius,
    type PlacedSite,
} from "../../src/gathering/forestSites";
import {
    GatherSitesTrait,
    readWorldScatter,
} from "../../src/gathering/scatter";
import valleyMap from "../../src/maps/valley.json";
import { mineralRockRadius } from "../../src/content/ore-rock";
import { readStrokeRoll } from "../../src/gathering/yieldDraws";
import { readTreeTotal } from "./treePays";

vi.hoisted(() => {
    vi.stubEnv("SCENE_GAME_MAP", "valley");
});

test("lists the room's ordered valley sites across the worker message boundary", ({
    world,
}) => {
    const map = heightfieldMapSchema.parse(valleyMap);
    const base = createGroundSurface(map);
    const terrain = {
        ...base.terrain,
        size: map.size,
        cell: map.cell,
        height: Array.from({ length: map.size / map.cell + 1 }, () =>
            Array.from({ length: map.size / map.cell + 1 }, () => "2").join(
                " ",
            ),
        ),
    };
    const surface = createGroundSurface(map, terrain);
    world.spawn(GroundTrait({ surface }));
    world.add(GatherSitesTrait);
    const expected = readWorldScatter(world)?.sites;
    expect(expected?.length).toBeGreaterThan(4_000);

    const work = { map: surface.map, terrain: surface.terrain };
    const listed = listForestSitesForWork(structuredClone(work));
    expect(structuredClone(listed)).toEqual(expected);
    expect(
        listForestSitesForWork({ ...work, terrain: base.terrain }),
    ).not.toEqual(expected);
});

const flatValley = () =>
    listForestSites({ half: 1200, readHeight: () => 2, readSlope: () => 0 }, 0);

test("lists the Valley's standing Deep spruce as first-strike Wood sites", () => {
    const trees = flatValley().filter(
        (site) =>
            site.kind === NodeKind.MarkedTree &&
            readBand(site.x, site.z) === Band.Fourth,
    );
    expect(trees.length).toBeGreaterThan(0);
    expect(
        trees.every((site) => site.struckFirst?.yield === deepPlainWoodYield),
    ).toBe(true);
});

test("places Heartwood at Depth 4 outside the landmark cuts", () => {
    const trunks = flatValley().filter(
        (site) =>
            site.kind === NodeKind.Heartwood &&
            readBand(site.x, site.z) === Band.Fourth,
    );
    expect(trunks.length).toBeGreaterThan(0);
    expect(trunks.some(({ x, z }) => isInLandmarkCut(x, z))).toBe(false);
});

const stockSulfur = landmarkSites.flatMap((landmark) =>
    "nodes" in landmark
        ? landmark.nodes.flatMap((node) => {
              if (node.kind !== NodeKind.SulfurVein) return [];
              const at = placeInYard(landmark, node.at);
              const yieldCount =
                  "yield" in node
                      ? node.yield
                      : (readBandYield(node.kind, readBand(at.x, at.z)) ??
                        nodeGathers[node.kind].yield);
              return [
                  { id: readSiteId(node.kind, at.x, at.z), ...at, yieldCount },
              ];
          })
        : [],
);
const stockSulfurIds = new Set(stockSulfur.map(({ id }) => id));
const isTrialSulfur = ({ kind, id }: Pick<PlacedSite, "kind" | "id">) =>
    kind === NodeKind.SulfurVein && !stockSulfurIds.has(id);

test("keeps all authored sulfur veins and their yields alongside the trial", () => {
    const sites = flatValley();
    const stock = sites.filter(({ id }) => stockSulfurIds.has(id));
    expect(
        stock.map((site) => ({
            id: site.id,
            x: site.x,
            z: site.z,
            yieldCount: readSiteYield(site),
        })),
    ).toEqual(stockSulfur);
    const trial = sites.filter(isTrialSulfur);
    const depths = new Set(trial.map(({ x, z }) => readBand(x, z)));
    expect([...depths].sort((a, b) => a - b)).toEqual([
        Band.First,
        Band.Second,
        Band.Third,
        Band.Fourth,
    ]);
    for (const site of trial) {
        expect(isInLandmarkCut(site.x, site.z)).toBe(false);
        expect(readSiteYield(site)).toBe(
            (readBand(site.x, site.z) + 1) * materialUnits[Material.Sulfur],
        );
    }
    //  The trial's own sites, which its supply was measured on: the rocks
    //  that replaced its crystals take none away.
    const trialIds = trial.map(({ id }) => id).sort();
    expect({
        count: trialIds.length,
        digest: createHash("sha256")
            .update(trialIds.join(","))
            .digest("hex")
            .slice(0, 16),
    }).toEqual({ count: 170, digest: "da9abc4bd959af6a" });
});

test("keeps new Heartwood and trial sulfur clear of the boulders and logs the Valley draws", ({
    world,
}) => {
    const surface = createGroundSurface(heightfieldMapSchema.parse(valleyMap));
    const ground = world.spawn(GroundTrait({ surface }));
    const { lists } = plantForest(
        requireHeightfieldSurface(readTrait(ground, GroundTrait)!.surface),
    );
    const boulders = lists.granitePlacements.flatMap((copies, kind) =>
        copies.map(({ position: [x, , z], scale = 1 }) => ({
            x,
            z,
            radius:
                graniteRadii[kind] *
                (typeof scale === "number"
                    ? scale
                    : Math.max(scale[0], scale[2])),
        })),
    );
    const logs = lists.logs.map(
        ({ position: [x, , z], scale = 1, yawRadians = 0 }) =>
            readLogSpan(
                { x, z, yaw: (-yawRadians * 180) / Math.PI },
                typeof scale === "number" ? scale : scale[0],
            ),
    );
    const overlaps = [];
    for (const site of listForestSitesOn(surface)) {
        const { kind, x, z, id } = site;
        if (
            !isTrialSulfur(site) &&
            (kind !== NodeKind.Heartwood || readBand(x, z) !== Band.Fourth)
        )
            continue;
        const radius =
            kind === NodeKind.Heartwood
                ? placeGatherTree(site, () => site.y)!.radius
                : mineralRockRadius;
        if (
            boulders.some(
                (rock) =>
                    Math.hypot(rock.x - x, rock.z - z) < rock.radius + radius,
            ) ||
            logs.some((log) => {
                const axisX = Math.cos(log.turn);
                const axisZ = -Math.sin(log.turn);
                const along = Math.max(
                    log.from,
                    Math.min(log.to, (x - log.x) * axisX + (z - log.z) * axisZ),
                );
                return (
                    Math.hypot(
                        x - log.x - axisX * along,
                        z - log.z - axisZ * along,
                    ) <
                    log.halfWidth + radius
                );
            })
        )
            overlaps.push(id);
    }
    expect(overlaps).toEqual([]);
});

test("places the reached standing trunk in the walkable smoke", ({
    world,
    step,
}) => {
    const surface = createGroundSurface(heightfieldMapSchema.parse(valleyMap));
    const sites = listForestSitesOn(surface);
    const id = readSiteId(NodeKind.MarkedTree, -1137.657, -113.098);
    const tree = sites.find((site) => site.id === id);
    expect(tree?.struckFirst?.yield).toBe(deepPlainWoodYield);
    if (!tree) throw new Error("The smoke-transition tree has no site.");
    const feet = { x: -1136.164, z: -112.95 };
    expect(surface.readSlopeAt(feet)).toBeLessThan(0.2);
    expect(isWithinSwingReach(feet, tree, readBarkRadius(tree))).toBe(true);
    world.spawn(GroundTrait({ surface }));
    world.add(GatherSitesTrait);
    const striker = world.spawn(TransformTrait);
    const found = runAuthoritativeSystemForTest(
        { world, step },
        (authority) => {
            teleport(authority, striker, {
                position: new Vector3(
                    feet.x,
                    surface.readHeightAt(feet),
                    feet.z,
                ),
            });
            return findOrSpawnNode(authority, id, striker);
        },
    );
    expect(found).toMatchObject({ wasSpawned: true });
});

test("draws premium trunks without a standing axe blaze in the Valley Deep", () => {
    const found = flatValley().filter(
        ({ kind }) =>
            kind === NodeKind.Blackwood || kind === NodeKind.Heartwood,
    );
    expect(found.length).toBeGreaterThan(0);
    expect(
        found
            .map((site) => placeGatherTree(site, () => 2)?.blazes.length)
            .every((count) => count === 0),
    ).toBe(true);
});

test("takes the short Depth 2 stub as no node, which the swinger's page refuses as small growth", ({
    world,
    step,
}) => {
    const surface = createGroundSurface(heightfieldMapSchema.parse(valleyMap));
    world.spawn(GroundTrait({ surface }));
    const stump = { x: -860.5, z: -85.4 };
    const striker = world.spawn(TransformTrait);
    const result = runAuthoritativeSystemForTest(
        { world, step },
        (authority) => {
            teleport(authority, striker, {
                position: new Vector3(
                    stump.x + 1.3,
                    surface.readHeightAt(stump),
                    stump.z,
                ),
            });
            return findOrSpawnNode(
                authority,
                readSiteId(NodeKind.MarkedTree, stump.x, stump.z),
                striker,
            );
        },
    );
    expect(result).toBe("not-a-node");
});

test.for([
    {
        at: { x: -0.2, z: 599.9967 },
        dawn: 26,
        band: Band.Woods,
        roundedBand: Band.First,
        isRich: true,
    },
    {
        at: { x: 10.9, z: 599.93 },
        dawn: 1,
        band: Band.First,
        roundedBand: Band.Woods,
        isRich: false,
    },
])(
    "uses the actual trunk side of the line when a rich roll at dawn $dawn rounds across it",
    ({ at, dawn, band, roundedBand, isRich }, { world }) => {
        const kind = NodeKind.MarkedTree;
        const id = readSiteId(kind, at.x, at.z);
        const rounded = readSitePlace(id)!;
        expect(readBand(at.x, at.z)).toBe(band);
        expect(readBand(rounded.x, rounded.z)).toBe(roundedBand);
        const unix = dawn * cycleSeconds + 60;
        setUnixSeconds(world, unix);
        const site = { ...at, id, kind };
        const plain = readTreeTotal(id);
        expect({
            selected: isRichSite(site, readRichDraw(world, unix)),
            harvest: readHarvest(world, { siteId: id, kind }, at),
        }).toEqual({
            selected: isRich,
            harvest: {
                total: isRich ? plain * richYieldTimes : plain,
                isRich,
            },
        });
    },
);

test("finishes saved Deep wedge harvests at their kept yield and renews them at a plain tree's", ({
    world,
    step,
}) => {
    const kind = NodeKind.MarkedTree;
    const sites = flatValley()
        .filter(
            ({ x, z, tree, struckFirst }) =>
                struckFirst?.yield === deepPlainWoodYield &&
                tree &&
                "pick" in tree &&
                (tree.pick * 31) % 1 < 0.2 &&
                isInWedge(x, z),
        )
        .slice(0, 2);
    expect(sites).toHaveLength(2);
    const saved = sites.map(({ id: siteId }, index) => ({
        siteId,
        kind,
        health: 9,
        dawnsLeft: 0,
        keptYield: index === 0 ? 20 : 60,
        isKeptRich: index !== 0,
    }));
    world.add(GatheringDayTrait);
    runAuthoritativeSystemForTest({ world, step }, (writer) => {
        nodeStateSave.restore({ world, writer }, { nodes: saved });
        const gather = nodeGathers[kind];
        for (const [index, record] of saved.entries()) {
            const { total, isRich } = readHarvest(world, record, sites[index]);
            expect({ total, isRich }).toEqual({
                total: record.keptYield,
                isRich: record.isKeptRich,
            });
            //  A first-tier axe finishes it from its kept 9 parts, paying
            //  the rest of the kept yield.
            let paid = 0;
            for (const after of [6, 3, 0])
                paid += readStrokePay(
                    gather,
                    total,
                    toolTiers[0],
                    paid,
                    after,
                    readStrokeRoll(record.siteId, after),
                );
            expect(paid).toBe(record.keptYield);
        }
        nodeStateSave.restore(
            { world, writer },
            {
                nodes: saved.map(({ siteId }) => ({
                    siteId,
                    kind,
                    health: 0,
                    dawnsLeft: 2,
                })),
            },
        );
        for (let dawn = 0; dawn < 2; dawn++) {
            renewAtDawn(writer, world, false);
            renewAtDawn(writer, world, true);
        }
        for (const [index, record] of saved.entries()) {
            expect(readNodeState(world, record.siteId, kind).health).toBe(
                nodeHealth,
            );
            expect(readHarvest(world, record, sites[index])).toEqual({
                total: readTreeTotal(record.siteId),
                isRich: false,
            });
        }
    });
});
