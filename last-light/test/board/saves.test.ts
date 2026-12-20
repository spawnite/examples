// @vitest-environment node
import { expect, it } from "vitest";
import { rewardsSave } from "../../src/night/materials";
import { groupRosterSave } from "../../src/group/save";
import { pineBellSave } from "../../src/pine/bell";

//  The pay's saved fields, each from the bytes the version before wrote: a
//  player's last full cache, added and then dropped, a group's last Pine
//  spark, and the win's mark. Each migration keeps today's behaviour.

/** `fields` moved from version `from` through every later step. */
function migrateFrom(from: number, fields: object) {
    let moved: object = fields;
    for (let version = from + 1; version <= rewardsSave.version; version++) {
        const step = rewardsSave.migrations?.[version];
        if (!step) throw new Error(`No step to version ${version}.`);
        moved = step(moved) as object;
    }
    return moved;
}

it("moves a version-5 player's rewards to version 6 with no full cache paid", () => {
    const migrate = rewardsSave.migrations?.[6];
    if (!migrate) throw new Error("No step to version 6.");
    const before = JSON.parse(
        '{"droppedLevels":[2,3],"owed":{"timber":4},"thanks":[1763000000]}',
    );
    const after = migrate(before) as object;
    expect(after).toEqual({ ...before, pineFullAtSeconds: -1 });
    expect(rewardsSave.schema?.safeParse(migrateFrom(6, after)).success).toBe(
        true,
    );
});

it("moves a version-8 player's rewards to this version, without its stone, the Pine's stamp or the thank-yous", () => {
    const before = JSON.parse(
        '{"droppedLevels":[2],"owed":{"timber":4,"stone":3},"thanks":[],"pineFullAtSeconds":1763000000}',
    );
    const after = migrateFrom(8, before);
    expect(after).toEqual({
        droppedLevels: [2],
        owed: { timber: 16 },
        owedItems: {},
    });
    expect(rewardsSave.schema?.safeParse(after).success).toBe(true);
});

it("moves a record version 9 wrote to this version, keeping its ore, starting no item owed and dropping its thank-yous", () => {
    const before = JSON.parse(
        '{"droppedLevels":[2],"owed":{"timber":4,"ore":6},"thanks":[1763000000],"pineFullAtSeconds":1763000000}',
    );
    const after = migrateFrom(9, before);
    expect(after).toEqual({
        droppedLevels: [2],
        owed: { timber: 16, ore: 48 },
        owedItems: {},
    });
    expect(rewardsSave.schema?.safeParse(after).success).toBe(true);
});

it("moves a record version 11 wrote to this version with its helper's thank-yous gone and owed counts in current units", () => {
    const before = JSON.parse(
        '{"droppedLevels":[2,5],"owed":{"timber":4,"ember":30},"thanks":[1763000000,1763003600],"owedItems":{"bandage":1}}',
    );
    expect(rewardsSave.version).toBe(13);
    const after = migrateFrom(11, before);
    expect(after).toEqual({
        droppedLevels: [2, 5],
        owed: { timber: 16, ember: 30 },
        owedItems: { bandage: 1 },
    });
    expect(rewardsSave.schema?.safeParse(after).success).toBe(true);
});

it("moves a version-2 group roster to version 3 with no Pine spark paid", () => {
    const migrate = groupRosterSave.migrations?.[3];
    if (!migrate) throw new Error("No step to version 3.");
    const before = JSON.parse(
        '{"stamps":[{"player":"ada","name":"Ada","joinedAtSeconds":1,"activeAtSeconds":2}],"successor":"","successorOffer":"","warnedAtSeconds":-1,"invitations":[],"requests":[],"heldJoins":[],"formerPlayer":"","revision":3,"log":[],"defenders":["ada"],"cleanExitAtSeconds":-1,"disconnectAtSeconds":-1}',
    );
    expect(migrate(before)).toEqual({ ...before, pineSparkAtSeconds: -1 });
});

it("moves a version-3 group roster to version 4 without the Pine's spark stamp", () => {
    const migrate = groupRosterSave.migrations?.[4];
    if (!migrate) throw new Error("No step to version 4.");
    const kept = JSON.parse(
        '{"stamps":[],"successor":"","successorOffer":"","warnedAtSeconds":-1,"invitations":[],"requests":[],"heldJoins":[],"formerPlayer":"","revision":3,"log":[],"defenders":["ada"],"cleanExitAtSeconds":-1,"disconnectAtSeconds":-1}',
    );
    expect(migrate({ ...kept, pineSparkAtSeconds: 1_763_000_000 })).toEqual(
        kept,
    );
});

it("moves a version-1 bell to version 2 with an empty mark and nobody owed", () => {
    const migrate = pineBellSave.migrations?.[2];
    if (!migrate) throw new Error("No step to version 2.");
    const before = JSON.parse(
        '{"restEndsAtSeconds":1763001800,"ringAgainAtSeconds":{"ada":1763007200},"event":null}',
    );
    expect(migrate(before)).toEqual({
        ...before,
        mark: { wins: 0, lastWinAtSeconds: -1, leaders: [] },
        owed: {},
    });
});
