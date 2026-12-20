// @vitest-environment node
import { Material } from "../../src/gathering/kinds";
import { restSeconds } from "../../src/night/rest";
import { afterEach, expect } from "vitest";
import { Vector3 } from "three";
import {
    addOrSetTrait,
    CommandStatus,
    createHeadlessGame,
    createQuery,
    defineGame,
    HealthTrait,
    readPlayerId,
    requireAuthority,
    sendCommand,
    spawn,
    stepSeconds,
    type Entity,
    type HeadlessGame,
} from "@spawnite/engine/core";
import {
    building,
    BuildRefusal,
    demolishPiece,
} from "@spawnite/engine/building";
import { HomeRefusal, homeRefusalLines } from "../../src/home/rules";
import { LootTrait } from "@spawnite/engine/inventory";
import { setChestStacks } from "../../src/home/chest";
import { LanternTrait, type LanternLevel } from "../../src/lantern/lantern";
import {
    addPlayer,
    removePlayer,
    spawnBareCharacter,
    setTraitForTest,
    it,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
    type CreateTestWorldResult,
    type WritableEntity,
} from "@spawnite/engine/testing";
import { openWorldRecord } from "../world/worldRecord";
import { game } from "../../src/game";
import { oweNightHelp, readPlayerCounts } from "../../src/board/playerCounts";
import { readWallAnchor } from "../../src/home/layout";
import { Facing, HomePiece } from "../../src/home/pieces";
import { chestSlots } from "../../src/home/traits";
import {
    readDroppedLevels,
    readMaterials,
    readOwed,
    sumMaterials,
} from "../../src/night/materials";
import { readPurse } from "../../src/gathering/purse";
import type { Materials } from "../../src/gathering/kinds";
import { readCalledNight } from "../../src/lantern/rise";
import { Spark } from "../../src/lantern/sparks";
import {
    keepNightPays,
    NightFindsTrait,
    NightPayTrait,
} from "../../src/night/pay";
import { GroupTrait } from "../../src/group/group";
import { NightDifficulty } from "../../src/night/difficulty";
import { BoardColumn } from "../../src/board/rules";
import { BoardTallyTrait } from "../../src/board/tally";
import { NightResultTrait } from "../../src/night/result";
import { BoardRankingTrait } from "../../src/board/traits";
import { readLanternGroup, readLanternLights } from "../../src/night/lanterns";
import {
    NightOutcome,
    NightRecordTrait,
    NightRole,
    copyNightRecord,
} from "../../src/night/record";
import {
    ledgerSave,
    NightLedgerTrait,
    settleNights,
    settleOwed,
    settleRestarts,
} from "../../src/night/settlement";
import {
    callSiege,
    endSiege,
    readLostLanterns,
    SealedRosterTrait,
    SiegeRosterTrait,
    ownNight,
    SiegeStage,
    SiegeTrait,
    type SiegeEndStage,
} from "../../src/night/siege";
import {
    at,
    baseLevel,
    blockCell,
    makeSite,
    mustPlace,
    setLevel,
    start,
    type Site,
} from "../home/site";
import {
    readTestGroup,
    setTestGroup,
    spawnTestLantern,
} from "../group/fixtures";
import { giveMaterials } from "./saveFixture";

//  A night's settlement on the home's building site: what it pays and to
//  whom at each end it meets. Then the world's record of a night in
//  flight, which the next room settles as a retreat.

/** A one-room home with a chest on its roof: a floor, a wall on its west
 *  edge, a roof on the wall, and a torch and a chest on the roof. */
async function buildHome(made: Site) {
    const floor = await mustPlace(made, HomePiece.Floor, blockCell(0, 0));
    const west = readWallAnchor(2, false, 76, 74, baseLevel);
    const wall = await mustPlace(made, HomePiece.Wall, west.cell, {
        quarterTurns: west.quarterTurns,
    });
    const roof = await mustPlace(made, HomePiece.Floor, blockCell(0, 0, 6));
    const torch = await mustPlace(made, HomePiece.Torch, at(77, 6, 75));
    const chest = await mustPlace(made, HomePiece.Chest, at(76, 6, 74));
    const stacks = new Array(chestSlots).fill(null);
    stacks[3] = { item: "sulfur", count: 7 };
    //  Once the chest's storage stands, as a keeper's window fills it.
    made.step();
    setChestStacks(requireAuthority(made.world), chest, stacks);
    return { floor, wall, roof, torch, chest };
}

/** A siege at the site's lantern, its first wave under way, with Ada
 *  its list, staked by `staker`'s id, or by nobody. */
function startSiege(made: Site, staker = "") {
    const siege = runAuthoritativeSystemForTest(made, (step) => {
        const [lantern] = readLanternLights(step.world);
        return callSiege(step, lantern, {
            night: 1,
            level: lantern.level + 1,
            stake: {},
            staker: "fixture",
            //  The site's keeper stands in the circle as the bell rings.
            list: [
                { account: readPlayerId(made.player), role: NightRole.Member },
            ],
        });
    });
    if (!siege) throw new Error("No siege.");
    const record = siege.get(SiegeTrait)!;
    setTraitForTest(siege as WritableEntity, SiegeTrait, {
        ...record,
        stage: SiegeStage.Wave,
        wave: 1,
        waves: 3,
    });
    setTraitForTest(siege as WritableEntity, NightRecordTrait, {
        ...copyNightRecord(siege.get(NightRecordTrait)!),
        staker,
    });
    return siege;
}

/** Writes `accounts` as `siege`'s list, as its bell fixes it: each a
 *  member of the lantern's group, a helper outside it, and every one a
 *  member where the group has none. */
function listAs(siege: Entity, accounts: string[]) {
    const sealedRoster = siege.get(SiegeTrait)?.sealedRoster;
    if (!sealedRoster) throw new Error("The siege has no sealed roster.");
    setTraitForTest(sealedRoster as WritableEntity, SealedRosterTrait, {
        accounts,
    });
    const lantern = siege.get(SiegeTrait)?.lantern;
    setTraitForTest(siege as WritableEntity, NightRecordTrait, {
        ...copyNightRecord(siege.get(NightRecordTrait)!),
        list: readRoles(lantern ? readLanternGroup(lantern) : [], accounts),
    });
}

/** `accounts` with their roles on a night of a home of `group`. */
const readRoles = (group: readonly string[], accounts: readonly string[]) =>
    accounts.map((account) => ({
        account,
        role:
            group.length === 0 || group.includes(account)
                ? NightRole.Member
                : NightRole.Helper,
    }));

/** Ends `siege` at `stage` and settles it. */
function endAndSettle(made: Site, siege: Entity, stage: SiegeEndStage) {
    runAuthoritativeSystemForTest(made, (step) => {
        endSiege(step, siege, stage);
        settleNights(step, readLanternLights(step.world));
    });
}

/** An hour in seconds. */
const hour = 3_600;

/** Holds a siege at the site's lantern with `accounts` its list, and
 *  settles it. */
function holdWith(made: Site, accounts: string[]) {
    const siege = startSiege(made);
    listAs(siege, accounts);
    endAndSettle(made, siege, SiegeStage.Held);
}

/** Holds the night of the site's lantern at `level`, the night to the
 *  level above, `hours` after the site's start, with Ada its one active
 *  defender. */
function holdNightFrom(made: Site, level: LanternLevel, hours: number) {
    setUnixSeconds(made.world, start + hours * hour);
    setLevel(made, level);
    holdWith(made, [readPlayerId(made.player)]);
}

it("pays a defender a level's drop the first time they hold a night of that level, and never again for it", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const before = readPaidTo(made, made.player);
    const gained = () => {
        const after = readPaidTo(made, made.player);
        return (after.ember ?? 0) - (before.ember ?? 0);
    };
    //  The night to 3 drops 5 embers and the night to 4 7, each hold beside
    //  its authored pot: 41 to 3, 45 to 4.
    holdNightFrom(made, 2, 0);
    expect(gained()).toBe(5 + 41);
    //  All of it in the purse, none in the bag.
    expect(readPurse(made.player)).toBe(gained());
    //  The same level again, an hour or a day on: its pot and no drop
    //  (B-01, M-40).
    holdNightFrom(made, 2, 1);
    holdNightFrom(made, 2, 30);
    expect(gained()).toBe(5 + 3 * 41);
    holdNightFrom(made, 3, 31);
    expect(gained()).toBe(5 + 7 + 3 * 41 + 45);
    expect(readDroppedLevels(made.player)).toEqual([3, 4]);
    expect(made.world.get(NightLedgerTrait)?.drops).toEqual({});
    //  Each paid drop's find is noted on its night's siege, and a repeat
    //  of a level paid before notes none.
    const ada = readPlayerId(made.player);
    const finds = made.world
        .query(NightFindsTrait)
        .map((siege) => siege.get(NightFindsTrait)?.byAccount[ada]);
    expect(finds).toHaveLength(2);
    expect(finds).toEqual(expect.arrayContaining([{ ember: 5 }, { ember: 7 }]));
});

it("carries a paid find on its night's pay to the account's page, on a new seat and for a member paid on return, and none for a level paid before", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const ada = readPlayerId(made.player);
    holdNightFrom(made, 2, 0);
    //  The same level again: its drop paid before, so no find.
    holdNightFrom(made, 2, 1);
    //  Ben, of Ada's group, away for the night to 4, its drop owed.
    setTestGroup(made.world, made.lantern, { members: [ada, "ben"] });
    holdWith(made, ["ben"]);
    const findsOf = (player: Entity) => {
        runAuthoritativeSystemForTest(made, (step) => {
            settleOwed(step);
            keepNightPays(step);
        });
        return (player.get(NightPayTrait)?.nights ?? [])
            .map((pay) => pay.find)
            .filter(Boolean);
    };
    expect(findsOf(made.player)).toEqual([{ ember: 5 }]);
    expect(made.player.get(NightPayTrait)?.nights).toHaveLength(2);
    //  Ada on a new seat in the same room, while the result stands.
    const seat = addPlayer(made.world, { name: "ada", account: ada });
    expect(findsOf(seat)).toEqual([{ ember: 5 }]);
    //  Ben back: his owed drop pays, and his page reads it on the pay.
    const ben = addPlayer(made.world, { name: "ben", account: "ben" });
    expect(findsOf(ben)).toEqual([{ ember: 7 }]);
});

it("keeps an owed drop's night through a world restart, and notes no find for a drop paid after its result stopped standing", async () => {
    const first = await openWorld({});
    addOrSetTrait(
        requireAuthority(first.world),
        first.world,
        NightLedgerTrait,
        {
            owed: {},
            nights: [],
            drops: {
                ben: [
                    { level: 3, drop: { ember: 5 }, night: "night-3" },
                    { level: 4, drop: { ember: 7 } },
                ],
            },
        },
    );
    const next = await openWorld(first.leave());
    expect(next.world.get(NightLedgerTrait)?.drops.ben).toEqual([
        { level: 3, drop: { ember: 5 }, night: "night-3" },
        { level: 4, drop: { ember: 7 } },
    ]);
    const ben = addPlayer(next.world, { name: "Ben", account: "ben" });
    runAuthoritativeSystemForTest(next.made, (step) => settleOwed(step));
    //  Both levels paid, and no siege of night-3 stands to note it on.
    expect(readDroppedLevels(ben)).toEqual([3, 4]);
    expect(next.world.query(NightFindsTrait)).toHaveLength(0);
});

it("owes a defender away each held night's drop with its level, and on return pays each level they have not had once", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const ada = readPlayerId(made.player);
    holdNightFrom(made, 2, 0);
    //  Ben is of Ada's group: a helper is owed no level's drop.
    setTestGroup(made.world, made.lantern, { members: [ada, "ben"] });
    holdWith(made, ["ben"]);
    //  Owed with its level: only Ben's record, on return, says whether
    //  the level paid him before.
    const drops = made.world.get(NightLedgerTrait)?.drops.ben ?? [];
    expect(drops).toEqual([
        { level: 4, drop: { ember: 7 }, night: expect.any(String) },
    ]);
    setTraitForTest(made.world, NightLedgerTrait, {
        ...structuredClone(made.world.get(NightLedgerTrait)!),
        drops: {
            ben: drops,
            [ada]: [
                { level: 5, drop: { sulfur: 50 } },
                { level: 3, drop: { sulfur: 6 } },
                { level: 5, drop: { sulfur: 50 } },
                { level: 0, drop: { sulfur: 2 } },
            ],
        },
    });
    const sulfur = () => readMaterials(made.world, made.player).sulfur ?? 0;
    const before = sulfur();
    runAuthoritativeSystemForTest(made, (step) => settleOwed(step));
    //  Level 3 paid her at the first hold; level 5 pays once; a drop no
    //  level names pays whole.
    expect(sulfur()).toBe(before + 50 + 2);
    expect(readDroppedLevels(made.player)).toEqual([3, 5]);
    expect(made.world.get(NightLedgerTrait)?.drops).toEqual({
        ben: drops,
    });
});

it("pays a defender back in the room an older owed drop beside the night's own", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const ada = readPlayerId(made.player);
    addOrSetTrait(requireAuthority(made.world), made.world, NightLedgerTrait, {
        owed: {},
        nights: [],
        drops: { [ada]: [{ level: 5, drop: { sulfur: 2 } }] },
    });
    const before = readPaidTo(made, made.player);
    holdWith(made, [ada]);
    //  In the bag or owed where the night's pot filled it.
    const after = readPaidTo(made, made.player);
    //  The 2 sulfur owed for level 5, then tonight's level-12 drop.
    expect((after.sulfur ?? 0) - (before.sulfur ?? 0)).toBe(2);
    expect((after.heartwood ?? 0) - (before.heartwood ?? 0)).toBe(32);
    expect(readDroppedLevels(made.player)).toEqual([5, 12]);
    expect(made.world.get(NightLedgerTrait)?.drops).toEqual({});
});

//  The rise's ends (Q8, M-36, M-39): a night Ada's bell calls at the
//  site's level-3 lantern, its third and last wave fought, a pot of 10.

/** Rings the site's bell as Ada, as the bell's order calls the night,
 *  with `active`'s accounts its list, and stands it at its last wave with
 *  its kills' pot at 10, `active` each defender's last wave struck. */
function ringAsAda(
    made: Site,
    active: Record<string, number>,
    difficulty = NightDifficulty.Standard,
) {
    const siege = runAuthoritativeSystemForTest(made, (step) => {
        const [lantern] = readLanternLights(step.world);
        const called =
            difficulty === NightDifficulty.Standard
                ? readCalledNight(
                      lantern,
                      readMaterials(step.world, made.player),
                  )
                : { level: lantern.level, stake: {} };
        return callSiege(step, lantern, {
            night: 1,
            level: called.level,
            stake: called.stake,
            staker: made.player,
            list: readRoles(
                readLanternGroup(lantern.entity),
                Object.keys(active),
            ),
            difficulty,
        });
    });
    if (!siege) throw new Error("No siege.");
    setTraitForTest(siege as WritableEntity, SiegeTrait, {
        ...siege.get(SiegeTrait)!,
        stage: SiegeStage.Wave,
        wave: 3,
        waves: 3,
    });
    setTraitForTest(siege as WritableEntity, SiegeRosterTrait, {
        activity: Object.fromEntries(
            //  Active in every wave up to its last.
            Object.entries(active).map(([account, wave]) => [
                account,
                { wave, waves: (1 << wave) - 1 },
            ]),
        ),
    });
    return siege;
}

/** The site at level 3, Ada holding the rise to 4's 45 ember and 96
 *  sulfur and the group a band-1 spark, or none. */
function makeRiseSite(
    createTestWorld: Parameters<typeof makeSite>[0],
    sparks: Spark[] = [Spark.BandOne],
) {
    const made = makeSite(createTestWorld, {
        level: 3,
        materials: {},
    });
    giveMaterials(made.world, made.player, { ember: 45, sulfur: 96, ore: 40 });
    setTestGroup(made.world, made.lantern, { sparks });
    return made;
}

const readGroupRecord = (made: Site) =>
    readTestGroup(made.lantern).get(GroupTrait);

it("spends a held rise's stake and spark, raises the level, and pays the pot and the level's drop", async ({
    createTestWorld,
}) => {
    const made = makeRiseSite(createTestWorld);
    const ada = readPlayerId(made.player);
    const siege = ringAsAda(made, { [ada]: 3 });
    //  The bell took the stake as it called the rise.
    expect(siege.get(NightRecordTrait)?.stake).toEqual({
        ember: 45,
        sulfur: 96,
    });
    expect(readMaterials(made.world, made.player)).toMatchObject({
        ember: 0,
        sulfur: 0,
    });
    endAndSettle(made, siege, SiegeStage.Held);
    expect(readGroupRecord(made)).toMatchObject({
        level: 4,
        sparks: [],
        riseHeldAtSeconds: expect.closeTo(start, 0),
        replayHeldAtSeconds: -1,
    });
    //  Nothing of the stake back: the night to 4's authored pot of 45,
    //  though its kills filled 10, and level 4's drop of 7.
    expect(readMaterials(made.world, made.player)).toMatchObject({
        ember: 45 + 7,
        ore: 40,
    });
});

it("keeps a tenth of a lost night's stake, rounded up, gives the rest and the spark back, and loses the pot", async ({
    createTestWorld,
}) => {
    const made = makeRiseSite(createTestWorld);
    const siege = ringAsAda(made, { [readPlayerId(made.player)]: 3 });
    endAndSettle(made, siege, SiegeStage.Lost);
    expect(readGroupRecord(made)).toMatchObject({
        level: 3,
        sparks: [Spark.BandOne],
        //  A lost night uses up neither the day's rise nor its replay,
        //  and the night to level 4 rests the bell 5 minutes from its end.
        riseHeldAtSeconds: -1,
        replayHeldAtSeconds: -1,
        restEndsAtSeconds: expect.closeTo(start + restSeconds, 0),
    });
    //  5 of the 45 ember kept, and 10 of the 96 sulfur.
    expect(readMaterials(made.world, made.player)).toMatchObject({
        ember: 40,
        sulfur: 86,
        ore: 40,
    });
});

it("pays every member on a party's list the authored pot a solo wins, each a pot of their own", async ({
    createTestWorld,
}) => {
    const made = makeRiseSite(createTestWorld);
    const ada = readPlayerId(made.player);
    setTestGroup(made.world, made.lantern, { members: [ada, "ben"] });
    //  A list of two: 45 to each, as to a solo, where the
    //  base split one pot between the hosts on full pay.
    const siege = ringAsAda(made, { [ada]: 3, ben: 3 });
    expect(siege.get(NightRecordTrait)?.pot).toBe(45);
    endAndSettle(made, siege, SiegeStage.Held);
    expect(readMaterials(made.world, made.player)).toMatchObject({
        ember: 45 + 7,
    });
    expect(made.world.get(NightLedgerTrait)?.owed.ben).toEqual({
        ember: 45,
    });
});

it("pays an idle member and one offline at the hold the whole pot, the offline one's owed to the account", async ({
    createTestWorld,
}) => {
    const made = makeRiseSite(createTestWorld);
    const ada = readPlayerId(made.player);
    setTestGroup(made.world, made.lantern, { members: [ada, "ben", "cy"] });
    const ben = joinBen(made);
    //  Ada alone struck. Ben stood idle the whole night, and Cy left the
    //  room before its end.
    const siege = ringAsAda(made, { [ada]: 3, ben: 0, cy: 0 });
    const pot = 45;
    endAndSettle(made, siege, SiegeStage.Held);
    expect(readPaidTo(made, ben).ember).toBe(pot + 7);
    expect(made.world.get(NightLedgerTrait)?.owed.cy).toEqual({ ember: pot });
});

it("raises a held rise and pays the list whole though no member struck in its last wave, its helper a quarter", async ({
    createTestWorld,
}) => {
    const made = makeRiseSite(createTestWorld);
    const ada = readPlayerId(made.player);
    const ben = joinBen(made);
    //  Ada last struck in wave 2; Ben, a helper outside the group, held
    //  the last wave. The base settled it as a replay.
    const siege = ringAsAda(made, { [ada]: 2, ben: 3 });
    const pot = 45;
    endAndSettle(made, siege, SiegeStage.Held);
    expect(readGroupRecord(made)).toMatchObject({
        level: 4,
        sparks: [],
        riseHeldAtSeconds: expect.closeTo(start, 0),
    });
    expect(readMaterials(made.world, made.player)).toMatchObject({
        ember: pot + 7,
        sulfur: 0,
    });
    expect(readPaidTo(made, ben).ember).toBe(Math.floor(pot / 4));
});

it("opens extreme on a hard replay held, whoever on its list struck in its last wave", async ({
    createTestWorld,
}) => {
    const made = makeRiseSite(createTestWorld, []);
    const ada = readPlayerId(made.player);
    const siege = ringAsAda(made, { [ada]: 2, ben: 3 }, NightDifficulty.Hard);
    endAndSettle(made, siege, SiegeStage.Held);
    const group = readGroupRecord(made);
    expect(group?.heldDifficulties).toEqual({ 3: NightDifficulty.Hard });
    expect(group?.replayHeldAtSeconds).toBeCloseTo(start, 0);
});

it("counts a held night once for its listed helper", ({ createTestWorld }) => {
    const made = makeRiseSite(createTestWorld);
    const ada = readPlayerId(made.player);
    const ben = joinBen(made);
    const siege = ringAsAda(made, { [ada]: 3, [readPlayerId(ben)]: 3 });
    endAndSettle(made, siege, SiegeStage.Held);
    made.step();
    expect(readPlayerCounts(ben).nightsHelped).toBe(1);
    expect(readPlayerCounts(made.player).nightsHelped).toBe(0);
});

it("settles the stalled night's backstop as an interruption: the stake back whole, no pot, no rise, no spark spent and no result", async ({
    createTestWorld,
}) => {
    const made = makeRiseSite(createTestWorld);
    const ada = readPlayerId(made.player);
    const ben = joinBen(made);
    const siege = ringAsAda(made, { [ada]: 3, ben: 3 });
    endAndSettle(made, siege, SiegeStage.Retreat);
    expect(siege.get(NightRecordTrait)?.outcome).toBe(NightOutcome.Interrupted);
    //  An unfinished night shows no plate, so it writes no result.
    expect(siege.get(SiegeTrait)?.sealedRoster?.has(NightResultTrait)).toBe(
        false,
    );
    expect(readGroupRecord(made)).toMatchObject({
        level: 3,
        sparks: [Spark.BandOne],
        riseHeldAtSeconds: -1,
    });
    expect(readMaterials(made.world, made.player)).toMatchObject({
        ember: 45,
        sulfur: 96,
    });
    expect(readPaidTo(made, ben).ember ?? 0).toBe(0);
});

it("calls a repeat night with no spark, which stakes nothing, pays half the pot and raises no level", async ({
    createTestWorld,
}) => {
    const made = makeRiseSite(createTestWorld, []);
    const siege = ringAsAda(made, { [readPlayerId(made.player)]: 3 });
    expect(siege.get(SiegeTrait)?.level).toBe(3);
    expect(siege.get(NightRecordTrait)?.stake).toEqual({});
    endAndSettle(made, siege, SiegeStage.Held);
    expect(readGroupRecord(made)).toMatchObject({
        level: 3,
        heldNights: 1,
        replayHeldAtSeconds: expect.closeTo(start, 0),
        riseHeldAtSeconds: -1,
    });
    //  Half the night to 3's authored 41, and level 3's first drop of 5.
    expect(readMaterials(made.world, made.player)).toMatchObject({
        ember: 45 + 20 + 5,
        sulfur: 96,
    });
});

it("pays a hard replay half its pot, and opens extreme on the night by noting it held at hard", async ({
    createTestWorld,
}) => {
    const made = makeRiseSite(createTestWorld, []);
    const siege = ringAsAda(
        made,
        { [readPlayerId(made.player)]: 3 },
        NightDifficulty.Hard,
    );
    expect(siege.get(SiegeTrait)).toMatchObject({
        level: 3,
        difficulty: NightDifficulty.Hard,
    });
    //  A hold pays half the authored hard pot of 53.
    endAndSettle(made, siege, SiegeStage.Held);
    expect(readGroupRecord(made)).toMatchObject({
        level: 3,
        heldDifficulties: { 3: NightDifficulty.Hard },
        replayHeldAtSeconds: expect.closeTo(start, 0),
    });
    expect(readMaterials(made.world, made.player)).toMatchObject({
        ember: 45 + 26 + 5,
    });
});

/** Ben, a helper outside the site's group, in the room beside Ada. */
function joinBen(made: Site) {
    const character = spawnBareCharacter(made.world, {
        position: new Vector3(78, 0, 78),
        facing: 0,
        health: HealthTrait.schema,
    });
    return addPlayer(made.world, {
        name: "ben",
        account: "ben",
        controlled: character,
    });
}

/** What `player` was paid: the purse and the bag, and what it owes the player. */
const readPaidTo = (made: Site, player: Entity) =>
    sumMaterials(readMaterials(made.world, player), readOwed(player));

it("pays a helper a quarter of the pot in embers on every night helped, twice in one day, never from a member's pot", async ({
    createTestWorld,
}) => {
    const made = makeRiseSite(createTestWorld, []);
    const ada = readPlayerId(made.player);
    const ben = joinBen(made);
    //  Two replays of the night to 3, an hour apart: half its authored pot
    //  for a list of two, 41 halved, to Ada each, and a quarter
    //  of that to Ben each, where the base paid a helper gather materials
    //  at most three times a day.
    const paid = Math.floor(41 / 2);
    for (const hours of [0, 1]) {
        setUnixSeconds(made.world, start + hours * hour);
        endAndSettle(
            made,
            ringAsAda(made, { [ada]: 3, ben: 3 }),
            SiegeStage.Held,
        );
    }
    expect(readPaidTo(made, ben).ember).toBe(2 * Math.floor(paid / 4));
    expect(readPaidTo(made, made.player).ember).toBe(45 + 2 * paid + 5);
});

it("owes a helper offline at the hold the quarter, paid at the next sign-in once, and pays a helper on a lost night nothing", async ({
    createTestWorld,
}) => {
    const made = makeRiseSite(createTestWorld);
    const ada = readPlayerId(made.player);
    const ben = joinBen(made);
    const siege = ringAsAda(made, { [ada]: 3, ben: 3 });
    removePlayer(made.world, ben);
    endAndSettle(made, siege, SiegeStage.Held);
    const quarter = Math.floor(45 / 4);
    expect(made.world.get(NightLedgerTrait)?.owed.ben).toEqual({
        ember: quarter,
    });
    expect(made.world.get(NightLedgerTrait)?.drops.ben).toBeUndefined();
    //  Back in the room: paid once, and the ledger forgets it.
    const back = joinBen(made);
    runAuthoritativeSystemForTest(made, (step) => settleOwed(step));
    runAuthoritativeSystemForTest(made, (step) => settleOwed(step));
    expect(readPaidTo(made, back).ember).toBe(quarter);
    expect(made.world.get(NightLedgerTrait)?.owed.ben).toBeUndefined();

    const lost = makeRiseSite(createTestWorld);
    const dee = joinBen(lost);
    const night = ringAsAda(lost, { [readPlayerId(lost.player)]: 3, ben: 3 });
    endAndSettle(lost, night, SiegeStage.Lost);
    expect(readPaidTo(lost, dee).ember ?? 0).toBe(0);
});

//  A night in flight in the world's own record: one session reads it, and
//  the next world loads it and settles it as a retreat, as a restart does.

const worldGame = defineGame({
    name: "night-world",
    start: "valley",
    plugins: game.plugins,
    worlds: true,
});

const headless: HeadlessGame[] = [];
afterEach(() => {
    for (const each of headless.splice(0)) each.world.destroy();
});

/** A world of the game with the world's record `world` loaded, and a read
 *  of that record as a checkpoint takes it. */
async function openWorld(world: unknown = {}) {
    const room = await createHeadlessGame({
        scene: () => undefined,
        game: worldGame,
    });
    headless.push(room);
    const record = openWorldRecord(room.world, world, {
        game: worldGame,
        account: "cal",
    });
    const leave = () => record.read();
    const made: CreateTestWorldResult = {
        world: room.world,
        step: () => stepSeconds(room, 1 / 60),
    };
    return { ...room, leave, made };
}

it("keeps an absent helper's credit through a world restart and pays it once", async () => {
    const first = await openWorld({});
    for (const account of ["ben", "ben", "cal"])
        runAuthoritativeSystemForTest(first.made, (step) =>
            oweNightHelp(step, account),
        );

    const next = await openWorld(first.leave());
    const ben = addPlayer(next.world, { name: "Ben", account: "ben" });
    const dee = addPlayer(next.world, { name: "Dee", account: "dee" });
    runAuthoritativeSystemForTest(next.made, (step) => settleOwed(step));
    runAuthoritativeSystemForTest(next.made, (step) => settleOwed(step));
    expect(readPlayerCounts(ben).nightsHelped).toBe(2);
    expect(readPlayerCounts(dee).nightsHelped).toBe(0);

    const again = await openWorld(next.leave());
    const cal = addPlayer(again.world, { name: "Cal", account: "cal" });
    const paid = addPlayer(again.world, { name: "Ben", account: "ben" });
    runAuthoritativeSystemForTest(again.made, (step) => settleOwed(step));
    expect(readPlayerCounts(cal).nightsHelped).toBe(1);
    expect(readPlayerCounts(paid).nightsHelped).toBe(0);
});

/** A wall a night took down, as a version-8 record kept it. */
const fallenWall = {
    piece: HomePiece.Wall,
    x: 76,
    y: 0,
    z: 74,
    quarterTurns: 1,
    variant: Facing.Wood,
    placedBy: "ada",
    health: 100,
    stacks: null,
};

/** What Ada staked on the night `spawnNight` stands. */
const adaStake: Materials = { ember: 4, [Material.Wood]: 10 };

/** Ada and Ben, members of the home, and Cy, its helper. */
const nightList = [
    { account: "ada", role: NightRole.Member },
    { account: "ben", role: NightRole.Member },
    { account: "cy", role: NightRole.Helper },
];

/** A siege of night 7 at the lantern ranking at `x`, `z`, at `stage`,
 *  its record a rise to 3 with a pot of 41 for its list. */
function spawnNight(
    world: CreateTestWorldResult["world"],
    x: number,
    z: number,
    stage: SiegeStage,
    {
        difficulty = NightDifficulty.Standard,
        night = 7,
        staker = "ada",
        stake = adaStake,
        //  A lost night here is settled, and its record says so.
        outcome = stage === SiegeStage.Lost
            ? NightOutcome.Lost
            : NightOutcome.Running,
        lantern = null as Entity | null,
        isRise = true,
        level = 3,
    } = {},
) {
    const sealedRoster = spawn(requireAuthority(world), {
        traits: [
            SealedRosterTrait({
                accounts: nightList.map(({ account }) => account),
            }),
        ],
    });
    return spawn(requireAuthority(world), {
        position: [x, 0, z],
        traits: [
            SiegeTrait({
                lantern,
                night,
                level,
                stage,
                wave: 3,
                waves: 4,
                difficulty,
                isSettled: stage === SiegeStage.Lost,
                sealedRoster,
            }),
            SiegeRosterTrait({
                activity: { ben: { wave: 2, waves: 3 } },
            }),
            NightRecordTrait({
                id: `night-${x}`,
                isRise,
                pot: 41,
                list: nightList,
                staker,
                stake,
                outcome,
            }),
        ],
    });
}

/** Lit lanterns at each of `places`, as the world's own record brings them
 *  back. */
function plantLanterns(
    world: CreateTestWorldResult["world"],
    places: readonly (readonly [number, number])[],
) {
    for (const [x, z] of places)
        spawnTestLantern(world, {
            position: [x, 0, z],
            level: 2,
            emptyAtSeconds: 4_000_000_000,
            planter: "ada",
            bellNight: 7,
        });
}

it("settles a night in flight at a restart as an interruption: the stake back, owed till the staker is back, and no pot", async () => {
    const first = await openWorld();
    spawnNight(first.world, 5, 5, SiegeStage.Wave);
    const next = await openWorld(first.leave());
    const [kept] = next.world.get(NightLedgerTrait)?.nights ?? [];
    expect(kept).toMatchObject({
        night: 7,
        x: 5,
        z: 5,
        outcome: NightOutcome.Running,
        isSettled: false,
        list: nightList,
    });
    runAuthoritativeSystemForTest(next.made, (step) =>
        settleRestarts(step, { number: 8, isNight: false }, []),
    );
    const ledger = next.world.get(NightLedgerTrait);
    expect(ledger?.nights).toEqual([]);
    //  The base paid half the kills' pot to the active defender.
    expect(ledger?.owed).toEqual({ ada: { ember: 4, [Material.Wood]: 10 } });
    //  Settled once: the next record keeps what is owed, and no night.
    const after = await openWorld(next.leave());
    expect(after.world.get(NightLedgerTrait)).toMatchObject({
        owed: { ada: { ember: 4, [Material.Wood]: 10 } },
        nights: [],
    });
});

it("saves a night that ended after the step's settlement as it ended: a restart keeps a tenth of the lost stake, once", async () => {
    const first = await openWorld();
    const siege = spawnNight(first.world, 5, 5, SiegeStage.Wave);
    //  A runner drains the last flame after the settlement ran this step.
    runAuthoritativeSystemForTest(first.made, (step) =>
        endSiege(step, siege, SiegeStage.Lost),
    );
    const next = await openWorld(first.leave());
    expect(next.world.get(NightLedgerTrait)?.nights).toMatchObject([
        { night: 7, outcome: NightOutcome.Lost, isSettled: false },
    ]);
    runAuthoritativeSystemForTest(next.made, (step) =>
        settleRestarts(step, { number: 8, isNight: false }, []),
    );
    const ledger = next.world.get(NightLedgerTrait);
    expect(ledger?.owed).toEqual({ ada: { ember: 3, [Material.Wood]: 9 } });
    expect(ledger?.nights).toEqual([]);
});

it("settles a hard replay in flight at a restart as an interruption, and leaves its group's held difficulties and day's holds as they were", async () => {
    const first = await openWorld();
    //  A replay stakes nothing, and its bell brought its own dusk.
    spawnNight(first.world, 5, 5, SiegeStage.Wave, {
        difficulty: NightDifficulty.Hard,
        night: ownNight,
        staker: "",
        stake: {},
        isRise: false,
        level: 2,
    });
    const next = await openWorld(first.leave());
    plantLanterns(next.world, [[5, 5]]);
    const lantern = next.world.queryFirst(createQuery(LanternTrait));
    if (!lantern) throw new Error("No lantern.");
    const holds = {
        heldDifficulties: {},
        riseHeldAtSeconds: 100,
        replayHeldAtSeconds: 200,
    };
    setTestGroup(next.world, lantern, holds);
    runAuthoritativeSystemForTest(next.made, (step) =>
        settleRestarts(
            step,
            { number: 8, isNight: false },
            readLanternLights(next.world),
        ),
    );
    expect(next.world.get(NightLedgerTrait)?.owed).toEqual({});
    const group = readTestGroup(lantern).get(GroupTrait);
    expect(group).toMatchObject(holds);
    expect(group?.heldDifficulties).toEqual({});
});

it("settles a night a restart caught in its last wave's settle as the hold its record saved, once: the rise, each member's pot and the helper's quarter", async () => {
    const first = await openWorld();
    plantLanterns(first.world, [[5, 5]]);
    first.made.step();
    const lantern = first.world.queryFirst(createQuery(LanternTrait));
    if (!lantern) throw new Error("No lantern.");
    //  Its last wave fell: still in its settle, and its record says held.
    spawnNight(first.world, 5, 5, SiegeStage.Gap, {
        outcome: NightOutcome.Held,
        lantern,
        stake: {},
    });
    const saved = first.leave();
    const next = await openWorld(saved);
    plantLanterns(next.world, [[5, 5]]);
    const settle = (made: CreateTestWorldResult, number: number) =>
        runAuthoritativeSystemForTest(made, (step) =>
            settleRestarts(
                step,
                { number, isNight: true },
                readLanternLights(step.world),
            ),
        );
    settle(next.made, 7);
    const after = next.world.queryFirst(createQuery(LanternTrait));
    expect(after && readTestGroup(after).get(GroupTrait)?.level).toBe(3);
    expect(next.world.get(NightLedgerTrait)?.owed).toEqual({
        ada: { ember: 41 },
        ben: { ember: 41 },
        cy: { ember: 10 },
    });
    expect(next.world.get(NightLedgerTrait)?.drops).toEqual({
        ada: [{ level: 3, drop: { ember: 5 }, night: "night-5" }],
        ben: [{ level: 3, drop: { ember: 5 }, night: "night-5" }],
    });
    //  Its siege stands again, held and settled, so no bell rings it
    //  twice, and a checkpoint keeps it settled: a second restart pays
    //  nothing more.
    const stood = next.world.query(SiegeTrait);
    expect(stood.map((siege) => siege.get(SiegeTrait)?.stage)).toEqual([
        SiegeStage.Held,
    ]);
    //  Each listed player in the room is sent their own part, whole on a
    //  second restart too, where the group's rise was stamped long before.
    const readPays = (
        made: CreateTestWorldResult,
        world: typeof next.world,
    ) => {
        const players = ["ada", "cy", "dee"].map((account) =>
            addPlayer(world, { name: account, account }),
        );
        runAuthoritativeSystemForTest(made, (step) => keepNightPays(step));
        return players.map((player) => player.get(NightPayTrait)?.nights ?? []);
    };
    const pays = readPays(next.made, next.world);
    expect(pays).toMatchObject([
        [
            {
                isRise: true,
                role: NightRole.Member,
                outcome: NightOutcome.Held,
                pot: 41,
            },
        ],
        [{ isRise: true, role: NightRole.Helper, pot: 10, stake: {} }],
        [],
    ]);
    const again = await openWorld(next.leave());
    plantLanterns(again.world, [[5, 5]]);
    settle(again.made, 7);
    expect(readPays(again.made, again.world)).toEqual(pays);
    expect(again.world.get(NightLedgerTrait)?.owed).toEqual(
        next.world.get(NightLedgerTrait)?.owed,
    );
});

it("settles a restart before the first wave as an interruption, once", async () => {
    const first = await openWorld();
    spawnNight(first.world, 5, 5, SiegeStage.Ready);
    const next = await openWorld(first.leave());
    runAuthoritativeSystemForTest(next.made, (step) =>
        settleRestarts(step, { number: 8, isNight: false }, []),
    );
    expect(next.world.get(NightLedgerTrait)?.owed).toEqual({
        ada: { ember: 4, [Material.Wood]: 10 },
    });
    const again = await openWorld(next.leave());
    runAuthoritativeSystemForTest(again.made, (step) =>
        settleRestarts(step, { number: 8, isNight: false }, []),
    );
    expect(again.world.get(NightLedgerTrait)?.owed).toEqual({
        ada: { ember: 4, [Material.Wood]: 10 },
    });
});

it("gives a version-1 or version-2 ledger's owed drops the level whose row drops the same, 0 where none does, once", async () => {
    const empty = {
        owed: {},
        debts: {},
        restores: [],
        retreats: [],
        ended: [],
    };
    const fresh = (await openWorld()).leave() as {
        kits?: Record<string, unknown>;
    };
    const ledgerAt = (version: number, drops: unknown) => ({
        ...fresh,
        kits: {
            ...fresh.kits,
            "night.ledger": { version, state: { ...empty, drops } },
        },
    });
    const first = await openWorld(
        ledgerAt(1, { ben: [{ day: 20_833, drop: { resin: 2 } }] }),
    );
    //  The night to level 2 drops 2 embers, as the 2 resin now count.
    const moved = [{ level: 2, drop: { ember: 2 } }];
    expect(first.world.get(NightLedgerTrait)?.drops).toEqual({ ben: moved });
    //  Written back at the version now, and read again unchanged.
    const again = await openWorld(first.leave());
    expect(again.world.get(NightLedgerTrait)?.drops).toEqual({ ben: moved });
    const second = await openWorld(
        ledgerAt(2, {
            cy: [
                { heldAtSeconds: 1_800_000_000, drop: { ember: 2, resin: 8 } },
                { heldAtSeconds: 1_800_000_000, drop: { resin: 9 } },
            ],
        }),
    );
    expect(second.world.get(NightLedgerTrait)?.drops).toEqual({
        cy: [
            { level: 4, drop: { ember: 7 } },
            { level: 0, drop: { ember: 6 } },
        ],
    });
});

/** A ledger's `state` moved from version `from` through every later step. */
function moveLedger(from: number, state: unknown) {
    let moved = state;
    for (let version = from + 1; version <= ledgerSave.version; version++) {
        const step = ledgerSave.migrations?.[version];
        if (!step) throw new Error(`No step to version ${version}.`);
        moved = step(moved);
    }
    return moved;
}

/** A fresh world's record with the ledger at `version` holding `state`. */
async function ledgerRecordAt(version: number, state: unknown) {
    const fresh = (await openWorld()).leave() as {
        kits?: Record<string, unknown>;
    };
    return {
        ...fresh,
        kits: { ...fresh.kits, "night.ledger": { version, state } },
    };
}

it("reads a version-3 ledger's night in flight as an interruption: the stake back and no pot", async () => {
    const world = await openWorld(
        await ledgerRecordAt(3, {
            owed: {},
            drops: {},
            debts: {},
            restores: [],
            retreats: [
                {
                    night: 7,
                    x: 5,
                    z: 5,
                    staker: "ada",
                    stake: { resin: 2 },
                    pot: 4,
                    wave: 4,
                    accounts: ["ada", "ben"],
                    activity: { ben: { wave: 3, stokedWave: 0 } },
                    struck: [],
                    fallen: [],
                },
            ],
            ended: [],
        }),
    );
    const [kept] = world.world.get(NightLedgerTrait)?.nights ?? [];
    //  Version 3 kept no host: each on it reads as a member.
    expect(kept).toMatchObject({
        outcome: NightOutcome.Interrupted,
        isSettled: false,
        list: [
            { account: "ada", role: NightRole.Member },
            { account: "ben", role: NightRole.Member },
        ],
        pot: 0,
    });
    runAuthoritativeSystemForTest(world.made, (step) =>
        settleRestarts(step, { number: 8, isNight: false }, []),
    );
    expect(world.world.get(NightLedgerTrait)?.owed).toEqual({
        ada: { ember: 2 },
    });
});

//  The shape the published build, the engine's v0.1.0-beta.64, wrote:
//  `ledgerSave` at version 4 in that tag's `src/night/settlement.ts`.
it("loads a world record's ledger the published build wrote, at version 4: its night in flight interrupted with its stake back, its stone gone and its resin as embers, its held night settled, and what it owed kept", async () => {
    const world = await openWorld(
        await ledgerRecordAt(4, {
            owed: { ben: { ember: 5, resin: 5, stone: 2 } },
            drops: { ben: [{ level: 2, drop: { resin: 2 } }] },
            debts: {},
            restores: [],
            retreats: [
                {
                    night: 7,
                    x: 5,
                    z: 5,
                    staker: "ada",
                    stake: { ember: 45, resin: 5, stone: 4 },
                    pot: 30,
                    wave: 2,
                    accounts: ["ada", "cy"],
                    activity: {
                        ada: { wave: 2, stokedWave: 0, waves: 3 },
                        cy: { wave: 1, stokedWave: 0, waves: 1 },
                    },
                    late: [],
                    members: ["ada"],
                    struck: [],
                    fallen: [],
                },
            ],
            ended: [{ night: 7, x: 40, z: 5, stage: SiegeStage.Held }],
        }),
    );
    expect(world.world.get(NightLedgerTrait)?.nights).toMatchObject([
        {
            night: 7,
            x: 5,
            outcome: NightOutcome.Interrupted,
            isSettled: false,
            list: [
                { account: "ada", role: NightRole.Member },
                { account: "cy", role: NightRole.Helper },
            ],
            staker: "ada",
            stake: { ember: 48 },
            deposits: [],
            sources: [],
        },
        { night: 7, x: 40, outcome: NightOutcome.Held, isSettled: true },
    ]);
    plantLanterns(world.world, [
        [5, 5],
        [40, 5],
    ]);
    runAuthoritativeSystemForTest(world.made, (step) =>
        settleRestarts(
            step,
            { number: 7, isNight: true },
            readLanternLights(step.world),
        ),
    );
    //  The stake back to Ada, no pot to anyone, and Ben's owed amounts
    //  and drop as they were, the stone gone and the resin 3 embers for 5.
    const ledger = world.world.get(NightLedgerTrait);
    expect(ledger?.owed).toEqual({ ada: { ember: 48 }, ben: { ember: 8 } });
    expect(ledger?.drops).toEqual({ ben: [{ level: 2, drop: { ember: 2 } }] });
});

it("moves a version-6 ledger to version 7: a night in flight an interrupted record with its helper, and an ended night a settled one", async () => {
    const world = await openWorld(
        await ledgerRecordAt(6, {
            owed: { ben: { ember: 3 } },
            drops: {},
            debts: {},
            restores: [],
            retreats: [
                {
                    night: 7,
                    x: 5,
                    z: 5,
                    staker: "ada",
                    stake: { ember: 2 },
                    pot: 30,
                    wave: 2,
                    accounts: ["ada", "cy"],
                    activity: {},
                    late: [],
                    members: ["ada"],
                    struck: [],
                    fallen: [fallenWall],
                },
            ],
            ended: [{ night: 7, x: 40, z: 5, stage: SiegeStage.Lost }],
        }),
    );
    expect(world.world.get(NightLedgerTrait)?.nights).toMatchObject([
        {
            night: 7,
            x: 5,
            outcome: NightOutcome.Interrupted,
            isSettled: false,
            list: [
                { account: "ada", role: NightRole.Member },
                { account: "cy", role: NightRole.Helper },
            ],
            staker: "ada",
            stake: { ember: 2 },
            deposits: [],
        },
        { night: 7, x: 40, outcome: NightOutcome.Lost, isSettled: true },
    ]);
    plantLanterns(world.world, [
        [5, 5],
        [40, 5],
    ]);
    runAuthoritativeSystemForTest(world.made, (step) =>
        settleRestarts(
            step,
            { number: 7, isNight: true },
            readLanternLights(step.world),
        ),
    );
    //  The stake back, none of the half pot version 6 would have paid.
    expect(world.world.get(NightLedgerTrait)?.owed).toEqual({
        ada: { ember: 2 },
        ben: { ember: 3 },
    });
    expect(
        world.world
            .query(SiegeTrait)
            .map((siege) => siege.get(SiegeTrait)?.stage ?? "")
            .sort((a, b) => a.localeCompare(b)),
    ).toEqual([SiegeStage.Lost, SiegeStage.Retreat]);
});

it("moves a version-7 ledger to version 8 with every night's boost at none, and gives an interrupted night its stake alone", async () => {
    const world = await openWorld(
        await ledgerRecordAt(7, {
            owed: {},
            drops: {},
            debts: {},
            restores: [],
            nights: [
                {
                    id: "7-5-5",
                    night: 7,
                    x: 5,
                    z: 5,
                    level: 5,
                    difficulty: NightDifficulty.Standard,
                    isRise: true,
                    isOpen: false,
                    pot: 30,
                    list: [{ account: "ada", role: NightRole.Member }],
                    staker: "ada",
                    stake: { ember: 6 },
                    deposits: [],
                    sources: [],
                    outcome: NightOutcome.Interrupted,
                    isSettled: false,
                    struck: [],
                    fallen: [],
                },
            ],
        }),
    );
    expect(world.world.get(NightLedgerTrait)?.nights).toMatchObject([
        { night: 7, boostEmbers: 0, outcome: NightOutcome.Interrupted },
    ]);
    plantLanterns(world.world, [[5, 5]]);
    runAuthoritativeSystemForTest(world.made, (step) =>
        settleRestarts(
            step,
            { number: 7, isNight: true },
            readLanternLights(step.world),
        ),
    );
    expect(world.world.get(NightLedgerTrait)?.owed).toEqual({
        ada: { ember: 6 },
    });
});

//  A piece still waiting to be put back goes with what it held: a
//  chest's stacks too. No build since the home spared its pieces every
//  creature's hit writes one, and launch clears every earlier world.
it("moves a version-8 ledger to version 9 without its repair debts, its pieces to put back with a chest's stacks and every night's breaches, and keeps every other amount", () => {
    const fallenChest = {
        ...fallenWall,
        piece: HomePiece.Chest,
        x: 78,
        stacks: [{ item: "sulfur", count: 7 }, null],
    };
    const night = {
        id: "7-5-5",
        night: 7,
        x: 5,
        z: 5,
        level: 5,
        difficulty: NightDifficulty.Standard,
        isRise: true,
        isOpen: false,
        pot: 30,
        list: [{ account: "ada", role: NightRole.Member }],
        staker: "ada",
        stake: { ember: 6 },
        deposits: [],
        sources: [],
        boostEmbers: 0,
        outcome: NightOutcome.Interrupted,
        isSettled: false,
    };
    const moved = moveLedger(8, {
        owed: { ben: { ember: 5 } },
        drops: { ben: [{ level: 2, drop: { ember: 2 } }] },
        debts: { ada: { [Material.Wood]: 3 } },
        restores: [[fallenWall, fallenChest]],
        nights: [
            {
                ...night,
                struck: [
                    { piece: HomePiece.Wall, x: 1, y: 0, z: 2, health: 40 },
                ],
                fallen: [fallenWall, fallenChest],
            },
        ],
    });
    expect(moved).toEqual({
        owed: { ben: { ember: 5 } },
        drops: { ben: [{ level: 2, drop: { ember: 2 } }] },
        nights: [night],
    });
    expect(ledgerSave.schema?.safeParse(moved).success).toBe(true);
});

it("puts tonight's sieges back at a restart in the same night, so no bell rings twice and a lost night stands", async () => {
    const first = await openWorld();
    spawnNight(first.world, 5, 5, SiegeStage.Wave);
    spawnNight(first.world, 40, 5, SiegeStage.Lost);
    const record = first.leave();
    const next = await openWorld(record);
    plantLanterns(next.world, [
        [5, 5],
        [40, 5],
    ]);
    runAuthoritativeSystemForTest(next.made, (step) =>
        settleRestarts(
            step,
            { number: 7, isNight: true },
            readLanternLights(step.world),
        ),
    );
    const stages = next.world
        .query(SiegeTrait)
        .map((siege) => siege.get(SiegeTrait)?.stage ?? "")
        .sort((first, second) => first.localeCompare(second));
    expect(stages).toEqual([SiegeStage.Lost, SiegeStage.Retreat]);
    const lanterns = readLanternLights(next.world);
    const lost = lanterns.find(({ x }) => x === 40);
    expect(
        lost && readLostLanterns(next.world, new Set()).has(lost.entity),
    ).toBe(true);
    //  A restart on a later night puts none back.
    const later = await openWorld(record);
    plantLanterns(later.world, [
        [5, 5],
        [40, 5],
    ]);
    runAuthoritativeSystemForTest(later.made, (step) =>
        settleRestarts(
            step,
            { number: 8, isNight: true },
            readLanternLights(step.world),
        ),
    );
    expect(later.world.query(SiegeTrait)).toHaveLength(0);
});

it("settles a first bell's dusk a restart left and puts none back, even inside a world night, so its bell rings again", async () => {
    const first = await openWorld();
    for (const [x, stage] of [
        [5, SiegeStage.Wave],
        [40, SiegeStage.Lost],
    ] as const) {
        const sealedRoster = spawn(requireAuthority(first.world), {
            traits: [SealedRosterTrait({ accounts: ["ada"] })],
        });
        spawn(requireAuthority(first.world), {
            position: [x, 0, 5],
            traits: [
                SiegeTrait({
                    night: ownNight,
                    stage,
                    wave: 1,
                    waves: 3,
                    isSettled: stage === SiegeStage.Lost,
                    duskAtSeconds: 1_000,
                    sealedRoster,
                }),
                SiegeRosterTrait({
                    activity: { ada: { wave: 1, waves: 1 } },
                }),
                NightRecordTrait({
                    id: `dusk-${x}`,
                    pot: 4,
                    list: [{ account: "ada", role: NightRole.Member }],
                    staker: "ada",
                    stake: { ember: 1 },
                }),
            ],
        });
    }
    const next = await openWorld(first.leave());
    plantLanterns(next.world, [
        [5, 5],
        [40, 5],
    ]);
    runAuthoritativeSystemForTest(next.made, (step) =>
        settleRestarts(
            step,
            { number: 7, isNight: true },
            readLanternLights(step.world),
        ),
    );
    expect(next.world.query(SiegeTrait)).toHaveLength(0);
    //  The night in flight interrupted: its stake back, and no pot.
    expect(next.world.get(NightLedgerTrait)?.owed).toEqual({
        ada: { ember: 1 },
    });
});

it("refuses a player's take-down during a siege, and drops a chest's stacks as loot where the room takes it down", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld);
    const home = await buildHome(made);
    startSiege(made);
    const refused = sendCommand(made.world, building.commands.remove, {
        piece: home.chest,
        store: false,
    });
    made.step();
    expect(await refused).toMatchObject({
        status: CommandStatus.Refused,
        reason: BuildRefusal.NotAllowed,
        detail: homeRefusalLines[HomeRefusal.NightUnderWay],
    });
    expect(home.chest.isAlive()).toBe(true);
    expect(
        runAuthoritativeSystemForTest(made, (step) =>
            demolishPiece(step, home.chest),
        ).refusal,
    ).toBeUndefined();
    made.step();
    expect(home.chest.isAlive()).toBe(false);
    const loot = made.world
        .query(LootTrait)
        .map((entity) => entity.get(LootTrait));
    expect(loot).toMatchObject([{ item: "sulfur", count: 7 }]);
});

it("puts a home night's three columns and their leaders on its plate's rows, with no board after", async ({
    createTestWorld,
}) => {
    const made = makeRiseSite(createTestWorld);
    const ada = readPlayerId(made.player);
    const ben = joinBen(made);
    const siege = ringAsAda(made, { [ada]: 3 });
    addOrSetTrait(requireAuthority(made.world), siege, BoardTallyTrait, {
        players: {
            [ada]: {
                [BoardColumn.Damage]: { value: 120, reachedAtSeconds: 1 },
                [BoardColumn.Embers]: { value: 2, reachedAtSeconds: 1 },
                [BoardColumn.Revives]: { value: 0, reachedAtSeconds: 0 },
            },
        },
        order: [ada],
        names: {},
        kills: {},
        revives: [],
    });
    endAndSettle(made, siege, SiegeStage.Held);
    //  The plate's rows carry the columns and their leaders, and no board
    //  stands on a player after it.
    const row = siege
        .get(SiegeTrait)
        ?.sealedRoster?.get(NightResultTrait)
        ?.rows.find((each) => each.account === ada);
    expect(row).toMatchObject({
        damage: 120,
        flame: 2,
        revives: 0,
        leads: [BoardColumn.Damage, BoardColumn.Embers],
    });
    expect(made.player.get(BoardRankingTrait)).toBeUndefined();
    expect(ben.get(BoardRankingTrait)).toBeUndefined();
});

it("moves a version-4 ledger to version 5 with its stone gone, and every other amount kept", () => {
    const migrate = ledgerSave.migrations?.[5];
    if (!migrate) throw new Error("No step to version 5.");
    const night = {
        night: 7,
        x: 5,
        z: 5,
        staker: "ada",
        stake: { stone: 8, resin: 4 },
        pot: 4,
        wave: 2,
        accounts: ["ada"],
        activity: {},
        late: [],
        members: [],
    };
    const after = migrate({
        owed: { ada: { stone: 8, [Material.Wood]: 3 }, ben: { stone: 2 } },
        drops: { ada: [{ level: 3, drop: { stone: 4, ember: 2 } }] },
        retreats: [night],
        ended: [],
    });
    expect(after).toEqual({
        owed: { ada: { [Material.Wood]: 3 } },
        drops: { ada: [{ level: 3, drop: { ember: 2 } }] },
        retreats: [{ ...night, stake: { resin: 4 } }],
        ended: [],
    });
    expect(ledgerSave.schema?.safeParse(moveLedger(5, after)).success).toBe(
        true,
    );
});

it("moves a version-5 ledger to version 6 with each resin as embers, 3 for every 5 rounded up, and every other amount kept", () => {
    const migrate = ledgerSave.migrations?.[6];
    if (!migrate) throw new Error("No step to version 6.");
    const night = {
        night: 7,
        x: 5,
        z: 5,
        staker: "ada",
        stake: { resin: 17, ember: 20, [Material.Wood]: 10 },
        pot: 4,
        wave: 2,
        accounts: ["ada"],
        activity: {},
        late: [],
        members: [],
    };
    const after = migrate({
        owed: { ada: { resin: 5, [Material.Wood]: 3 }, ben: { ember: 2 } },
        drops: {
            ada: [
                { level: 3, drop: { resin: 6, ember: 1 } },
                { level: 12, drop: { heartwood: 4 } },
            ],
        },
        retreats: [night],
        ended: [],
    });
    expect(after).toEqual({
        owed: { ada: { ember: 3, [Material.Wood]: 3 }, ben: { ember: 2 } },
        drops: {
            ada: [
                { level: 3, drop: { ember: 5 } },
                { level: 12, drop: { heartwood: 4 } },
            ],
        },
        retreats: [{ ...night, stake: { ember: 31, [Material.Wood]: 10 } }],
        ended: [],
    });
    expect(ledgerSave.schema?.safeParse(moveLedger(6, after)).success).toBe(
        true,
    );
});
