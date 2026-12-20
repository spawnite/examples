// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    createHeadlessGame,
    createQuery,
    dealDamage,
    defineTrait,
    readEach,
    requireAuthority,
    spawn,
    stepSeconds,
    type HeadlessGame,
} from "@spawnite/engine/core";
import {
    readWritableWorld,
    setUnixSeconds,
    writeEachSaveRecords,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { Spark } from "../../src/lantern/sparks";
import {
    findGuardian,
    findGuardianRecord,
    guardianSave,
    GuardianRecordTrait,
} from "../../src/landmarks/guardian";
import {
    judgeGuardianClear,
    readGuardianReturnSeconds,
    type GuardianRecord,
} from "../../src/landmarks/guardianRule";
import { watchpost } from "../../src/landmarks/sites";
import { openWorldRecord } from "../world/worldRecord";
import { openDeepNight } from "../deep/nightScene";
import { readSiteState } from "../../src/landmarks/siteStates";

//  A guardian's record in the world's own: its fall and each group's first
//  clear come back after a restart, once each, so a restart pays no second
//  first spark. A record saved with the day's later pays drops them.

const start = 1_800_000_000;
const games: HeadlessGame[] = [];
afterEach(() => {
    for (const each of games.splice(0)) each.world.destroy();
});

async function openWorld(nowSeconds: number, world: unknown = null) {
    const room = await createHeadlessGame({ scene: () => undefined, game });
    games.push(room);
    setUnixSeconds(room.world, nowSeconds);
    const record = openWorldRecord(room.world, world);
    return { ...room, leave: () => record.read() };
}

it("keeps a guardian's fall and first clears through a restart, once each", async () => {
    const first = await openWorld(start);
    stepSeconds(first, 0.1);
    const record: GuardianRecord = {
        site: watchpost.id,
        fellAtSeconds: start - 60,
        clearedGroups: ["g1"],
    };
    spawn(requireAuthority(first.world), {
        traits: [GuardianRecordTrait(record)],
    });
    const saved = first.leave();
    expect(JSON.stringify(saved)).toContain("game.guardians");

    const next = await openWorld(start + 300, saved);
    stepSeconds(next, 0.1);
    const again = findGuardianRecord(next.world, watchpost.id);
    expect(again?.get(GuardianRecordTrait)).toEqual({
        ...record,
        hasReturned: false,
    });

    //  The restored record pays g1 no second first spark.
    const judged = judgeGuardianClear(record, {
        nowSeconds: start + 300,
        band: 2,
        credits: [{ player: "ada", group: "g1" }],
        groups: [{ group: "g1", level: 6, sparks: [Spark.BandTwo] }],
    });
    expect(judged.sparks).toEqual([]);

    const third = await openWorld(start + 400, next.leave());
    stepSeconds(third, 0.1);
    let records = 0;
    readEach(third.world, createQuery(GuardianRecordTrait), () => {
        records++;
    });
    expect(records).toBe(1);
});

it("restores a dark fort until its guardian stands, and a lit one after its guardian returns and sleeps", async () => {
    const site = { ...watchpost, middle: { x: 0, z: 0 } };
    const scene = await openDeepNight({ second: 600, sites: [site] });
    const world = readWritableWorld(scene.world);
    const record = openWorldRecord(world, null, { game });
    setUnixSeconds(world, start);
    const ada = scene.join("ada", 0, 30);
    scene.step(1);
    const guardian = findGuardian(scene.world, site.id);
    if (!guardian) throw new Error("The guardian did not stand.");
    dealDamage(requireAuthority(world), guardian, {
        amount: 100_000,
        source: ada.character,
    });
    scene.step(1);
    const fall = findGuardianRecord(scene.world, site.id)?.get(
        GuardianRecordTrait,
    )?.fellAtSeconds;
    if (fall === undefined || fall < 0)
        throw new Error("The guardian did not fall.");
    const returns = fall + readGuardianReturnSeconds(site.band);
    const savedDown = record.read();
    for (const now of [returns - 30, returns + 30]) {
        const down = await openWorld(now, savedDown);
        stepSeconds(down, 0.7);
        expect(
            readSiteState(down.world, site.id)?.guardianAtSeconds,
        ).toBeCloseTo(returns);
    }
    setUnixSeconds(world, returns + 30);
    scene.step(1);
    expect(findGuardian(scene.world, site.id)).not.toBeNull();
    scene.leave(ada.player);
    scene.step(1);
    expect(findGuardian(scene.world, site.id)).toBeNull();
    expect(readSiteState(scene.world, site.id)?.guardianAtSeconds ?? -1).toBe(
        -1,
    );
    const returned = await openWorld(returns + 60, record.read());
    stepSeconds(returned, 0.7);
    expect(
        findGuardianRecord(returned.world, site.id)?.get(GuardianRecordTrait)
            ?.fellAtSeconds,
    ).toBe(fall);
    expect(
        readSiteState(returned.world, site.id)?.guardianAtSeconds ?? -1,
    ).toBe(-1);
}, 60_000);

it("drops a version-1 record's later pays, keeping its fall and first clears", () => {
    const migrate = guardianSave.migrations?.[2];
    if (!migrate) throw new Error("No step to version 2.");
    expect(
        migrate({
            site: watchpost.id,
            fellAtSeconds: start - 60,
            clearedGroups: ["g1"],
            laterPays: [{ player: "ada", atSeconds: start - 60 }],
        }),
    ).toEqual({
        site: watchpost.id,
        fellAtSeconds: start - 60,
        clearedGroups: ["g1"],
    });
});

it("loads a stored version-1 row through the save, its later pays gone and its fall and first clears kept", async () => {
    const stored = defineTrait(
        "storedGuardianRecordV1",
        () => ({
            site: "",
            fellAtSeconds: -1,
            clearedGroups: [] as string[],
            laterPays: [] as { player: string; atSeconds: number }[],
        }),
        { types: { fellAtSeconds: "float64" } },
    );
    const saved = {
        each: writeEachSaveRecords(game, {
            saves: { "game.guardians": { version: 1, trait: stored } },
            records: {
                "1": {
                    parts: {
                        "game.guardians": {
                            site: watchpost.id,
                            fellAtSeconds: start - 60,
                            clearedGroups: ["g1"],
                            laterPays: [
                                { player: "ada", atSeconds: start - 60 },
                            ],
                        },
                    },
                },
            },
        }),
    };
    const room = await openWorld(start, saved);
    stepSeconds(room, 0.1);
    expect(
        findGuardianRecord(room.world, watchpost.id)?.get(GuardianRecordTrait),
    ).toEqual({
        site: watchpost.id,
        fellAtSeconds: start - 60,
        hasReturned: false,
        clearedGroups: ["g1"],
    });
});
