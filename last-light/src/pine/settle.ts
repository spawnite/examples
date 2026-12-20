import {
    addOrSetTrait,
    findCharacter,
    isEvery,
    readEvents,
    readPlayerId,
    readPlayers,
    readUnixSeconds,
    removeTrait,
    setTrait,
    type AuthoritativeStep,
    type DeepReadonly,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { composeBoard, type BoardResult } from "../board/rules";
import {
    composeResults,
    copyResults,
    readOwnColumns,
    readPlayersByAccount,
    writeRanking,
} from "../board/results";
import { readBoardEntries, readTallyNames } from "../board/tally";
import {
    BoardFight,
    BoardRankingTrait,
    PineBoardTrait,
    type BoardMark,
    type BoardResults,
} from "../board/traits";
import { addMaterials, isMaterialName } from "../gathering/materials";
import { Material, type Materials } from "../gathering/resources";
import { findStash } from "../gathering/stash";
import { readHomeLevel } from "../group/group";
import { readActivityWindow } from "../night/activity";
import { oweItems, oweMaterials } from "../night/materials";
import {
    hasUnreapedSiegeCreatures,
    isRunning,
    SiegeStage,
    SiegeTrait,
} from "../night/siege";
import {
    copyOwed,
    findPinePost,
    PineBellTrait,
    writeBell,
    type OwedCache,
    type MarkLeader,
    type PineMark,
} from "./bell";
import { findPineSiege } from "./event";
import {
    PineArrivalTrait,
    PineEndedEvent,
    PineEventTrait,
    PineReapPendingTrait,
} from "./eventTrait";
import { CacheShare, composePineCache, type PineCache } from "./pay";
import { isRollPaid, rollPine, type RolledStack } from "./roll";
import { PineEnd } from "./rules";
import { isWithinDay } from "../rules/rolling";
import { countPlayerOutcome } from "../board/playerCounts";
import { PineReceiptTrait } from "./receipt";

//  The Pine's settlement on the room (N3-13, N3-15, N3-22, N3-x3, R2-7,
//  K-8, M-6): at each end the event emits, each counted player in the room
//  is paid a cache of embers by the player's highest opened ring, and on
//  a win's full or half cache one roll; the board's results, which pay
//  nothing, go on the post and to each player's page, and a win writes
//  the mark.

/** The game second the Pine's boss arrived at in `siege`, or -1 before. */
export const readBossAtSeconds = (siege: Entity) =>
    siege.get(PineArrivalTrait)?.bossAtSeconds ?? -1;

/** Keeps the post's board to the bell's mark, every page's copy. */
function keepBoardMark(step: AuthoritativeStep, post: Entity) {
    const mark = post.get(PineBellTrait)?.mark;
    if (!mark) return;
    const board = post.get(PineBoardTrait);
    if (
        board &&
        board.mark.wins === mark.wins &&
        board.mark.lastWinAtSeconds === mark.lastWinAtSeconds
    )
        return;
    addOrSetTrait(step, post, PineBoardTrait, {
        results: board?.results ? copyResults(board.results) : null,
        mark: copyMark(mark),
    });
}

/** `mark` as every page's copy holds it: each leader's name and column,
 *  never the account the world's record keeps. */
const copyMark = (
    mark: DeepReadonly<PineMark> | DeepReadonly<BoardMark>,
): BoardMark => ({
    wins: mark.wins,
    lastWinAtSeconds: mark.lastWinAtSeconds,
    leaders: mark.leaders.map(({ column, name }) => ({ column, name })),
});

/** At the next ring, the last event's results leave the post and every
 *  player's screen (R2-7). */
function clearAtRing(step: AuthoritativeStep, post: Entity, siege: Entity) {
    const record = siege.get(SiegeTrait);
    if (!record || !isRunning(siege) || record.stage !== SiegeStage.Ready)
        return;
    const board = post.get(PineBoardTrait);
    if (!board?.results) return;
    setTrait(step, post, PineBoardTrait, {
        results: null,
        mark: copyMark(board.mark),
    });
    for (const player of readPlayers(step.world))
        if (player.get(BoardRankingTrait)?.results?.fight === BoardFight.Pine)
            removeTrait(step, player, BoardRankingTrait);
}

/** The Pine's settlement's step, after the event's own: clears the last
 *  results at a ring, and pays each end. */
export function settlePine(step: AuthoritativeStep) {
    const post = findPinePost(step.world);
    if (!post) return;
    const siege = findPineSiege(step.world);
    if (siege?.has(PineReapPendingTrait)) {
        // Leave the end unread until the reap records the killing hits.
        if (hasUnreapedSiegeCreatures(step.world, siege)) return;
        removeTrait(step, siege, PineReapPendingTrait);
    }
    keepBoardMark(step, post);
    if (siege) clearAtRing(step, post, siege);
    const ends = readEvents(step, PineEndedEvent);
    //  What a player back is owed pays before a new end, oldest first.
    if (ends.length > 0 || isEvery(step, owedCheckSeconds)) payOwed(step, post);
    for (const { entity, record } of ends) {
        payPine(step, post, entity, record);
        markSettled(step, entity);
    }
}

/** Marks the Pine's siege `source` settled, in the step its end pays, so
 *  a page that holds the siege reads the receipt and board as final: a
 *  called-off end, which pays nothing, too. A restart's settle, emitted on
 *  the post, has no siege to mark. */
function markSettled(step: AuthoritativeStep, source: Entity | null) {
    const record = source?.has(PineEventTrait) && source.get(SiegeTrait);
    if (!source || !record || record.isSettled) return;
    setTrait(step, source, SiegeTrait, { ...record, isSettled: true });
}

/** Seconds between two looks for an away player back in the room. */
const owedCheckSeconds = 1;

/** What `oweAway` reads. */
interface AwayOptions {
    ending: PineEnding;
    paid: readonly PaidPlayer[];
    bossWindow: number;
    atSeconds: number;
}

/** Owes each counted player away at the end the settlement the room could
 *  not pay, on the bell's record, after any the player is owed already, so
 *  a later return pays what an immediate settlement would have. The level
 *  is the one the settlement read, the player's home's at the end. */
function oweAway(
    step: AuthoritativeStep,
    post: Entity,
    { ending, paid, bossWindow, atSeconds }: AwayOptions,
) {
    const bell = post.get(PineBellTrait);
    if (!bell) return;
    const owed = copyOwed(bell.owed);
    let isChanged = false;
    for (const { account, player, level } of paid) {
        if (player) continue;
        const next: OwedCache = {
            atSeconds,
            end: ending.end,
            wavesDone: ending.wavesDone,
            windows: ending.windows[account] ?? 0,
            bossWindow,
            level,
        };
        if (readOwedCache(next).embers <= 0) continue;
        owed[account] = [...(owed[account] ?? []), next];
        isChanged = true;
    }
    if (isChanged) writeBell(step, post, { ...bell, owed });
}

/** The cache `owed` pays, read at the event's own level. */
const readOwedCache = (owed: Readonly<OwedCache>) =>
    composePineCache({
        end: owed.end,
        wavesDone: owed.wavesDone,
        level: owed.level,
        windows: owed.windows,
        isCounted: true,
        bossWindow: owed.bossWindow < 0 ? Infinity : owed.bossWindow,
    });

/** Pays each owed player back in the room every cache owed, oldest first,
 *  and drops each one 20 hours past its event unpaid. The board was the
 *  players' in the room at the end. */
function payOwed(step: AuthoritativeStep, post: Entity) {
    const bell = post.get(PineBellTrait);
    if (!bell || Object.keys(bell.owed).length === 0) return;
    const nowSeconds = readUnixSeconds(step);
    const players = readPlayersByAccount(step.world);
    const owed = copyOwed(bell.owed);
    let isChanged = false;
    for (const account in owed) {
        const kept = owed[account].filter((each) => {
            if (isWithinDay(each.atSeconds, nowSeconds)) return true;
            console.info(
                `The Pine's cache owed to ${account} from its ${each.end} end lapsed unpaid, 20 hours on.`,
            );
            return false;
        });
        if (kept.length !== owed[account].length) isChanged = true;
        const player = players.get(account);
        if (kept.length === 0 || !player) {
            if (kept.length === 0) delete owed[account];
            else owed[account] = kept;
            continue;
        }
        delete owed[account];
        isChanged = true;
        payOwedTo(step, player, account, kept, nowSeconds);
    }
    if (isChanged) writeBell(step, post, { ...bell, owed });
}

/** Pays `player`, of `account`, each of `caches`, oldest first, each
 *  win's roll as the event's own seed rolls it, and shows the player what
 *  they came to and the last event they are for. */
function payOwedTo(
    step: AuthoritativeStep,
    player: PlayerEntity,
    account: string,
    caches: readonly OwedCache[],
    nowSeconds: number,
) {
    let total = 0;
    const rolled: RolledStack[] = [];
    const stashedAll: RolledStack[] = [];
    const waitingAll: RolledStack[] = [];
    let last: { owed: OwedCache; cache: PineCache } | undefined;
    //  Each event pays on its own, from its own seed.
    for (const owed of caches) {
        const cache = readOwedCache(owed);
        total += cache.embers;
        const roll = isRollPaid(cache)
            ? rollPine({
                  embers: cache.embers,
                  level: owed.level,
                  atSeconds: owed.atSeconds,
                  account,
              })
            : null;
        const paid = payAward(step, player, cache.embers, roll?.stacks ?? []);
        if (roll) countPlayerOutcome(step, { player, outcome: "pineWins" });
        rolled.push(...(roll?.stacks ?? []));
        stashedAll.push(...paid.stashed);
        waitingAll.push(...paid.waiting);
        last = { owed, cache };
    }
    if (!last) return;
    writeRanking(step, player, {
        results: {
            fight: BoardFight.Pine,
            end: last.owed.end,
            seconds: 0,
            counted: 0,
            columns: [],
        },
        own: [],
        embers: total,
        //  One event's label never names several events' total.
        share: caches.length > 1 ? CacheShare.Several : last.cache.share,
        roll: mergeStacks(rolled),
        stashed: mergeStacks(stashedAll),
        waiting: mergeStacks(waitingAll),
        //  No card shows a receipt paid on return, so no cue rides it.
        rollTier: "",
        endedAtSeconds: nowSeconds,
        owedFromSeconds: last.owed.atSeconds,
    });
    console.info(
        `The Pine paid ${readPlayerId(player)} on return ${caches.length === 1 ? "the cache" : `${caches.length} caches`} owed, the last from its ${last.owed.end} end.`,
    );
}

/** `stacks` merged by item, in the order each first came. */
function mergeStacks(stacks: readonly RolledStack[]): RolledStack[] {
    const merged = new Map<string, number>();
    for (const { item, count } of stacks)
        merged.set(item, (merged.get(item) ?? 0) + count);
    return [...merged].map(([item, count]) => ({ item, count }));
}

/** Where `payAward` put a roll's stacks that missed the bag. */
interface PaidAward {
    stashed: RolledStack[];
    waiting: RolledStack[];
}

/** Pays `player` `embers` and the stacks of `roll`. Embers go into the
 *  purse, which has no limit. Each other stack goes into the bag, then
 *  into the player's stash, whose chest stands on the plaza, and what fits
 *  neither is owed and reaches the bag when it has room, so a win's pay is
 *  neither lost nor swapped. */
function payAward(
    step: AuthoritativeStep,
    player: PlayerEntity,
    embers: number,
    roll: readonly RolledStack[],
): PaidAward {
    const character = findCharacter(step.world, player);
    const stash = findStash(step.world, player);
    const stashed: RolledStack[] = [];
    const waiting: RolledStack[] = [];
    const owedMaterials: Materials = {};
    const owedItems: RolledStack[] = [];
    let emberPay = embers;
    for (const { item, count } of roll) {
        if (item === Material.Ember) {
            emberPay += count;
            continue;
        }
        const bagged = character
            ? addItem(step, character, { item, count })
            : 0;
        const kept =
            bagged < count && stash
                ? addItem(step, stash, { item, count: count - bagged })
                : 0;
        if (kept > 0) stashed.push({ item, count: kept });
        const left = count - bagged - kept;
        if (left === 0) continue;
        waiting.push({ item, count: left });
        if (isMaterialName(item))
            owedMaterials[item] = (owedMaterials[item] ?? 0) + left;
        else owedItems.push({ item, count: left });
    }
    addMaterials(step, player, { [Material.Ember]: emberPay });
    if (Object.keys(owedMaterials).length > 0)
        oweMaterials(step, player, owedMaterials);
    if (owedItems.length > 0) oweItems(step, player, owedItems);
    return { stashed, waiting };
}

/** One counted player's settlement. */
interface PaidPlayer {
    account: string;
    player: PlayerEntity | undefined;
    level: number;
    cache: PineCache;
}

/** What an end hands the pay, as `PineEndedEvent` carries it. */
interface PineEnding {
    end: PineEnd;
    wavesDone: number;
    counted: readonly string[];
    windows: Readonly<Record<string, number>>;
}

/** Pays `ending`, emitted on `source`: the event's siege, or the post
 *  for a restart's settle, whose tally a restart lost. */
function payPine(
    step: AuthoritativeStep,
    post: Entity,
    source: Entity | null,
    ending: PineEnding,
) {
    if (ending.end === PineEnd.CalledOff) return;
    const world = step.world;
    const nowSeconds = readUnixSeconds(step);
    const siege = source?.has(PineEventTrait) ? source : null;
    const firstWave = siege?.get(PineEventTrait)?.firstWaveAtSeconds ?? -1;
    const endedAtSeconds = siege?.get(SiegeTrait)?.endedAtSeconds;
    const bossAt = siege ? readBossAtSeconds(siege) : -1;
    const bossWindow =
        bossAt >= 0 ? readActivityWindow(firstWave, bossAt) : Infinity;
    const players = readPlayersByAccount(world);
    const paid: PaidPlayer[] = ending.counted.map((account) => {
        const player = players.get(account);
        const level = readHomeLevel(world, account);
        return {
            account,
            player,
            level,
            cache: composePineCache({
                end: ending.end,
                wavesDone: ending.wavesDone,
                level,
                windows: ending.windows[account] ?? 0,
                isCounted: true,
                bossWindow,
            }),
        };
    });
    //  A restart's settle has no siege, so no tally: every column at 0.
    const board = composeBoard(readBoardEntries(siege ?? post, ending.counted));
    //  A player away is owed the cache on the bell's record, paid on the
    //  player's return; the board is the players' in the room.
    const results = composeResults({
        fight: BoardFight.Pine,
        end: ending.end,
        seconds: readFightSeconds(siege),
        board,
        counted: ending.counted.length,
        players,
        names: readTallyNames(siege ?? post),
    });
    let fullCaches = 0;
    for (const { account, player, level, cache } of paid) {
        if (!player) continue;
        const roll = isRollPaid(cache)
            ? rollPine({
                  embers: cache.embers,
                  level,
                  atSeconds: nowSeconds,
                  account,
              })
            : null;
        const stacks = roll?.stacks ?? [];
        const award = payAward(step, player, cache.embers, stacks);
        if (roll) countPlayerOutcome(step, { player, outcome: "pineWins" });
        if (cache.share === CacheShare.Full) fullCaches++;
        if (endedAtSeconds !== undefined && endedAtSeconds >= 0)
            addOrSetTrait(step, player, PineReceiptTrait, {
                endedAtSeconds,
                embers: cache.embers,
                roll: stacks.map((stack) => ({ ...stack })),
                waiting: award.waiting.map((stack) => ({ ...stack })),
                rollTier: roll?.tier ?? "",
            });
        writeRanking(step, player, {
            results: copyResults(results),
            own: readOwnColumns(board, account),
            embers: cache.embers,
            share: cache.share,
            roll: stacks,
            stashed: award.stashed,
            waiting: award.waiting,
            rollTier: roll?.tier ?? "",
            endedAtSeconds: nowSeconds,
            owedFromSeconds: -1,
        });
    }
    oweAway(step, post, {
        ending,
        paid,
        bossWindow: Number.isFinite(bossWindow) ? bossWindow : -1,
        atSeconds: nowSeconds,
    });
    if (ending.end === PineEnd.Held)
        markWin(step, post, results, board, nowSeconds);
    addOrSetTrait(step, post, PineBoardTrait, {
        results,
        mark: copyMark(
            post.get(PineBellTrait)?.mark ?? {
                wins: 0,
                lastWinAtSeconds: -1,
                leaders: [],
            },
        ),
    });
    console.info(
        `The Pine paid ${fullCaches} full caches of ${ending.counted.length} counted at its ${ending.end} end.`,
    );
}

/** Seconds from `siege`'s first wave to its end, or 0 where unknown. */
function readFightSeconds(siege: Entity | null) {
    const pine = siege?.get(PineEventTrait);
    if (!pine || pine.firstWaveAtSeconds < 0 || pine.endedAtSeconds < 0)
        return 0;
    return Math.max(pine.endedAtSeconds - pine.firstWaveAtSeconds, 0);
}

/** M-6: a win adds one to the world's count, dates it, and puts its
 *  leader in each column on the mark, a column nobody led left off. */
function markWin(
    step: AuthoritativeStep,
    post: Entity,
    results: BoardResults,
    board: BoardResult,
    nowSeconds: number,
) {
    const bell = post.get(PineBellTrait);
    if (!bell) return;
    const leaders: MarkLeader[] = [];
    board.columns.forEach(({ column, lines }, index) => {
        const leader = lines[0];
        if (!leader) return;
        leaders.push({
            column,
            account: leader.account,
            name: results.columns[index]?.lines[0]?.name ?? "",
        });
    });
    writeBell(step, post, {
        ...bell,
        mark: {
            wins: bell.mark.wins + 1,
            lastWinAtSeconds: nowSeconds,
            leaders,
        },
    });
}
