// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    addOrSetTrait,
    findCharacter,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    spawn,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    findItem,
    removeItem,
} from "@spawnite/engine/inventory";
import { HealItem } from "../../src/deep/heals";
import {
    Material,
    materials,
    type Materials,
} from "../../src/gathering/resources";
import { readPurse } from "../../src/gathering/purse";
import { findStash } from "../../src/gathering/stash";
import { GroupTrait } from "../../src/group/group";
import type { LanternLevel } from "../../src/lantern/lantern";
import {
    oweMaterials,
    readMaterials,
    readOwed,
    readOwedItems,
    rewardsSave,
    setOwedItems,
    sumMaterials,
} from "../../src/night/materials";
import {
    endSiege,
    SiegeRosterTrait,
    SiegeStage,
    SiegeTrait,
    type Activity,
} from "../../src/night/siege";
import { NightRecordTrait, NightRole } from "../../src/night/record";
import { readPineSettlement } from "../../src/hud/resultCard";
import { readPlayerCounts } from "../../src/board/playerCounts";
import { BoardColumn, type PlayerTally } from "../../src/board/rules";
import { BoardTallyTrait } from "../../src/board/tally";
import {
    BoardFight,
    BoardRankingTrait,
    PineBoardTrait,
} from "../../src/board/traits";
import { copyOwed, PineBellTrait, type OwedCache } from "../../src/pine/bell";
import { endPine } from "../../src/pine/event";
import { PineEventTrait } from "../../src/pine/eventTrait";
import { CacheShare } from "../../src/pine/pay";
import { PineReceiptTrait } from "../../src/pine/receipt";
import {
    rollPine,
    type PineRollOptions,
    type RolledStack,
} from "../../src/pine/roll";
import { craftedRoundItems, RoundKind } from "../../src/weapons/arms";
import { GunFamily } from "../../src/weapons/gunFamily";
import { markWindow, PineEnd } from "../../src/pine/rules";
import { rollingDaySeconds } from "../../src/rules/rolling";
import { removePlayer, WorldRole } from "@spawnite/engine/testing";
import { spawnTestGroup, spawnWaitingGroup } from "../group/fixtures";
import type { NightScene } from "../night/scene";
import {
    joinPlayers,
    openPine,
    readPost,
    requireSiege,
    ring,
    runStep,
    type Joined,
} from "./pineScene";

/** What the Pine's roll gave, without its tier. */
const rollStacks = (options: PineRollOptions) => rollPine(options).stacks;

//  The Pine's settlement on the room: each end's embers by the player's
//  ring and a win's roll, the board on the post and on each player's page,
//  which pays nothing, and the win's mark. Each case rings an event, writes
//  the activity and the tally a fight would leave, and ends it as the
//  event's own clock does.

const hour = 3_600;

/** A mask active in windows 0 to `count` - 1. */
function windowsOf(count: number) {
    let mask = 0;
    for (let window = 0; window < count; window++)
        mask = markWindow(mask, window);
    return mask;
}

/** What a fight leaves one player: active windows, and damage, embers and
 *  revives reached at `atSeconds`. */
interface Fought {
    windows: number;
    tally?: readonly [number, number, number];
    atSeconds?: number;
}

const tallyOf = ({
    tally = [0, 0, 0],
    atSeconds = 0,
}: Fought): PlayerTally => ({
    [BoardColumn.Damage]: { value: tally[0], reachedAtSeconds: atSeconds },
    [BoardColumn.Embers]: { value: tally[1], reachedAtSeconds: atSeconds },
    [BoardColumn.Revives]: { value: tally[2], reachedAtSeconds: atSeconds },
});

/** Writes each player's windows and tally on the event, ends it at `end`
 *  after `wavesDone` cleared waves with each of them counted, and steps
 *  until the settlement has paid. */
function endWith(
    night: NightScene,
    fought: Readonly<Record<string, Fought>>,
    {
        end = PineEnd.Held,
        wavesDone = 3,
        alsoEnd,
        afterEach,
    }: PineEndingTest = {},
) {
    const authority = requireAuthority(night.world);
    const siege = requireSiege(night);
    const pine = siege.get(PineEventTrait);
    if (!pine) throw new Error("No event.");
    const activity: Record<string, Activity> = {};
    const players: Record<string, PlayerTally> = {};
    for (const [account, each] of Object.entries(fought)) {
        activity[account] = { wave: 1, waves: each.windows };
        players[account] = tallyOf(each);
    }
    setTrait(authority, siege, SiegeRosterTrait, {
        activity,
        staker: "",
    });
    addOrSetTrait(authority, siege, BoardTallyTrait, {
        players,
        order: Object.keys(fought),
        names: {},
        kills: {},
        revives: [],
    });
    setTrait(authority, siege, PineEventTrait, { ...pine, wavesDone });
    runStep(night, (step) => {
        endPine(step, siege, readPost(night), end, Object.keys(fought));
        alsoEnd?.(step);
    });
    afterEach?.();
    night.step(1 / 60);
    afterEach?.();
    night.step(1 / 60);
    afterEach?.();
}

interface PineEndingTest {
    end?: PineEnd;
    wavesDone?: number;
    alsoEnd?: (step: AuthoritativeStep) => void;
    /** Read after the end's step and after each step that follows. */
    afterEach?: () => void;
}

/** The paid embers and the rest of the award held or owed. */
function readPaid(night: NightScene, { player }: Joined): Materials {
    const paid: Materials = {};
    const held = {
        ...sumMaterials(readMaterials(night.world, player), readOwed(player)),
        [Material.Ember]: readPurse(player),
    };
    for (const [material, count] of Object.entries(held) as [
        keyof Materials,
        number,
    ][])
        if (count > 0) paid[material] = count;
    return paid;
}

/** `count` embers as a player's pay: embers alone, never gather minutes. */
const embers = (count: number): Materials =>
    count > 0 ? { [Material.Ember]: count } : {};

const isMaterial = (item: string): item is keyof Materials =>
    (materials as readonly string[]).includes(item);

/** `count` embers and the materials of `roll` in the award. */
function embersAnd(count: number, roll: readonly RolledStack[]): Materials {
    const paid = embers(count);
    for (const { item, count: each } of roll)
        if (isMaterial(item)) paid[item] = (paid[item] ?? 0) + each;
    return paid;
}

const readRanking = ({ player }: Joined) => player.get(BoardRankingTrait);

/** The roll `joined`, of account `account` at lantern level `level`, took
 *  for `paid` embers at the end its ranking shows. */
const readExpectedRoll = (
    joined: Joined,
    account: string,
    paid: number,
    level = 1,
) =>
    rollStacks({
        embers: paid,
        level,
        atSeconds: readRanking(joined)?.endedAtSeconds ?? -1,
        account,
    });

/** Expects `joined` paid `paid` embers and the roll its end rolled: its
 *  materials with the embers, its other items in the bag. */
function expectWin(
    night: NightScene,
    joined: Joined,
    account: string,
    paid: number,
    level = 1,
) {
    const roll = readExpectedRoll(joined, account, paid, level);
    expect(roll.length).toBeGreaterThan(0);
    expect(readRanking(joined)?.roll).toEqual(roll);
    expect(readRanking(joined)?.rollTier).toBe(
        rollPine({
            embers: paid,
            level,
            atSeconds: readRanking(joined)?.endedAtSeconds ?? -1,
            account,
        }).tier,
    );
    expect(readPaid(night, joined)).toEqual(embersAnd(paid, roll));
    for (const { item, count } of roll)
        if (!isMaterial(item))
            expect(countItem(joined.character, item)).toBe(count);
}

/** `stacks` merged by item, in the order each first came. */
function mergeRolled(stacks: readonly RolledStack[]) {
    const merged = new Map<string, number>();
    for (const { item, count } of stacks)
        merged.set(item, (merged.get(item) ?? 0) + count);
    return [...merged].map(([item, count]) => ({ item, count }));
}

/** Expects `joined`'s bag to hold each rolled stack that is no material. */
function expectHeldItems(joined: Joined, stacks: readonly RolledStack[]) {
    for (const { item, count } of mergeRolled(stacks))
        if (!isMaterial(item))
            expect(countItem(joined.character, item)).toBe(count);
}

/** `player`'s rewards record as the save reads it. */
const readRewardsRecord = (player: Entity) =>
    (rewardsSave.read as (context: { player: Entity }) => unknown)({ player });

/** Restores `saved` onto `player`, as a load does. */
const restoreRewardsRecord = (
    writer: ReturnType<typeof requireAuthority>,
    player: Entity,
    saved: unknown,
) =>
    (
        rewardsSave.restore as (
            context: { player: Entity; writer: typeof writer },
            record: unknown,
        ) => void
    )({ player, writer }, saved);

const readBoard = (night: NightScene) => readPost(night).get(PineBoardTrait);
const namedIn = (night: NightScene, column: BoardColumn) =>
    readBoard(night)
        ?.results?.columns.find((each) => each.column === column)
        ?.lines.map((line) => line.name);

/** `count` players named p0 onward, p0 doing the most damage. */
function crowdOf(count: number) {
    const names = Array.from({ length: count }, (_, index) => `p${index}`);
    const fought: Record<string, Fought> = {};
    names.forEach((name, index) => {
        fought[name] = { windows: windowsOf(4), tally: [1000 - index, 0, 0] };
    });
    return { names, fought };
}

/** A full win owed to a player away, ended at `atSeconds`. */
const win = (atSeconds: number): OwedCache => ({
    atSeconds,
    end: PineEnd.Held,
    wavesDone: 3,
    windows: windowsOf(4),
    bossWindow: -1,
    level: 1,
});

/** Writes `owed` as the bell's whole debt, as a restarted room loads it. */
function restoreOwed(night: NightScene, owed: Record<string, OwedCache[]>) {
    const post = readPost(night);
    const bell = post.get(PineBellTrait);
    if (!bell) throw new Error("No bell.");
    setTrait(requireAuthority(night.world), post, PineBellTrait, {
        restEndsAtSeconds: bell.restEndsAtSeconds,
        ringAgainAtSeconds: {},
        event: null,
        mark: { wins: 0, lastWinAtSeconds: -1, leaders: [] },
        owed,
    });
}

describe("the caches", () => {
    it("keeps the Pine's card pay when a home settles on the same step", async () => {
        const night = await openPine({ role: WorldRole.Room });
        const [ada, ben] = joinPlayers(night, ["ada", "ben"]);
        ring(night, ada);
        const pine = requireSiege(night);
        const owner = await night.joinPage({ player: ada.player });
        const observer = await night.joinPage({ player: ben.player });
        endWith(
            night,
            { ada: { windows: windowsOf(4) } },
            {
                alsoEnd(step) {
                    const home = spawn(step, {
                        traits: [
                            SiegeTrait({ stage: SiegeStage.Wave, level: 2 }),
                            SiegeRosterTrait,
                            NightRecordTrait({
                                id: "ada-home",
                                list: [
                                    { account: "ada", role: NightRole.Member },
                                ],
                            }),
                        ],
                    });
                    endSiege(step, home, SiegeStage.Held);
                },
            },
        );

        //  A home night writes no board of its own over the Pine's.
        const board = readRanking(ada);
        expect(board?.results?.fight).toBe(BoardFight.Pine);
        const endedAt = pine.get(SiegeTrait)?.endedAtSeconds;
        if (endedAt === undefined) throw new Error("The Pine did not end.");
        const paid = readPineSettlement(
            ada.player.get(PineReceiptTrait),
            endedAt,
        );
        expect(paid?.award.embers).toBe(45);
        owner.receive();
        observer.receive();
        const pageEnd = owner.findPageEntity(pine)?.get(SiegeTrait);
        if (!pageEnd) throw new Error("The page did not receive the Pine.");
        const receipt = owner.findPageEntity(ada.player)?.get(PineReceiptTrait);
        const pagePay = readPineSettlement(receipt, pageEnd.endedAtSeconds);
        expect(pagePay?.award).toEqual(paid?.award);
        const observed = observer.findPageEntity(ada.player);
        expect(observed).not.toBeNull();
        expect(observed?.get(PineReceiptTrait)).toBeUndefined();
    }, 60_000);

    it("counts only full and half Pine wins once per player", async () => {
        const night = await openPine();
        const [ada, ben, cy] = joinPlayers(night, ["ada", "ben", "cy"]);
        const fought = {
            ada: { windows: windowsOf(4) },
            ben: { windows: windowsOf(2) },
            cy: { windows: windowsOf(1) },
        };
        const counts = () =>
            [ada, ben, cy].map(
                ({ player }) => readPlayerCounts(player).pineWins,
            );
        ring(night, ada);
        endWith(night, fought, { end: PineEnd.Lost, wavesDone: 2 });
        expect(counts()).toEqual([0, 0, 0]);
        ring(night, ada);
        endWith(night, fought);
        night.step(1);
        expect(counts()).toEqual([1, 1, 0]);
    });

    it("pays a full win's embers at each ring, by the group's level, and a roll", async () => {
        const night = await openPine();
        const levels: readonly LanternLevel[] = [1, 4, 7, 10];
        const names = ["ada", "ben", "cy", "dee"];
        levels.forEach((level, index) =>
            spawnTestGroup(night.world, { level, leader: names[index] }),
        );
        const joined = joinPlayers(night, names);
        ring(night, joined[0]);
        endWith(
            night,
            Object.fromEntries(
                names.map((name) => [name, { windows: windowsOf(4) }]),
            ),
        );
        expect(joined.map((each) => readRanking(each)?.embers)).toEqual([
            45, 90, 150, 220,
        ]);
        [45, 90, 150, 220].forEach((paid, index) =>
            expectWin(night, joined[index], names[index], paid, levels[index]),
        );
        expect(readRanking(joined[0])?.share).toBe(CacheShare.Full);
    });

    it("pays a player whose packed home waits for them at that home's ring, and a listed group's level first", async () => {
        const night = await openPine();
        //  Ada left her level-7 home of one; Ben left a level-10 one and
        //  joined a level-4 group since.
        spawnWaitingGroup(night.world, "ada", 7);
        spawnWaitingGroup(night.world, "ben", 10);
        spawnTestGroup(night.world, { level: 4, leader: "ben" });
        const joined = joinPlayers(night, ["ada", "ben"]);
        ring(night, joined[0]);
        endWith(night, {
            ada: { windows: windowsOf(4) },
            ben: { windows: windowsOf(4) },
        });
        expect(joined.map((each) => readRanking(each)?.embers)).toEqual([
            150, 90,
        ]);
    });

    it("pays the full cache at 4 windows and half at 2, each with a roll, and none at 1", async () => {
        const night = await openPine();
        const [ada, ben, dee] = joinPlayers(night, ["ada", "ben", "dee"]);
        ring(night, ada);
        endWith(night, {
            ada: { windows: windowsOf(4) },
            ben: { windows: windowsOf(2) },
            dee: { windows: windowsOf(1) },
        });
        expect(readRanking(ada)?.share).toBe(CacheShare.Full);
        expectWin(night, ada, "ada", 45);
        expect(readRanking(ben)?.share).toBe(CacheShare.Half);
        expectWin(night, ben, "ben", 23);
        expect(readPaid(night, dee)).toEqual({});
        expect(readRanking(dee)?.share).toBe(CacheShare.None);
        expect(readRanking(dee)?.roll).toEqual([]);
    });

    it("pays a repeat win the whole cache and a roll of its own", async () => {
        const night = await openPine();
        spawnTestGroup(night.world, { level: 7, leader: "ada" });
        const [ada] = joinPlayers(night, ["ada"]);
        ring(night, ada);
        endWith(night, { ada: { windows: windowsOf(4) } });
        const first = readExpectedRoll(ada, "ada", 150, 7);
        const firstAt = readRanking(ada)?.endedAtSeconds;
        ring(night, ada);
        endWith(night, { ada: { windows: windowsOf(4) } });
        expect(readRanking(ada)?.share).toBe(CacheShare.Full);
        expect(readRanking(ada)?.endedAtSeconds).not.toBe(firstAt);
        const second = readExpectedRoll(ada, "ada", 150, 7);
        expect(readRanking(ada)?.roll).toEqual(second);
        expect(readPaid(night, ada)).toEqual(
            sumMaterials(embersAnd(150, first), embersAnd(150, second)),
        );
        expectHeldItems(ada, [...first, ...second]);
    });

    it("pays 20% a cleared wave on a loss after two waves, and no roll", async () => {
        const night = await openPine();
        spawnTestGroup(night.world, { level: 4, leader: "ada" });
        const [ada] = joinPlayers(night, ["ada"]);
        ring(night, ada);
        endWith(
            night,
            { ada: { windows: windowsOf(6) } },
            { end: PineEnd.Lost, wavesDone: 2 },
        );
        expect(readPaid(night, ada)).toEqual(embers(36));
        expect(readRanking(ada)?.share).toBe(CacheShare.Loss);
        expect(readRanking(ada)?.roll).toEqual([]);
        expect(readRanking(ada)?.rollTier).toBe("");
    });

    it("pays a restart's loss by the windows the bell's record kept", async () => {
        const night = await openPine();
        const [ada, ben] = joinPlayers(night, ["ada", "ben"]);
        const post = readPost(night);
        const bell = post.get(PineBellTrait);
        if (!bell) throw new Error("No bell.");
        //  Ada active in windows 7 to 10, Ben in 9 and 10.
        setTrait(requireAuthority(night.world), post, PineBellTrait, {
            restEndsAtSeconds: bell.restEndsAtSeconds,
            ringAgainAtSeconds: {},
            event: {
                wavesDone: 1,
                window: 10,
                activity: {
                    ada: { windows: 0b1111 << 7 },
                    ben: { windows: 0b11 << 9 },
                },
            },
            mark: { wins: 0, lastWinAtSeconds: -1, leaders: [] },
            owed: {},
        });
        night.step(1 / 60);
        night.step(1 / 60);
        expect(readPaid(night, ada)).toEqual(embers(9));
        expect(readPaid(night, ben)).toEqual(embers(5));
        expect(readRanking(ada)?.results?.end).toBe(PineEnd.Restart);
        expect(readRanking(ada)?.roll).toEqual([]);
    });
});

describe("no spark", () => {
    it("pays a group no spark and stamps none, whatever its members' caches", async () => {
        const night = await openPine();
        const group = spawnTestGroup(night.world, {
            level: 4,
            leader: "ada",
            members: ["ada", "ben"],
        });
        const [ada, ben] = joinPlayers(night, ["ada", "ben"]);
        ring(night, ada);
        endWith(night, {
            ada: { windows: windowsOf(4), tally: [900, 3, 1] },
            ben: { windows: windowsOf(4), tally: [500, 1, 0] },
        });
        expect(readRanking(ada)?.share).toBe(CacheShare.Full);
        expect(group.get(GroupTrait)?.sparks).toEqual([]);
        expectWin(night, ben, "ben", 90, 4);
    });
});

describe("the board", () => {
    it("names all 8 of 8 on the post and on each page, with each player's rank", async () => {
        const night = await openPine();
        const { names, fought } = crowdOf(8);
        const joined = joinPlayers(night, names);
        ring(night, joined[0]);
        endWith(night, fought);
        expect(namedIn(night, BoardColumn.Damage)).toEqual(names);
        const last = readRanking(joined[7]);
        expect(last?.results?.fight).toBe(BoardFight.Pine);
        expect(last?.results?.columns[0].lines).toHaveLength(8);
        expect(last?.own[0]).toEqual({
            column: BoardColumn.Damage,
            rank: 8,
            value: 993,
        });
    });

    it("names the top 8 of 9, and the ninth reads its own rank", async () => {
        const night = await openPine();
        const { names, fought } = crowdOf(9);
        const joined = joinPlayers(night, names);
        ring(night, joined[0]);
        endWith(night, fought);
        expect(namedIn(night, BoardColumn.Damage)).toEqual(names.slice(0, 8));
        expect(readRanking(joined[8])?.own[0].rank).toBe(9);
    });

    it("names the top 10 of 80", async () => {
        const night = await openPine();
        const { names, fought } = crowdOf(80);
        const joined = joinPlayers(night, names);
        ring(night, joined[0]);
        endWith(night, fought);
        expect(namedIn(night, BoardColumn.Damage)).toEqual(names.slice(0, 10));
        expect(readBoard(night)?.results?.counted).toBe(80);
        expect(readRanking(joined[79])?.own[0].rank).toBe(80);
    });

    it("gives a tie to the player who reached the value first, and names nobody in a zero column", async () => {
        const night = await openPine();
        const joined = joinPlayers(night, ["ada", "ben"]);
        ring(night, joined[0]);
        endWith(night, {
            ada: { windows: windowsOf(4), tally: [300, 0, 0], atSeconds: 50 },
            ben: { windows: windowsOf(4), tally: [300, 0, 0], atSeconds: 20 },
        });
        expect(namedIn(night, BoardColumn.Damage)).toEqual(["ben", "ada"]);
        expect(namedIn(night, BoardColumn.Embers)).toEqual([]);
        expect(readRanking(joined[0])?.own[1]).toEqual({
            column: BoardColumn.Embers,
            rank: 0,
            value: 0,
        });
    });

    it("clears the last results at the next ring", async () => {
        const night = await openPine();
        const [ada] = joinPlayers(night, ["ada"]);
        ring(night, ada);
        endWith(night, { ada: { windows: windowsOf(4), tally: [50, 0, 0] } });
        expect(readBoard(night)?.results).not.toBeNull();
        ring(night, ada);
        expect(readBoard(night)?.results).toBeNull();
        expect(readRanking(ada)).toBeUndefined();
    });
});

describe("the siege's settlement", () => {
    it("marks the Pine's siege settled in the step its receipts are written, and not before", async () => {
        const night = await openPine();
        const [ada] = joinPlayers(night, ["ada"]);
        ring(night, ada);
        const siege = requireSiege(night);
        const seen: [boolean, boolean][] = [];
        endWith(
            night,
            { ada: { windows: windowsOf(4), tally: [50, 0, 0] } },
            {
                afterEach: () => {
                    const record = siege.get(SiegeTrait);
                    seen.push([
                        record?.isSettled === true,
                        ada.player.get(PineReceiptTrait)?.endedAtSeconds ===
                            record?.endedAtSeconds,
                    ]);
                },
            },
        );
        for (const [isSettled, isPaid] of seen) expect(isSettled).toBe(isPaid);
        expect(seen.at(-1)).toEqual([true, true]);
    });

    it("marks a called-off end settled with no receipt", async () => {
        const night = await openPine();
        const [ada] = joinPlayers(night, ["ada"]);
        ring(night, ada);
        const siege = requireSiege(night);
        endWith(night, {}, { end: PineEnd.CalledOff });
        expect(siege.get(SiegeTrait)?.isSettled).toBe(true);
        expect(ada.player.get(PineReceiptTrait)).toBeUndefined();
    });

    it("leaves a Pine siege no settlement paid unsettled, whatever the nights' settle reads", async () => {
        const night = await openPine();
        const [ada] = joinPlayers(night, ["ada"]);
        ring(night, ada);
        const siege = requireSiege(night);
        const authority = requireAuthority(night.world);
        const record = siege.get(SiegeTrait);
        const pine = siege.get(PineEventTrait);
        if (!record || !pine) throw new Error("No event.");
        //  Ended with no end event, so the Pine's settlement pays nothing.
        setTrait(authority, siege, SiegeTrait, {
            ...record,
            stage: SiegeStage.Held,
            endedAtSeconds: readUnixSeconds(night.world),
        });
        setTrait(authority, siege, PineEventTrait, {
            ...pine,
            end: PineEnd.Held,
        });
        night.step(1 / 60);
        night.step(1 / 60);
        expect(siege.get(SiegeTrait)?.isSettled).toBe(false);
    });
});

describe("the board pays nothing", () => {
    it("pays each column's leader the cache alone, at 4 or more earners", async () => {
        const night = await openPine();
        const joined = joinPlayers(night, ["ada", "ben", "cy", "dee"]);
        ring(night, joined[0]);
        endWith(night, {
            ada: { windows: windowsOf(4), tally: [900, 3, 0] },
            ben: { windows: windowsOf(4), tally: [500, 0, 2] },
            cy: { windows: windowsOf(4), tally: [100, 0, 0] },
            dee: { windows: windowsOf(4), tally: [50, 0, 0] },
        });
        expect(namedIn(night, BoardColumn.Damage)?.[0]).toBe("ada");
        joined.forEach((each, index) =>
            expectWin(night, each, ["ada", "ben", "cy", "dee"][index], 45),
        );
    });
});

describe("the win's mark", () => {
    it("keeps a win's count and leaders through a loss, and a win replaces the names", async () => {
        const night = await openPine();
        const [ada, ben] = joinPlayers(night, ["ada", "ben"]);
        ring(night, ada);
        endWith(night, {
            ada: { windows: windowsOf(4), tally: [900, 2, 0] },
            ben: { windows: windowsOf(4), tally: [100, 0, 0] },
        });
        const won = readPost(night).get(PineBellTrait)?.mark;
        expect(won?.wins).toBe(1);
        expect(won?.leaders).toEqual([
            { column: BoardColumn.Damage, account: "ada", name: "ada" },
            { column: BoardColumn.Embers, account: "ada", name: "ada" },
        ]);
        //  Every page's copy names the leaders, with no account.
        expect(readBoard(night)?.mark).toEqual({
            wins: 1,
            lastWinAtSeconds: won?.lastWinAtSeconds,
            leaders: [
                { column: BoardColumn.Damage, name: "ada" },
                { column: BoardColumn.Embers, name: "ada" },
            ],
        });
        ring(night, ben);
        endWith(
            night,
            { ben: { windows: windowsOf(4), tally: [999, 0, 0] } },
            { end: PineEnd.Lost, wavesDone: 1 },
        );
        expect(readPost(night).get(PineBellTrait)?.mark).toEqual(won);
        ring(night, ben);
        endWith(night, { ben: { windows: windowsOf(4), tally: [10, 0, 0] } });
        const next = readPost(night).get(PineBellTrait)?.mark;
        expect(next?.wins).toBe(2);
        expect(next?.leaders).toEqual([
            { column: BoardColumn.Damage, account: "ben", name: "ben" },
        ]);
        expect(next?.lastWinAtSeconds).toBeGreaterThanOrEqual(
            won?.lastWinAtSeconds ?? Infinity,
        );
    });
});

describe("embers owed to a player away", () => {
    /** Writes the bell's record with an event running after `wavesDone`
     *  cleared waves, as a restarted room finds it, and steps its settle. */
    function restoreRunning(
        night: NightScene,
        activity: Record<string, { windows: number }>,
        wavesDone = 2,
    ) {
        const post = readPost(night);
        const bell = post.get(PineBellTrait);
        if (!bell) throw new Error("No bell.");
        setTrait(requireAuthority(night.world), post, PineBellTrait, {
            restEndsAtSeconds: bell.restEndsAtSeconds,
            ringAgainAtSeconds: {},
            event: { wavesDone, window: 10, activity },
            mark: { wins: 0, lastWinAtSeconds: -1, leaders: [] },
            owed: copyOwed(bell.owed),
        });
        night.step(1 / 60);
        night.step(1 / 60);
    }

    const readBellOwed = (night: NightScene) =>
        readPost(night).get(PineBellTrait)?.owed ?? {};

    /** Active in windows 7 to 10, so a restart at window 10 counts it. */
    const lateFour = 0b1111 << 7;

    it("owes a restart's loss to a player away, pays it once on return, and nothing on a later rejoin", async () => {
        const night = await openPine();
        restoreRunning(night, { ada: { windows: lateFour } });
        expect(readBellOwed(night).ada).toMatchObject([
            { end: PineEnd.Restart, wavesDone: 2, level: 1 },
        ]);
        const [ada] = joinPlayers(night, ["ada"]);
        night.step(1.1);
        expect(readPaid(night, ada)).toEqual(embers(18));
        expect(readRanking(ada)?.owedFromSeconds).toBeGreaterThan(0);
        expect(readBellOwed(night)).toEqual({});
        removePlayer(night.world, ada.player);
        night.step(0.2);
        const [again] = joinPlayers(night, ["ada"]);
        night.step(1.1);
        expect(readPaid(night, again)).toEqual({});
    });

    it("owes a player away at the level of the home that waits for them, and pays it at that level on return", async () => {
        const night = await openPine();
        spawnWaitingGroup(night.world, "ada", 7);
        restoreRunning(night, { ada: { windows: lateFour } });
        expect(readBellOwed(night).ada).toMatchObject([
            { end: PineEnd.Restart, wavesDone: 2, level: 7 },
        ]);
        //  Back in a level-4 group, Ada takes the restart's two waves of
        //  ring 3's 150, not ring 2's 90.
        spawnTestGroup(night.world, { level: 4, leader: "ada" });
        const [ada] = joinPlayers(night, ["ada"]);
        night.step(1.1);
        expect(readPaid(night, ada)).toEqual(embers(60));
    });

    it("pays an owed win and its roll, rolled from the event's own seed", async () => {
        const night = await openPine();
        //  As a restarted room loads it: an owed win, an hour old.
        const wonAt = readUnixSeconds(night.world) - hour;
        restoreOwed(night, { ada: [win(wonAt)] });
        const [ada] = joinPlayers(night, ["ada"]);
        night.step(1.1);
        const roll = rollStacks({
            embers: 45,
            level: 1,
            atSeconds: wonAt,
            account: "ada",
        });
        expect(readRanking(ada)?.roll).toEqual(roll);
        expect(readPaid(night, ada)).toEqual(embersAnd(45, roll));
    });

    it("pays every settlement owed, oldest first, as immediate settlements would have", async () => {
        const night = await openPine();
        //  A loss after one wave, then one after two: 9 and 18 embers.
        restoreRunning(night, { ada: { windows: lateFour } }, 1);
        restoreRunning(night, { ada: { windows: lateFour } }, 2);
        expect(
            readBellOwed(night).ada?.map(({ wavesDone }) => wavesDone),
        ).toEqual([1, 2]);
        const [ada] = joinPlayers(night, ["ada"]);
        night.step(1.1);
        expect(readPaid(night, ada)).toEqual(embers(9 + 18));
    });

    it("pays two owed wins in full, each with its own roll", async () => {
        const night = await openPine();
        const now = readUnixSeconds(night.world);
        restoreOwed(night, { ada: [win(now - 3 * hour), win(now - hour)] });
        const [ada] = joinPlayers(night, ["ada"]);
        night.step(1.1);
        const rolls = [now - 3 * hour, now - hour].map((atSeconds) =>
            rollStacks({ embers: 45, level: 1, atSeconds, account: "ada" }),
        );
        expect(readPaid(night, ada)).toEqual(
            sumMaterials(embersAnd(45, rolls[0]), embersAnd(45, rolls[1])),
        );
        expectHeldItems(ada, rolls.flat());
        //  The receipt names the total for both and their merged roll,
        //  dated by the last.
        expect(readRanking(ada)?.roll).toEqual(mergeRolled(rolls.flat()));
        //  No card shows a receipt paid on return, so it carries no cue.
        expect(readRanking(ada)?.rollTier).toBe("");
        expect(readRanking(ada)?.embers).toBe(90);
        expect(readRanking(ada)?.share).toBe(CacheShare.Several);
        expect(readRanking(ada)?.owedFromSeconds).toBe(now - hour);
    });

    it("merges two owed wins of one item into one line, and gives them all", async () => {
        const night = await openPine();
        const wins = [946_674_002, 946_681_206];
        const rolls = wins.map((atSeconds) =>
            rollStacks({ embers: 45, level: 1, atSeconds, account: "ada" }),
        );
        const rounds =
            craftedRoundItems[GunFamily.Revolver][RoundKind.Charcoal].item;
        for (const roll of rolls)
            expect(roll).toEqual([{ item: rounds, count: 24 }]);
        restoreOwed(night, { ada: wins.map((atSeconds) => win(atSeconds)) });
        const [ada] = joinPlayers(night, ["ada"]);
        const before = countItem(ada.character, rounds);
        night.step(1.1);
        expect(readRanking(ada)?.roll).toEqual([{ item: rounds, count: 48 }]);
        expect(countItem(ada.character, rounds) - before).toBe(48);
    });

    it("pays at the level the player's group stood at the event", async () => {
        const night = await openPine();
        const group = spawnTestGroup(night.world, { level: 1, leader: "ada" });
        restoreRunning(night, { ada: { windows: lateFour } });
        const record = group.get(GroupTrait);
        if (!record) throw new Error("No group.");
        setTrait(requireAuthority(night.world), group, GroupTrait, {
            ...record,
            level: 7,
            members: [...record.members],
            sparks: [...record.sparks],
        });
        const [ada] = joinPlayers(night, ["ada"]);
        night.step(1.1);
        expect(readPaid(night, ada)).toEqual(embers(18));
    });

    it("drops each settlement 20 hours past its event on its own", async () => {
        const night = await openPine();
        const now = readUnixSeconds(night.world);
        const loss = (atSeconds: number, wavesDone: number): OwedCache => ({
            atSeconds,
            end: PineEnd.Lost,
            wavesDone,
            windows: windowsOf(4),
            bossWindow: -1,
            level: 1,
        });
        restoreOwed(night, {
            ada: [loss(now - rollingDaySeconds, 3), loss(now - hour, 1)],
        });
        night.step(1.1);
        expect(
            readBellOwed(night).ada?.map(({ wavesDone }) => wavesDone),
        ).toEqual([1]);
        const [ada] = joinPlayers(night, ["ada"]);
        night.step(1.1);
        expect(readPaid(night, ada)).toEqual(embers(9));
    });

    it("pays two pages of one account once", async () => {
        const night = await openPine();
        restoreRunning(night, { ada: { windows: lateFour } });
        const [first, second] = joinPlayers(night, ["ada", "ada"]);
        night.step(1.1);
        const paid = [readPaid(night, first), readPaid(night, second)];
        expect(paid.filter((each) => Object.keys(each).length > 0)).toEqual([
            embers(18),
        ]);
    });
});

describe("a roll that does not fit", () => {
    /** The first Unix second from `from` whose roll gives `ada` a stack
     *  `isWanted` takes, at level 1 for 45 embers: by default an item
     *  that is no material. Sulfur fills the bag in these cases. */
    function findItemsRoll(
        from: number,
        isWanted = (item: string) => !isMaterial(item),
    ) {
        for (let atSeconds = from; atSeconds > from - 500; atSeconds--) {
            const roll = rollStacks({
                embers: 45,
                level: 1,
                atSeconds,
                account: "ada",
            });
            if (
                roll.every(({ item }) => item !== Material.Sulfur) &&
                roll.some(({ item }) => isWanted(item))
            )
                return { atSeconds, roll };
        }
        throw new Error("No such roll in 500 seconds.");
    }

    /** The first Unix second from `from` whose roll gives `ada` embers,
     *  `count` of them where it is given, and how many, at level 1 for 45
     *  embers. */
    function findEmbersRoll(from: number, count?: number) {
        for (let atSeconds = from; atSeconds > from - 500; atSeconds--) {
            const [first] = rollStacks({
                embers: 45,
                level: 1,
                atSeconds,
                account: "ada",
            });
            if (
                first?.item === Material.Ember &&
                (count === undefined || first.count === count)
            )
                return { atSeconds, count: first.count };
        }
        throw new Error("No embers roll in 500 seconds.");
    }

    /** Fills `holder`'s bag with sulfur till it takes
     *  no more. */
    function fill(night: NightScene, holder: Entity) {
        const authority = requireAuthority(night.world);
        while (
            addItem(authority, holder, { item: Material.Sulfur, count: 100 }) >
            0
        );
    }

    it("puts what the pack has no room for into the player's stash", async () => {
        const night = await openPine();
        const { atSeconds, roll } = findItemsRoll(
            readUnixSeconds(night.world) - hour,
        );
        restoreOwed(night, { ada: [win(atSeconds)] });
        const [ada] = joinPlayers(night, ["ada"]);
        const character = findCharacter(night.world, ada.player);
        if (!character) throw new Error("No character.");
        fill(night, character);
        night.step(1.1);
        const stash = findStash(night.world, ada.player);
        if (!stash) throw new Error("No stash.");
        expect(readRanking(ada)?.roll).toEqual(roll);
        expect(readRanking(ada)?.stashed).toEqual(roll);
        for (const { item, count } of roll)
            expect(countItem(stash, item)).toBe(count);
    });

    /** Empties the sulfur `fill` put in `holder`'s bag. */
    function makeRoom(night: NightScene, holder: Entity) {
        removeItem(requireAuthority(night.world), holder, {
            item: Material.Sulfur,
            count: countItem(holder, Material.Sulfur),
        });
    }

    /** `ada` joined with a full bag and stash, owed a win at `atSeconds`,
     *  after the step that pays it. */
    async function payIntoFullHolders(find: (from: number) => number) {
        const night = await openPine();
        const atSeconds = find(readUnixSeconds(night.world) - hour);
        restoreOwed(night, { ada: [win(atSeconds)] });
        const [ada] = joinPlayers(night, ["ada"]);
        const character = findCharacter(night.world, ada.player);
        const stash = findStash(night.world, ada.player);
        if (!character || !stash) throw new Error("No bag or stash.");
        fill(night, character);
        fill(night, stash);
        night.step(1.1);
        return { night, ada, character, stash };
    }

    it("puts a rolled material the pack has no room for into the stash", async () => {
        const night = await openPine();
        const { atSeconds, roll } = findItemsRoll(
            readUnixSeconds(night.world) - hour,
            (item) => isMaterial(item) && item !== Material.Ember,
        );
        restoreOwed(night, { ada: [win(atSeconds)] });
        const [ada] = joinPlayers(night, ["ada"]);
        const character = findCharacter(night.world, ada.player);
        const stash = findStash(night.world, ada.player);
        if (!character || !stash) throw new Error("No bag or stash.");
        fill(night, character);
        night.step(1.1);
        const [{ item, count }] = roll;
        expect(readOwed(ada.player)[item as keyof Materials]).toBeUndefined();
        expect(readRanking(ada)?.stashed).toEqual(roll);
        expect(readPurse(ada.player)).toBe(45);
        expect(readRanking(ada)?.waiting).toEqual([]);
        expect(countItem(stash, item)).toBe(count);
    });

    it("owes a rolled material neither holds, with no embers in its place", async () => {
        let roll: readonly RolledStack[] = [];
        const { ada, stash } = await payIntoFullHolders((from) => {
            const found = findItemsRoll(
                from,
                (item) => isMaterial(item) && item !== Material.Ember,
            );
            roll = found.roll;
            return found.atSeconds;
        });
        const [{ item, count }] = roll;
        expect(readRanking(ada)?.roll).toEqual(roll);
        expect(readRanking(ada)?.waiting).toEqual(roll);
        expect(readOwed(ada.player)[item as keyof Materials]).toBe(count);
        expect(readOwed(ada.player)[Material.Ember]).toBeUndefined();
        expect(readPurse(ada.player)).toBe(45);
        expect(countItem(stash, item)).toBe(0);
    });

    it("owes rolled items neither holds, keeps them across a save, and gives them once the pack has room", async () => {
        let roll: readonly RolledStack[] = [];
        const { night, ada, character, stash } = await payIntoFullHolders(
            (from) => {
                const found = findItemsRoll(from);
                roll = found.roll;
                return found.atSeconds;
            },
        );
        expect(readRanking(ada)?.roll).toEqual(roll);
        expect(readRanking(ada)?.stashed).toEqual([]);
        expect(readRanking(ada)?.waiting).toEqual(roll);
        //  No ember stands in: the embers are the cache's alone.
        expect(readPurse(ada.player)).toBe(45);
        const owed = Object.fromEntries(
            roll.map(({ item, count }) => [item, count]),
        );
        expect(readOwedItems(ada.player)).toEqual(owed);
        for (const { item } of roll) {
            expect(countItem(character, item)).toBe(0);
            expect(countItem(stash, item)).toBe(0);
        }
        //  Still full a step later, the items wait.
        night.step(1 / 60);
        expect(readOwedItems(ada.player)).toEqual(owed);
        //  A save and a load between the full pack and the room.
        const authority = requireAuthority(night.world);
        const saved: unknown = JSON.parse(
            JSON.stringify(readRewardsRecord(ada.player)),
        );
        const parsed = rewardsSave.schema?.parse(saved);
        if (!parsed) throw new Error("No schema.");
        setOwedItems(authority, ada.player, {});
        restoreRewardsRecord(authority, ada.player, parsed);
        expect(readOwedItems(ada.player)).toEqual(owed);
        makeRoom(night, character);
        night.step(1 / 60);
        expect(readOwedItems(ada.player)).toEqual({});
        for (const { item, count } of roll)
            expect(countItem(character, item)).toBe(count);
    });

    it("pays the cache and rolled embers into the purse with a full bag", async () => {
        const { ada, character } = await payIntoFullHolders(
            (from) => findEmbersRoll(from, 23).atSeconds,
        );
        expect(readRanking(ada)?.roll).toEqual([
            { item: Material.Ember, count: 23 },
        ]);
        expect(readPurse(ada.player)).toBe(45 + 23);
        expect(countItem(character, Material.Ember)).toBe(0);
        expect(readRanking(ada)?.waiting).toEqual([]);
        expect(readOwed(ada.player)[Material.Ember]).toBeUndefined();
    });

    it("takes what reaches the pack off the board's waiting line", async () => {
        let roll: readonly RolledStack[] = [];
        const { night, ada, character } = await payIntoFullHolders((from) => {
            const found = findItemsRoll(from);
            roll = found.roll;
            return found.atSeconds;
        });
        expect(readRanking(ada)?.waiting).toEqual(roll);
        makeRoom(night, character);
        night.step(1 / 60);
        expect(readRanking(ada)?.waiting).toEqual([]);
        expect(readRanking(ada)?.roll).toEqual(roll);
    });

    it("takes a delivered material off the waiting line though another pay owes more of it", async () => {
        let roll: readonly RolledStack[] = [];
        const { night, ada, character } = await payIntoFullHolders((from) => {
            const found = findItemsRoll(
                from,
                (item) => isMaterial(item) && item !== Material.Ember,
            );
            roll = found.roll;
            return found.atSeconds;
        });
        const [{ item, count }] = roll;
        //  Another pay owes three stacks more of the same, pooled with the
        //  roll's.
        const stack = findItem(item)?.maxStack ?? 0;
        expect(stack).toBeGreaterThanOrEqual(count);
        oweMaterials(requireAuthority(night.world), ada.player, {
            [item]: 3 * stack,
        });
        night.step(1 / 60);
        expect(readRanking(ada)?.waiting).toEqual(roll);
        //  Two slots open, so the roll's count fits and more stays owed.
        const before = countItem(character, item);
        removeItem(requireAuthority(night.world), character, {
            item: Material.Sulfur,
            count: 2 * (findItem(Material.Sulfur)?.maxStack ?? 0),
        });
        night.step(1 / 60);
        const delivered = countItem(character, item) - before;
        expect(delivered).toBeGreaterThanOrEqual(count);
        expect(readOwed(ada.player)[item as keyof Materials]).toBe(
            count + 3 * stack - delivered,
        );
        expect(
            readRanking(ada)?.waiting.find((stack) => stack.item === item),
        ).toBeUndefined();
    });

    it("takes a rolled material that reaches the pack off the waiting line", async () => {
        let roll: readonly RolledStack[] = [];
        const { night, ada, character } = await payIntoFullHolders((from) => {
            const found = findItemsRoll(
                from,
                (item) => isMaterial(item) && item !== Material.Ember,
            );
            roll = found.roll;
            return found.atSeconds;
        });
        expect(readRanking(ada)?.waiting).toEqual(roll);
        makeRoom(night, character);
        night.step(1 / 60);
        expect(readRanking(ada)?.waiting).toEqual([]);
    });

    it("gives as much of an owed item as the bag has room for, and owes the rest", async () => {
        const night = await openPine();
        const [ada] = joinPlayers(night, ["ada"]);
        const authority = requireAuthority(night.world);
        const item =
            craftedRoundItems[GunFamily.Revolver][RoundKind.Charcoal].item;
        const owed = (findItem(item)?.maxStack ?? 0) + 7;
        const start = countItem(ada.character, item);
        fill(night, ada.character);
        setOwedItems(authority, ada.player, { [item]: owed });
        //  The board's waiting line, as a roll that fitted nowhere wrote it.
        addOrSetTrait(authority, ada.player, BoardRankingTrait, {
            results: null,
            own: [],
            embers: 45,
            share: CacheShare.Full,
            roll: [{ item, count: owed }],
            stashed: [],
            waiting: [{ item, count: owed }],
            rollTier: "",
            endedAtSeconds: 0,
            owedFromSeconds: -1,
        });
        night.step(1 / 60);
        const held = countItem(ada.character, item) - start;
        expect(readOwedItems(ada.player)).toEqual({ [item]: owed - held });
        expect(readRanking(ada)?.waiting).toEqual([
            { item, count: owed - held },
        ]);
        //  One slot opens, which holds less than what is owed.
        removeItem(authority, ada.character, {
            item: Material.Sulfur,
            count: findItem(Material.Sulfur)?.maxStack ?? 0,
        });
        night.step(1 / 60);
        const given = countItem(ada.character, item) - start;
        expect(given).toBeGreaterThan(held);
        expect(given).toBeLessThan(owed);
        expect(readOwedItems(ada.player)).toEqual({ [item]: owed - given });
        expect(readRanking(ada)?.waiting).toEqual([
            { item, count: owed - given },
        ]);
        makeRoom(night, ada.character);
        night.step(1 / 60);
        expect(readOwedItems(ada.player)).toEqual({});
        expect(readRanking(ada)?.waiting).toEqual([]);
        expect(countItem(ada.character, item)).toBe(start + owed);
    });

    it("keeps an owed item the game no longer has, and pays the rest", async () => {
        const night = await openPine();
        const [ada] = joinPlayers(night, ["ada"]);
        const authority = requireAuthority(night.world);
        setOwedItems(authority, ada.player, {
            "retired-item": 3,
            [HealItem.Bandage]: 2,
        });
        night.step(1 / 60);
        expect(readOwedItems(ada.player)).toEqual({ "retired-item": 3 });
        expect(countItem(ada.character, HealItem.Bandage)).toBe(2);
    });

    it("owes only the roll that does not fit, where two owed wins pay together", async () => {
        const night = await openPine();
        const now = readUnixSeconds(night.world);
        const items = findItemsRoll(now - hour);
        const more = findEmbersRoll(now - 3 * hour);
        restoreOwed(night, {
            ada: [win(more.atSeconds), win(items.atSeconds)],
        });
        const [ada] = joinPlayers(night, ["ada"]);
        const character = findCharacter(night.world, ada.player);
        const stash = findStash(night.world, ada.player);
        if (!character || !stash) throw new Error("No bag or stash.");
        fill(night, character);
        fill(night, stash);
        night.step(1.1);
        expect(readPurse(ada.player)).toBe(45 + more.count + 45);
        expect(readRanking(ada)?.waiting).toEqual(items.roll);
    });
});
