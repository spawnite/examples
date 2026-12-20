// @vitest-environment node
import { expect, it, onTestFinished, vi } from "vitest";
import { Vector3 } from "three";
import {
    addOrSetTrait,
    createGameWorld,
    createSaveSession,
    HealthTrait,
    readField,
    requireAuthority,
    SaveHost,
    setTrait,
    spawnCharacter,
    stepWorld,
    teleport,
    TransformTrait,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import {
    addPlayer,
    captureWorldForTest,
    restoreWorldForTest,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
    test,
} from "@spawnite/engine/testing";
import { SaveRecordPart } from "@spawnite/schema";
import { game } from "../../src/game";
import {
    readSiteDiscoveries,
    recordSiteDiscoveries,
    SiteDiscoveriesTrait,
} from "../../src/landmarks/discovery";
import {
    burntCamps,
    guardWakeReach,
    heart,
    pvpCache,
} from "../../src/landmarks/sites";

const saveKey = "landmarks.siteDiscoveries";
const [camp, otherCamp] = burntCamps;

interface DiscoveryRecord {
    kits: Record<string, { version: number; state: { ids: string[] } }>;
}

function openDiscovery(record: unknown = null) {
    const world = createGameWorld(game);
    onTestFinished(() => world.destroy());
    const writer = requireAuthority(world);

    function join(name: string, saved: unknown = null) {
        const session = createSaveSession(world, {
            account: () => ({ id: name }),
            host: SaveHost.Room,
            holdsWorld: true,
            record: SaveRecordPart.PlayerWorld,
        });
        session.load(saved);
        const player = addPlayer(world, { name, account: name });
        session.attachPlayer(player, writer);
        const character = spawnCharacter(writer, player, {
            position: new Vector3(0, 6, 0),
        });
        return {
            visit(x: number, z: number) {
                teleport(writer, character, { position: { x, y: 6, z } });
                stepWorld(world);
            },
            keep(): DiscoveryRecord {
                const read = session.read();
                if (!read?.ok) throw new Error("The player save did not read.");
                return JSON.parse(JSON.stringify(read.record));
            },
        };
    }

    return { reader: join("Ada", record), join };
}

it("remembers only the sites the visiting player found", () => {
    const { reader, join } = openDiscovery();
    const other = join("Bo");
    const { x, z } = camp.middle;
    reader.visit(x, z + guardWakeReach + 0.5);
    expect(reader.keep().kits[saveKey]?.state.ids).toEqual([]);

    reader.visit(x, z + guardWakeReach);
    expect(reader.keep().kits[saveKey]?.state.ids).toContain(camp.id);
    expect(reader.keep().kits[saveKey]?.state.ids).not.toContain(otherCamp.id);
    expect(other.keep().kits[saveKey]?.state.ids).toEqual([]);
});

it("restores the player's discoveries from their world record", () => {
    const { reader } = openDiscovery();
    reader.visit(camp.middle.x, camp.middle.z);
    const record = reader.keep();
    expect(record.kits[saveKey]?.state.ids).toEqual([camp.id]);

    expect(
        openDiscovery(record).reader.keep().kits[saveKey]?.state.ids,
    ).toEqual([camp.id]);
});

it("keeps the public cache out of a player's discoveries when visited", () => {
    const { reader } = openDiscovery();
    reader.visit(pvpCache.middle.x, pvpCache.middle.z);
    expect(reader.keep().kits[saveKey]?.state.ids).toEqual([]);
});

it("drops removed, public and duplicate site ids from a saved discovery list", () => {
    const record = openDiscovery().reader.keep();
    record.kits[saveKey] = {
        version: 1,
        state: {
            ids: ["removed-site", camp.id, heart.id, pvpCache.id, camp.id],
        },
    };

    expect(
        openDiscovery(record).reader.keep().kits[saveKey]?.state.ids,
    ).toEqual([camp.id]);
});

test("scans a stationary player once and discovers the site on the edge-crossing tick", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins: [characters()] });
    const writer = requireAuthority(made.world);
    const y = 6;
    const character = spawnBareCharacter(made.world, {
        position: new Vector3(guardWakeReach + 1, y, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    const player = addPlayer(made.world, {
        name: "Ada",
        controlled: character,
    });
    const readMiddle = vi.fn(() => ({ x: 0, z: 0 }));
    const sites = [
        {
            ...camp,
            get middle() {
                return readMiddle();
            },
        },
        { ...otherCamp, middle: { x: guardWakeReach * 4, z: 0 } },
    ];
    const discover = () =>
        runAuthoritativeSystemForTest(made, (step) =>
            recordSiteDiscoveries(step, sites),
        );
    for (const row of [
        { x: guardWakeReach + 1, isRead: true, known: [] },
        { x: guardWakeReach + 1, isRead: false, known: [] },
        { x: guardWakeReach, isRead: true, known: [camp.id] },
    ]) {
        teleport(writer, character, { position: { x: row.x, y, z: 0 } });
        readMiddle.mockClear();
        discover();
        expect(readMiddle.mock.calls.length > 0).toBe(row.isRead);
        expect(readSiteDiscoveries(player)).toEqual(row.known);
    }
    // Both ways of replacing the record leave an undiscovered camp at
    // exactly the same position as the last scan.
    setTrait(writer, player, SiteDiscoveriesTrait, { ids: [] });
    const checkpoint = captureWorldForTest(made.world);
    discover();
    expect(readSiteDiscoveries(player)).toEqual([camp.id]);
    expect(restoreWorldForTest(made.world, checkpoint).problems).toEqual([]);
    expect(readSiteDiscoveries(player)).toEqual([]);
    discover();
    expect(readSiteDiscoveries(player)).toEqual([camp.id]);
});

test("marks each step what a read of every site marks, while the player walks, jumps and is restored", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins: [characters()] });
    const writer = requireAuthority(made.world);
    const y = 6;
    const character = spawnBareCharacter(made.world, {
        position: new Vector3(guardWakeReach + 10, y, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    const player = addPlayer(made.world, {
        name: "Ada",
        controlled: character,
    });
    const sites = [
        { ...camp, middle: { x: 0, z: 0 } },
        { ...otherCamp, middle: { x: guardWakeReach * 4, z: 0 } },
    ];
    /** Moves the character to `x`, `z`, runs the pass, and answers whether
     *  a site within reach of the character is still unmarked. */
    const isStale = (x: number, z = 0) => {
        teleport(writer, character, { position: { x, y, z } });
        runAuthoritativeSystemForTest(made, (step) =>
            recordSiteDiscoveries(step, sites),
        );
        const at = readField(character, TransformTrait, "position");
        if (!at) throw new Error("The character has no position.");
        const known = readSiteDiscoveries(player);
        return sites.some(
            ({ id, middle }) =>
                (at.x - middle.x) ** 2 + (at.z - middle.z) ** 2 <=
                    guardWakeReach ** 2 && !known.includes(id),
        );
    };
    const stale: string[] = [];
    const check = (label: string, x: number, z?: number) => {
        if (isStale(x, z)) stale.push(label);
    };
    check("outside", guardWakeReach + 10);
    const checkpoint = captureWorldForTest(made.world);
    //  A walk in at a run's step, across the circle's edge.
    for (let x = guardWakeReach + 4; x >= guardWakeReach - 1; x -= 0.4)
        check(`walk ${x.toFixed(1)}`, x);
    //  The record cleared where the player stands.
    addOrSetTrait(writer, player, SiteDiscoveriesTrait, { ids: [] });
    check("cleared", guardWakeReach - 1);
    //  Back to a record with no discoveries, then a visit of one step: a
    //  jump inside the circle and out again on the next.
    expect(restoreWorldForTest(made.world, checkpoint).problems).toEqual([]);
    check("restored", guardWakeReach + 10);
    check("one step in", guardWakeReach - 0.1, 3);
    check("out again", guardWakeReach * 2);
    //  A diagonal step onto the camp's edge from a hair outside it, where
    //  the rounded gap could pass for a step too short to reach it.
    addOrSetTrait(writer, player, SiteDiscoveriesTrait, { ids: [] });
    const hair = 2 ** -47;
    check("hair outside", 48 + 9 * hair, 64 + 12 * hair);
    check("on the edge", 48, 64);
    //  Along the far camp's circle, just outside it, then a step in.
    check("beside", guardWakeReach * 3 - 0.05, 0);
    check("graze", guardWakeReach * 3 + 0.01, 0);
    expect(stale).toEqual([]);
    expect(readSiteDiscoveries(player)).toEqual([camp.id, otherCamp.id]);
});
