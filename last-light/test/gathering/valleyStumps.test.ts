// @vitest-environment node
import { afterAll, expect, vi } from "vitest";
import {
    addOrSetTrait,
    createGroundSurface,
    maximumListLength,
    requireAuthority,
} from "@spawnite/engine/core";
import { heightfieldMapSchema } from "@spawnite/schema";
import { it } from "@spawnite/engine/testing";
import valleyMap from "../../src/maps/valley.json";
import { listForestSites } from "../../src/gathering/forestSites";
import {
    fellable,
    FelledTreeLedgerTrait,
    felledTreePartitionSize,
    GatheringDayTrait,
    isListedFelledTree,
    nodeStateSave,
    readFelledTrees,
    renewAtDawn,
    settleNodeStates,
} from "../../src/gathering/nodes";
import { NodeKind } from "../../src/gathering/resources";

//  The setup pins the forest edge. The ledger's bound is the valley's, the
//  map players play, so the bands load on it: set before the imports run,
//  since a reset of the modules would load a second engine beside the first.
vi.hoisted(() => vi.stubEnv("SCENE_GAME_MAP", "valley"));
afterAll(() => {
    vi.unstubAllEnvs();
});

it("publishes every restored Valley stump and removes the ledgers at ordinary dawns", ({
    createTestWorld,
}) => {
    const valley = createGroundSurface(heightfieldMapSchema.parse(valleyMap));
    const sites = listForestSites(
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
});
