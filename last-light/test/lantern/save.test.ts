// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    createHeadlessGame,
    defineGame,
    definePrefab,
    defineSave,
    defineTrait,
    requireAuthority,
    setTrait,
    spawn,
    stepSeconds,
    TransformTrait,
    type Entity,
    type HeadlessGame,
} from "@spawnite/engine/core";
import { setUnixSeconds, writeEachSaveRecords } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import {
    LanternTrait,
    readFuelSecondsAt,
    readLanternLight,
    readTankSeconds,
    type LanternLevel,
} from "../../src/lantern/lantern";
import {} from "../../src/lantern/lanterns.plugin";
import {
    LanternPieceTrait,
    lanternPieceSave,
    lanternSave,
    listLanternPieces,
} from "../../src/lantern/save";
import {
    PackedLanternTrait,
    packedLanternSave,
} from "../../src/lantern/packed";
import { readTestGroup, spawnTestLantern } from "../group/fixtures";
import { GroupRosterTrait, GroupTrait } from "../../src/group/group";
import { groupRosterSave, groupSave } from "../../src/group/save";
import { isBellGated } from "../../src/lantern/bell";
import { Spark } from "../../src/lantern/sparks";
import { NightDifficulty } from "../../src/night/difficulty";
import { openWorldRecord } from "../world/worldRecord";

//  The lanterns in the world's own record: one session reads the world's
//  record, and the next world loads it, as a restart or a reload does. The
//  session is a room's that holds its world, which keeps the world's record
//  apart. The case makes a game of the example's plugins that lists the
//  lantern's saves and a stand-in piece's; test/world/restart.test.tsx runs
//  the game's own list in a room.

/** A piece built on a lantern's land, as the building stream will place
 *  one, kept by a world save of its own. */
const PieceMarkTrait = defineTrait("lanternTestPiece", { kind: "" });
const piece = definePrefab("lanternTestPiece", { traits: [PieceMarkTrait] });
const pieceSave = defineSave({
    scopes: ["world"],
    each: PieceMarkTrait,
    version: 1,
});

const worldGame = defineGame({
    name: "lantern-world",
    start: "valley",
    plugins: game.plugins,
    worlds: true,
    worldSaves: {
        lanterns: lanternSave,
        packedLanterns: packedLanternSave,
        groups: groupSave,
        groupRosters: groupRosterSave,
        lanternPieces: lanternPieceSave,
        pieces: pieceSave,
    },
});

const start = 1_800_000_000;
const day = 86_400;
const games: HeadlessGame[] = [];
afterEach(() => {
    for (const each of games.splice(0)) each.world.destroy();
});

/** A world of the game with `world` loaded as its record, and a read of
 *  its record as a checkpoint takes it. */
async function openWorld(world: unknown = null) {
    const room = await createHeadlessGame({
        scene: () => undefined,
        game: worldGame,
    });
    games.push(room);
    setUnixSeconds(room.world, start);
    const record = openWorldRecord(room.world, world, { game: worldGame });
    return { ...room, leave: () => record.read() };
}

it("brings every lantern back in the next room: its place, fuel, pieces and group, with the group's level, members and sparks, and no bell's stamp", async () => {
    const first = await openWorld();
    const authority = requireAuthority(first.world);
    const planted = spawnTestLantern(first.world, {
        position: [140, 12.5, 150],
        level: 5 as LanternLevel,
        emptyAtSeconds: start + 2 * day,
        planter: "ada",
        members: ["ada", "cy"],
        bellNight: 7,
        sparks: [Spark.BandTwo, Spark.Any],
        isPrefab: true,
    });
    spawn(authority, piece, {
        traits: [
            PieceMarkTrait({ kind: "wall" }),
            LanternPieceTrait({ lantern: planted }),
        ],
    });
    const saved = first.leave();

    const next = await openWorld(saved);
    const lanterns = next.world.query(LanternTrait);
    expect(lanterns).toHaveLength(1);
    const lantern = lanterns[0];
    //  The links come back as the load ends, on the world's first step.
    stepSeconds(next, 0.1);
    expect(lantern.get(LanternTrait)).toMatchObject({
        emptyAtSeconds: start + 2 * day,
        planter: "ada",
    });
    expect(readTestGroup(lantern).get(GroupTrait)).toMatchObject({
        level: 5,
        leader: "ada",
        members: ["ada", "cy"],
        //  The bell's stamp is a live request, which no load brings back.
        bellNight: -1,
        sparks: [Spark.BandTwo, Spark.Any],
    });
    expect(
        readTestGroup(lantern)
            .get(GroupRosterTrait)
            ?.stamps.map((stamp) => stamp.player),
    ).toEqual(["ada", "cy"]);
    const pieces = listLanternPieces(next.world, lantern);
    expect(pieces.map((each) => each.get(PieceMarkTrait)?.kind)).toEqual([
        "wall",
    ]);
    const position = lantern.get(TransformTrait)?.position;
    expect([position?.x, position?.y, position?.z]).toEqual([140, 12.5, 150]);
});

it("gives a tank the same hour after a restart, after a closed room and with nobody in the world: a stamp, never a tick", async () => {
    const hour = 3_600;
    const first = await openWorld();
    const lantern = spawnTestLantern(first.world, {
        level: 3,
        emptyAtSeconds: start + 40 * hour,
        isPrefab: true,
    });
    const saved = first.leave();
    const fuelAt = (room: HeadlessGame) => {
        stepSeconds(room, 0.1);
        const [back] = room.world.query(LanternTrait);
        return readLanternLight(room.world, back)?.fuelSeconds;
    };
    //  A restart: the next room opens at once.
    const restarted = await openWorld(saved);
    expect(fuelAt(restarted)).toBeCloseTo(40 * hour, 0);
    //  A room closed 5 h.
    const closed = await openWorld(saved);
    setUnixSeconds(closed.world, start + 5 * hour);
    expect(fuelAt(closed)).toBeCloseTo(35 * hour, 0);
    //  The first world, open with nobody in it, 5 h on.
    stepSeconds(first, 1);
    setUnixSeconds(first.world, start + 5 * hour);
    expect(readLanternLight(first.world, lantern)?.fuelSeconds).toBeCloseTo(
        35 * hour,
        0,
    );
});

it("loads a lantern saved under the 7-day tank with its stamp kept, longer than its level's tank holds now", async () => {
    const first = await openWorld();
    //  A level-1 home saved full under the old tank: 7 days ahead.
    spawnTestLantern(first.world, {
        emptyAtSeconds: start + 7 * day,
        isPrefab: true,
    });
    const next = await openWorld(first.leave());
    stepSeconds(next, 0.1);
    const [lantern] = next.world.query(LanternTrait);
    //  Kept as saved; it burns down from there.
    expect(lantern.get(LanternTrait)?.emptyAtSeconds).toBe(start + 7 * day);
    expect(readTankSeconds(1)).toBeLessThan(7 * day);
});

it("packs a dry home with nobody in the world, and brings the packed lantern back whole in the next room, never half packed", async () => {
    const room = await openWorld();
    const home = spawnTestLantern(room.world, {
        position: [0, 0, 0],
        level: 3,
        emptyAtSeconds: start - day,
        planter: "ada",
        isPrefab: true,
    });
    const group = readTestGroup(home);
    //  Read before the step that packs: the home stands whole in it.
    const before = room.leave();
    stepSeconds(room, 2);
    expect(home.isAlive()).toBe(false);
    const after = room.leave();
    //  A checkpoint reads the world at one tick, so a record holds the
    //  home or its packed lantern, and never one without the other.
    //  Read as it loads: its first steps pack the home again.
    const unpacked = await openWorld(before);
    expect(unpacked.world.query(LanternTrait)).toHaveLength(1);
    expect(unpacked.world.query(PackedLanternTrait)).toHaveLength(0);
    const next = await openWorld(after);
    stepSeconds(next, 0.1);
    expect(next.world.query(LanternTrait)).toHaveLength(0);
    const packed = next.world.query(PackedLanternTrait);
    expect(packed).toHaveLength(1);
    expect(packed[0].get(PackedLanternTrait)).toMatchObject({
        outAtSeconds: start - day,
        stacks: [],
    });
    //  The group keeps its level, across the restart too.
    expect(group.get(GroupTrait)?.level).toBe(3);
    expect(
        packed[0].get(PackedLanternTrait)?.group?.get(GroupTrait)?.level,
    ).toBe(3);
});

/** A lantern's fields as version 1 kept them: the UTC day of its last
 *  rise, where version 2 keeps the moment. */
const LanternV1Trait = defineTrait(
    "lanternV1ForTest",
    () => ({
        level: 1,
        emptyAtSeconds: 0,
        planter: "",
        group: [] as string[],
        bellNight: -1,
        roseOnDay: -1,
    }),
    {
        types: {
            level: "uint8",
            emptyAtSeconds: "float64",
            bellNight: "int32",
            roseOnDay: "int32",
        },
    },
);

it("loads a lantern stored at version 1 through the world's record, and writes it back at the current version", async () => {
    const room = await openWorld({
        each: writeEachSaveRecords(worldGame, {
            saves: {
                "game.lanterns": { version: 1, trait: LanternV1Trait },
            },
            records: {
                "1": {
                    prefab: "lantern",
                    parts: {
                        "game.lanterns": {
                            level: 4,
                            emptyAtSeconds: start,
                            planter: "ada",
                            group: ["ada"],
                            bellNight: 3,
                            roseOnDay: 20_833,
                        },
                    },
                },
            },
        }),
    });

    const [lantern] = room.world.query(LanternTrait);
    expect(lantern.get(LanternTrait)).toMatchObject({
        emptyAtSeconds: start,
        planter: "ada",
    });
    expect(room.leave()).toMatchObject({
        each: { versions: { "game.lanterns": lanternSave.version } },
    });
});

/** A lantern's fields as version 4 kept them, before the night's pause
 *  on the tank's clock. */
const LanternV4Trait = defineTrait(
    "lanternV4ForTest",
    () => ({
        kind: "home",
        place: "none",
        group: null as Entity | null,
        emptyAtSeconds: 0,
        planter: "",
        darkCause: "tank",
    }),
    { entities: ["group"], types: { emptyAtSeconds: "float64" } },
);

it("loads a lantern stored at version 4 through the world's record with its clock running and its fuel as saved", async () => {
    const room = await openWorld({
        each: writeEachSaveRecords(worldGame, {
            saves: {
                "game.lanterns": { version: 4, trait: LanternV4Trait },
            },
            records: {
                "1": {
                    prefab: "lantern",
                    parts: {
                        "game.lanterns": {
                            kind: "home",
                            place: "none",
                            group: null,
                            emptyAtSeconds: start + day,
                            planter: "ada",
                            darkCause: "tank",
                        },
                    },
                },
            },
        }),
    });
    const [lantern] = room.world.query(LanternTrait);
    stepSeconds(room, 0.1);
    const record = lantern.get(LanternTrait);
    if (!record) throw new Error("No lantern.");
    expect(record).toMatchObject({
        emptyAtSeconds: start + day,
        pausedAtSeconds: -1,
        planter: "ada",
    });
    //  Its clock runs: a minute on, a minute less fuel.
    expect(readFuelSecondsAt(record, start + 60)).toBe(day - 60);
    expect(room.leave()).toMatchObject({
        each: { versions: { "game.lanterns": lanternSave.version } },
    });
});

it("moves a saved lantern's day of its last rise to the start of that day", () => {
    const migrate = lanternSave.migrations?.[2];
    expect(migrate).toBeDefined();
    const saved = {
        level: 4,
        emptyAtSeconds: start,
        planter: "ada",
        group: ["ada"],
        bellNight: 3,
    };
    expect(migrate!({ ...saved, roseOnDay: 20_833 })).toEqual({
        ...saved,
        roseAtSeconds: 20_833 * day,
    });
    expect(migrate!({ ...saved, roseOnDay: -1 })).toEqual({
        ...saved,
        roseAtSeconds: -1,
    });
});

it("moves a saved lantern's level, rise, bell and list of ids off it, a home with no group until the room adopts it", () => {
    const migrate = lanternSave.migrations?.[3];
    expect(migrate).toBeDefined();
    expect(
        migrate!({
            level: 4,
            emptyAtSeconds: start,
            planter: "ada",
            group: ["ada", "cy"],
            bellNight: 3,
            roseAtSeconds: start - day,
        }),
    ).toEqual({
        kind: "home",
        place: "none",
        group: null,
        emptyAtSeconds: start,
        planter: "ada",
        darkCause: "tank",
        salvager: "",
        fuelLeftSeconds: 0,
    });
});

it("drops a saved lantern's salvager and kept fuel, and brings one put out at a join back dry, to pack", () => {
    const migrate = lanternSave.migrations?.[4];
    expect(migrate).toBeDefined();
    const saved = {
        kind: "home",
        place: "none",
        group: null,
        emptyAtSeconds: start,
        planter: "cy",
    };
    expect(
        migrate!({
            ...saved,
            darkCause: "joined",
            salvager: "cy",
            fuelLeftSeconds: day,
        }),
    ).toEqual({ ...saved, darkCause: "tank" });
    expect(
        migrate!({
            ...saved,
            darkCause: "put-out",
            salvager: "",
            fuelLeftSeconds: 0,
        }),
    ).toEqual({ ...saved, darkCause: "put-out" });
});

it("brings a lantern saved before the night's pause back with its clock running, and keeps a pause it was saved with", () => {
    const migrate = lanternSave.migrations?.[5];
    expect(migrate).toBeDefined();
    const saved = {
        kind: "home",
        place: "none",
        group: null,
        emptyAtSeconds: start,
        planter: "cy",
        darkCause: "tank",
    };
    expect(migrate!(saved)).toEqual({ ...saved, pausedAtSeconds: -1 });
    expect(migrate!({ ...saved, pausedAtSeconds: start - 60 })).toEqual({
        ...saved,
        pausedAtSeconds: start - 60,
    });
});

it("moves a version-1 group's rise moment off it, a group with no sparks", () => {
    const migrate = groupSave.migrations?.[2];
    expect(migrate).toBeDefined();
    const saved = {
        id: "ada@1",
        level: 4,
        bellNight: 3,
        heldNights: 3,
        leader: "ada",
        members: ["ada"],
        bellLeaderOnly: false,
        memberInvitesJoin: false,
    };
    expect(migrate!({ ...saved, roseAtSeconds: start - day })).toEqual({
        ...saved,
        sparks: [],
    });
});

it("gives a version-2 group no harder night held and no rise or replay held, so standard and hard open as before", () => {
    const migrate = groupSave.migrations?.[3];
    expect(migrate).toBeDefined();
    const saved = {
        id: "ada@1",
        level: 4,
        sparks: [],
        bellNight: 3,
        heldNights: 3,
        leader: "ada",
        members: ["ada"],
        bellLeaderOnly: false,
        memberInvitesJoin: false,
    };
    expect(migrate!(saved)).toEqual({
        ...saved,
        heldDifficulties: {},
        riseHeldAtSeconds: -1,
        replayHeldAtSeconds: -1,
        restEndsAtSeconds: -1,
    });
});

it("brings a group's harder nights held, its day's rise and replay and its bell's rest back in the next room", async () => {
    const first = await openWorld();
    const lantern = spawnTestLantern(first.world, {
        level: 4 as LanternLevel,
        planter: "ada",
        isPrefab: true,
    });
    const group = readTestGroup(lantern);
    setTrait(requireAuthority(first.world), group, GroupTrait, {
        ...group.get(GroupTrait)!,
        members: ["ada"],
        sparks: [],
        heldDifficulties: { 4: NightDifficulty.Hard },
        riseHeldAtSeconds: start - 60,
        replayHeldAtSeconds: start - 30,
        restEndsAtSeconds: start + 240,
    });
    const next = await openWorld(first.leave());
    stepSeconds(next, 0.1);
    const [back] = next.world.query(LanternTrait);
    expect(readTestGroup(back).get(GroupTrait)).toMatchObject({
        heldDifficulties: { 4: NightDifficulty.Hard },
        riseHeldAtSeconds: start - 60,
        replayHeldAtSeconds: start - 30,
        restEndsAtSeconds: start + 240,
    });
});

it("fills a group's first ring and the night bell's fields only where its record lacks them, from version 2 and from either version-3 shape", () => {
    const toThree = groupSave.migrations?.[3];
    const toFour = groupSave.migrations?.[4];
    expect(toThree).toBeDefined();
    expect(toFour).toBeDefined();
    const saved = {
        id: "ada@1",
        level: 1,
        sparks: [],
        bellNight: -1,
        heldNights: 0,
        leader: "ada",
        members: ["ada"],
        bellLeaderOnly: false,
        memberInvitesJoin: false,
    };
    const bell = {
        heldDifficulties: { 4: NightDifficulty.Hard },
        riseHeldAtSeconds: 100,
        replayHeldAtSeconds: 200,
        restEndsAtSeconds: 300,
    };
    const fromTwo = (fields: Partial<typeof saved>) =>
        toFour!(toThree!({ ...saved, ...fields })) as { hasRung: boolean };
    //  Past level 1, a bell night marked, or a night held: rung.
    expect(fromTwo({ level: 2 }).hasRung).toBe(true);
    expect(fromTwo({ bellNight: 4 }).hasRung).toBe(true);
    expect(fromTwo({ heldNights: 1 }).hasRung).toBe(true);
    //  A fixture's group, which nobody leads.
    expect(fromTwo({ leader: "", members: [] }).hasRung).toBe(true);
    //  A fresh start, and a lost first night, which version 2 never wrote
    //  down: both meet the first night's gate.
    expect(fromTwo({})).toEqual({
        ...saved,
        hasRung: false,
        heldDifficulties: {},
        riseHeldAtSeconds: -1,
        replayHeldAtSeconds: -1,
        restEndsAtSeconds: -1,
    });
    //  The first ring's version 3, with a ring a fresh record would not
    //  show: its first ring stays, and the bell's fields come in.
    expect(toFour!({ ...saved, hasRung: true })).toEqual({
        ...saved,
        hasRung: true,
        heldDifficulties: {},
        riseHeldAtSeconds: -1,
        replayHeldAtSeconds: -1,
        restEndsAtSeconds: -1,
    });
    //  The night bell's version 3: its fields stay, and the first ring is
    //  read from the record.
    expect(toFour!({ ...saved, ...bell })).toEqual({
        ...saved,
        ...bell,
        hasRung: false,
    });
    expect(toFour!({ ...saved, ...bell, heldNights: 2 })).toEqual({
        ...saved,
        ...bell,
        heldNights: 2,
        hasRung: true,
    });
});

it("drops a version-4 group's leader-only bell by its saved name, every other field kept", () => {
    const migrate = groupSave.migrations?.[5];
    expect(migrate).toBeDefined();
    const kept = {
        id: "ada@1",
        level: 4,
        sparks: [Spark.BandOne],
        hasRung: true,
        bellNight: -1,
        heldNights: 3,
        heldDifficulties: { 4: NightDifficulty.Hard },
        riseHeldAtSeconds: 100,
        replayHeldAtSeconds: 200,
        restEndsAtSeconds: -1,
        leader: "ada",
        members: ["ada", "cy"],
        memberInvitesJoin: true,
    };
    expect(migrate!({ ...kept, bellLeaderOnly: true })).toEqual(kept);
    expect(migrate!({ ...kept, bellLeaderOnly: false })).toEqual(kept);
});

/** A group's record as version 2 stored it, before the first ring and
 *  the night bell's fields. */
const groupV2Fields = () => ({
    id: "",
    level: 1,
    sparks: [] as string[],
    bellNight: -1,
    heldNights: 0,
    leader: "",
    members: [] as string[],
    bellLeaderOnly: false,
    memberInvitesJoin: false,
});
const groupV2Types = {
    level: "uint8",
    bellNight: "int32",
    heldNights: "uint32",
} as const;
const GroupV2Trait = defineTrait("groupV2ForTest", groupV2Fields, {
    types: groupV2Types,
});
/** The first ring's version 3: the ring, and no hold or rest. */
const GroupV3RungTrait = defineTrait(
    "groupV3RungForTest",
    () => ({ ...groupV2Fields(), hasRung: false }),
    { types: groupV2Types },
);
/** The night bell's version 3: the holds and the rest, and no ring. */
const GroupV3BellTrait = defineTrait(
    "groupV3BellForTest",
    () => ({
        ...groupV2Fields(),
        heldDifficulties: {} as Record<string, NightDifficulty>,
        riseHeldAtSeconds: -1,
        replayHeldAtSeconds: -1,
        restEndsAtSeconds: -1,
    }),
    {
        types: {
            ...groupV2Types,
            riseHeldAtSeconds: "float64",
            replayHeldAtSeconds: "float64",
            restEndsAtSeconds: "float64",
        },
    },
);

/** The roster's version 3, which kept the group's last Pine spark. */
const RosterV3Trait = defineTrait(
    "groupRosterV3ForTest",
    () => ({
        stamps: [] as unknown[],
        successor: "",
        successorOffer: "",
        warnedAtSeconds: -1,
        invitations: [] as unknown[],
        requests: [] as unknown[],
        heldJoins: [] as unknown[],
        formerPlayer: "",
        revision: 0,
        log: [] as unknown[],
        defenders: [] as string[],
        cleanExitAtSeconds: -1,
        disconnectAtSeconds: -1,
        pineSparkAtSeconds: -1,
    }),
    {
        types: {
            warnedAtSeconds: "float64",
            cleanExitAtSeconds: "float64",
            disconnectAtSeconds: "float64",
            pineSparkAtSeconds: "float64",
            revision: "uint32",
        },
    },
);

it("loads a roster stored at version 3 through the world's record, without the Pine's spark stamp and with every other field", async () => {
    const room = await openWorld({
        each: writeEachSaveRecords(worldGame, {
            saves: {
                "game.groups": { version: groupSave.version },
                "game.groupRosters": { version: 3, trait: RosterV3Trait },
            },
            records: {
                "1": {
                    prefab: "group",
                    parts: {
                        "game.groups": {
                            id: "ada@1",
                            level: 2,
                            leader: "ada",
                            members: ["ada"],
                        },
                        "game.groupRosters": {
                            revision: 7,
                            defenders: ["ada", "cy"],
                            disconnectAtSeconds: start - 90,
                            pineSparkAtSeconds: start - 60,
                        },
                    },
                },
            },
        }),
    });
    stepSeconds(room, 0.1);
    const [back] = room.world.query(GroupRosterTrait);
    expect(back?.get(GroupRosterTrait)).toMatchObject({
        revision: 7,
        defenders: ["ada", "cy"],
        disconnectAtSeconds: start - 90,
    });
    expect(back?.get(GroupRosterTrait)).not.toHaveProperty(
        "pineSparkAtSeconds",
    );
    expect(room.leave()).toMatchObject({
        each: { versions: { "game.groupRosters": groupRosterSave.version } },
    });
});

it("loads a group stored at version 2 and at either version-3 shape through the world's record, every field kept but the leader-only bell, and gates only the group that never rang", async () => {
    const group = {
        id: "ada@1",
        level: 1,
        sparks: [],
        bellNight: -1,
        heldNights: 0,
        leader: "ada",
        members: ["ada"],
        memberInvitesJoin: false,
    };
    const bell = {
        heldDifficulties: { 4: NightDifficulty.Hard },
        riseHeldAtSeconds: start - 60,
        replayHeldAtSeconds: start - 30,
        restEndsAtSeconds: start + 240,
    };
    const load = async (
        version: number,
        trait:
            | typeof GroupV2Trait
            | typeof GroupV3RungTrait
            | typeof GroupV3BellTrait,
        fields: Record<string, unknown>,
    ) => {
        const room = await openWorld({
            each: writeEachSaveRecords(worldGame, {
                saves: { "game.groups": { version, trait } },
                records: {
                    "1": {
                        prefab: "group",
                        parts: {
                            "game.groups": { ...fields, bellLeaderOnly: true },
                        },
                    },
                },
            }),
        });
        stepSeconds(room, 0.1);
        const [back] = room.world.query(GroupTrait);
        const record = back?.get(GroupTrait);
        if (!back || !record) throw new Error("No group came back.");
        expect(record).not.toHaveProperty("bellLeaderOnly");
        expect(room.leave()).toMatchObject({
            each: { versions: { "game.groups": groupSave.version } },
        });
        //  The group's own entity rings as a ringer with an empty bag.
        return { record, isGated: isBellGated(record, back) };
    };
    const fresh = {
        hasRung: false,
        heldDifficulties: {},
        riseHeldAtSeconds: -1,
        replayHeldAtSeconds: -1,
        restEndsAtSeconds: -1,
    };
    //  Version 2, a fresh first hour: gated.
    const fromTwo = await load(2, GroupV2Trait, group);
    expect(fromTwo.record).toMatchObject({ ...group, ...fresh });
    expect(fromTwo.isGated).toBe(true);
    //  The first ring's version 3, rung: its ring kept, ungated.
    const rung = await load(3, GroupV3RungTrait, { ...group, hasRung: true });
    expect(rung.record).toMatchObject({ ...group, ...fresh, hasRung: true });
    expect(rung.isGated).toBe(false);
    //  The night bell's version 3: its holds and rest kept, and a group
    //  with a held night reads as rung.
    const held = await load(3, GroupV3BellTrait, {
        ...group,
        ...bell,
        heldNights: 1,
    });
    expect(held.record).toMatchObject({
        ...group,
        ...bell,
        heldNights: 1,
        hasRung: true,
    });
    expect(held.isGated).toBe(false);
});

it("loads a published version-2 group at level 6 with its band-1 sparks held, with no refund and no conversion", async () => {
    //  The published game spent a spark on every rise from 4, so a
    //  level-6 group may still hold band-1 sparks it never spent.
    const group = {
        id: "ada@1",
        level: 6,
        sparks: [Spark.BandOne, Spark.BandOne],
        bellNight: -1,
        heldNights: 5,
        leader: "ada",
        members: ["ada"],
        bellLeaderOnly: false,
        memberInvitesJoin: false,
    };
    const room = await openWorld({
        each: writeEachSaveRecords(worldGame, {
            saves: { "game.groups": { version: 2, trait: GroupV2Trait } },
            records: {
                "1": { prefab: "group", parts: { "game.groups": group } },
            },
        }),
    });
    stepSeconds(room, 0.1);
    const record = room.world.query(GroupTrait)[0]?.get(GroupTrait);
    //  Every level and held spark stands: no refund and no conversion.
    expect(record).toMatchObject({
        level: 6,
        sparks: [Spark.BandOne, Spark.BandOne],
    });
    //  The room's bell and light play such a group on in
    //  test/night/savedGroupRise.test.ts: one ring, a replay on band-1
    //  sparks, then the rise to 7 on a band-2 spark.
    expect(room.leave()).toMatchObject({
        each: { versions: { "game.groups": groupSave.version } },
    });
});

it("keeps a level-1 group's first ring across a restart, so its bell stays ungated with an empty bag, and a fresh group's stays gated", async () => {
    const first = await openWorld();
    spawnTestLantern(first.world, {
        planter: "ada",
        hasRung: true,
        isPrefab: true,
    });
    spawnTestLantern(first.world, {
        position: [200, 0, 200],
        planter: "cy",
        hasRung: false,
        isPrefab: true,
    });
    const next = await openWorld(first.leave());
    stepSeconds(next, 0.1);
    const byPlanter = Object.fromEntries(
        next.world
            .query(LanternTrait)
            .map((each) => [
                each.get(LanternTrait)?.planter,
                readTestGroup(each).get(GroupTrait)?.hasRung,
            ]),
    );
    expect(byPlanter).toEqual({ ada: true, cy: false });
    //  The gate as the ring reads it, for a ringer with no bag.
    const gated = Object.fromEntries(
        next.world.query(LanternTrait).map((each) => {
            const group = readTestGroup(each).get(GroupTrait);
            if (!group) throw new Error("A lantern came back with no group.");
            return [each.get(LanternTrait)?.planter, isBellGated(group, each)];
        }),
    );
    expect(gated).toEqual({ ada: false, cy: true });
});

it("refuses a group that comes back with a harder night held at a difficulty, or a level, the game does not have, or under a key its lookup never reads, or in no plain record", async () => {
    const strays: unknown[] = [
        { 4: "nightmare" },
        { 13: NightDifficulty.Hard },
        { 1: NightDifficulty.Hard },
        //  Keys the difficulties' lookup by "4" would never read.
        { "04": NightDifficulty.Hard },
        { "4e0": NightDifficulty.Hard },
        [],
        //  No record at all, and a map whose entries no lookup by key
        //  reads.
        null,
        new Map([["4", NightDifficulty.Hard]]),
    ];
    for (const heldDifficulties of strays) {
        const first = await openWorld();
        const lantern = spawnTestLantern(first.world, {
            level: 4 as LanternLevel,
            planter: "ada",
            isPrefab: true,
        });
        const group = readTestGroup(lantern);
        setTrait(requireAuthority(first.world), group, GroupTrait, {
            ...group.get(GroupTrait)!,
            members: ["ada"],
            sparks: [],
            heldDifficulties: heldDifficulties as Record<
                string,
                NightDifficulty
            >,
        });
        await expect(
            (async () => {
                const next = await openWorld(first.leave());
                stepSeconds(next, 0.1);
            })(),
        ).rejects.toThrow(/held a night/);
    }
});

it("refuses a group that comes back with a day's hold or a rest at no finite second", async () => {
    for (const mark of [
        "riseHeldAtSeconds",
        "replayHeldAtSeconds",
        "restEndsAtSeconds",
    ] as const)
        for (const value of [Infinity, Number.NaN]) {
            const first = await openWorld();
            const lantern = spawnTestLantern(first.world, {
                level: 4 as LanternLevel,
                planter: "ada",
                isPrefab: true,
            });
            const group = readTestGroup(lantern);
            setTrait(requireAuthority(first.world), group, GroupTrait, {
                ...group.get(GroupTrait)!,
                members: ["ada"],
                sparks: [],
                [mark]: value,
            });
            await expect(
                (async () => {
                    const next = await openWorld(first.leave());
                    stepSeconds(next, 0.1);
                })(),
            ).rejects.toThrow(/no finite second/);
        }
});

it("drops a version-1 roster's take-back second, keeping the player it waits for", () => {
    const migrate = groupRosterSave.migrations?.[2];
    expect(migrate).toBeDefined();
    expect(
        migrate!({
            formerPlayer: "cy",
            undoUntilSeconds: start + 3 * day,
            revision: 4,
        }),
    ).toEqual({ formerPlayer: "cy", revision: 4 });
});

it("drops a lantern's kind, place and dark cause, so one saved as an outpost loads as a lantern of its group", () => {
    const migrate = lanternSave.migrations?.[6];
    expect(migrate).toBeDefined();
    const kept = {
        group: null,
        emptyAtSeconds: start,
        pausedAtSeconds: -1,
        planter: "cy",
    };
    expect(
        migrate!({ ...kept, kind: "home", place: "none", darkCause: "tank" }),
    ).toEqual(kept);
    expect(
        migrate!({
            ...kept,
            kind: "outpost",
            place: "line",
            darkCause: "put-out",
        }),
    ).toEqual(kept);
});

it("drops an outpost's planting and put-out from a version-4 roster's log, keeping every other entry", () => {
    const migrate = groupRosterSave.migrations?.[5];
    expect(migrate).toBeDefined();
    const joined = { atSeconds: start, kind: "joined", player: "cy", by: "cy" };
    const planted = { ...joined, kind: "home-planted" };
    expect(
        migrate!({
            revision: 4,
            log: [
                joined,
                { ...joined, kind: "outpost-planted" },
                planted,
                { ...joined, kind: "outpost-put-out" },
            ],
        }),
    ).toEqual({ revision: 4, log: [joined, planted] });
});
