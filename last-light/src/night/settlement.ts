import { scaleStoredAmounts, scaleStoredCount } from "../gathering/unitScale";
import {
    addOrSetTrait,
    createAdded,
    createChanged,
    createQuery,
    defineSave,
    defineTrait,
    Or,
    readEach,
    readPlayerId,
    readPlayers,
    readUnixSeconds,
    Reach,
    setTrait,
    spawn,
    TransformTrait,
    findCharacter,
    type AuthoritativeStep,
    type DeepReadonly,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { addItem, findItem } from "@spawnite/engine/inventory";
import { z } from "@spawnite/schema";
import { Material, type Materials } from "../gathering/resources";
import { writeRankingWaiting } from "../board/results";
import { BoardRankingTrait } from "../board/traits";
import { isPineSiege } from "../pine/eventTrait";
import { PineReceiptTrait } from "../pine/receipt";
import type { RolledStack } from "../pine/roll";
import { GroupTrait, setGroupRecord } from "../group/group";
import { NightDifficulty, readHeldDifficulties } from "./difficulty";
import { noteFind, readNightReturns, readNightShare } from "./pay";
import { isRestingLevel, restSeconds } from "./rest";
import { maskWaves } from "./activity";
import { convertResinAmounts, dropRetiredMaterials } from "../gathering/kinds";
import { LanternTrait, resumeFuelClock } from "../lantern/lantern";
import { countHeldNight, raiseLevel } from "../lantern/levels";
import { type LanternLight } from "./lanterns";
import { restorePick } from "./list";
import {
    addMaterials,
    markDropped,
    oweMaterials,
    readOwedItems,
    readStillOwed,
    setOwedItems,
    readDroppedLevels,
    readOwed,
    setOwed,
    sumMaterials,
} from "./materials";
import {
    isRunning,
    isSiegeEndStage,
    readStageOutcome,
    SiegeRosterTrait,
    SiegeStage,
    SiegeTrait,
    spawnSealedRoster,
    fuelPauseSeconds,
    isFuelPausedByNight,
    type SiegeEndStage,
    type SiegeRecord,
} from "./siege";
import {
    NightOutcome,
    copyNightRecord,
    NightRecordTrait,
    NightRole,
    readListAccounts,
    readNightId,
    readRole,
    type NightDeposit,
    type NightRecordFields,
    type NightSource,
} from "./record";
import { writeNightResult } from "./result";
import { readPaidPot } from "./ringing";
import { nightBackstopSeconds, readNightRow } from "./table";
import {
    countPlayerOutcome,
    oweNightHelp,
    payOwedNightHelp,
} from "../board/playerCounts";

//  How a night ends, once `siege.ts` has said which end it met (D2): what
//  it pays and to whom, read from the night's record alone. Held: a rise raises the lantern, spending its spark and
//  the stake, and a replay raises nothing; each member on the list wins
//  the record's pot whole, half of it on a replay, and each helper a
//  quarter of that, owed to the account of anyone away. Each member also
//  wins the level's first drop. Lost: the pot lost, a tenth of the stake
//  kept and the rest back, and from the night to level 4 the bell's rest. Interrupted, by a restart or
//  the stalled night's backstop: everything put in back, nothing raised,
//  paid or spent. The spark stays the group's until a rise spends it.
//  The world's record keeps
//  every night's record until it is settled, and how each of tonight's
//  nights ended, so a restart pays each once and rings no bell twice.

/** A night's record as the world's record keeps it: the record the bell
 *  wrote, where its lantern stands, and whether it was settled. */
export interface LedgerNight extends NightRecordFields {
    /** The night's number. */
    night: number;
    x: number;
    z: number;
    /** The night table's row it fought; 0 in a record from before it was
     *  kept, which a restart reads as the level above its lantern's. */
    level: number;
    difficulty: NightDifficulty;
    isSettled: boolean;
}

/** A drop a defender away at the hold is owed, and the level of the
 *  held night it is the drop of, which pays a player once; 0 for a drop
 *  no level names, which pays whole. */
export interface OwedDrop {
    level: number;
    drop: Materials;
    /** The held night's record id, by which the player's result card
     *  names what the drop paid; absent in a ledger kept before it. */
    night?: string;
}

/** A night as a trait's read holds it. */
type ReadNight = DeepReadonly<LedgerNight>;

/** Nothing owed, as a fresh world holds it. */
const noneOwed: Record<string, Materials> = {};
const noDrops: Record<string, OwedDrop[]> = {};

/** The world's night ledger, on the world and the room's alone: what is
 *  owed to players away when their night settled, by player id, and the
 *  drops they are owed, one a held night; and the night records a restart
 *  left, to settle or to stand again. */
export const NightLedgerTrait = defineTrait(
    "nightLedger",
    {
        owed: () => ({ ...noneOwed }),
        drops: () => ({ ...noDrops }),
        nights: () => [] as LedgerNight[],
    },
    { reach: Reach.Authority },
);

type Ledger = DeepReadonly<{
    owed: Record<string, Materials>;
    drops: Record<string, OwedDrop[]>;
    nights: LedgerNight[];
}>;

const emptyLedger: Ledger = {
    owed: {},
    drops: {},
    nights: [],
};

const readLedger = (world: World): Ledger =>
    world.get(NightLedgerTrait) ?? emptyLedger;

/** Whether the room came back with nights, settled or not, that its next
 *  step takes off the ledger and stands again. */
export const isNightRestorePending = (world: World) =>
    readLedger(world).nights.length > 0;

/** Writes `ledger` on the world, as plain copies. */
function writeLedger(step: AuthoritativeStep, ledger: Ledger) {
    addOrSetTrait(step, step.world, NightLedgerTrait, copyLedger(ledger));
}

const copyNight = (night: ReadNight): LedgerNight => ({
    ...copyNightRecord(night),
    night: night.night,
    x: night.x,
    z: night.z,
    level: night.level,
    difficulty: night.difficulty,
    isSettled: night.isSettled,
});

const copyByAccount = <Read, Value>(
    values: Readonly<Record<string, Read>>,
    copy: (value: Read) => Value,
): Record<string, Value> =>
    Object.fromEntries(
        Object.entries(values).map(([account, value]) => [
            account,
            copy(value),
        ]),
    );

const copyLedger = (ledger: Ledger) => ({
    owed: copyByAccount(ledger.owed, (owed) => ({ ...owed })),
    drops: copyByAccount(ledger.drops, (owed) =>
        owed.map(({ level, drop, night }) => ({
            level,
            drop: { ...drop },
            ...(night !== undefined && { night }),
        })),
    ),
    nights: ledger.nights.map(copyNight),
});

const sieges = createQuery(SiegeTrait, SiegeRosterTrait);

/** `siege`'s night as the world's record keeps it: its record and where it
 *  stands; undefined for a siege with no record. */
function readSiegeNight(siege: Entity): ReadNight | undefined {
    const record = siege.get(SiegeTrait);
    const night = siege.get(NightRecordTrait);
    if (!record || !night) return undefined;
    const at = siege.get(TransformTrait)?.position;
    return {
        ...night,
        night: record.night,
        x: at?.x ?? 0,
        z: at?.z ?? 0,
        level: record.level,
        difficulty: record.difficulty,
        isSettled: record.isSettled,
    };
}

/** Settles each siege that ended this step, and pays each player back in
 *  the room what the player is owed. The Pine's settles in its own step,
 *  `settlePine`, as it pays. */
export function settleNights(
    step: AuthoritativeStep,
    lanterns: readonly LanternLight[],
) {
    readEach(step.world, sieges, ([record], siege) => {
        if (record.isSettled || isRunning(siege) || isPineSiege(siege)) return;
        settleSiege(step, siege, lanterns);
    });
    settleOwed(step);
}

/** Pays `siege`'s end, once, from its record. */
function settleSiege(
    step: AuthoritativeStep,
    siege: Entity,
    lanterns: readonly LanternLight[],
) {
    const record = siege.get(SiegeTrait);
    if (!record || !isSiegeEndStage(record.stage)) return;
    const night = readSiegeNight(siege);
    //  The record's outcome, as the restart reads it: one still running
    //  is an interruption there too. A siege with none ends at its stage.
    const outcome = !night
        ? readStageOutcome(record.stage)
        : night.outcome === NightOutcome.Running
          ? NightOutcome.Interrupted
          : night.outcome;
    //  The stage the record says it ended at, which the board and every
    //  page read beside what it paid.
    const stage = night ? readOutcomeStage(outcome) : record.stage;
    //  The clock runs again before a held rise fills the tank, so the fill
    //  stands whole (N14-01).
    resumeNightFuel(step, { ...record, stage });
    if (night) {
        const lantern = lanterns.find(
            ({ entity }) => entity === record.lantern,
        );
        payNight(step, night, outcome, lantern?.entity);
        if (outcome === NightOutcome.Lost) {
            restBell(step, record);
            //  The retry opens on the lost night's choices.
            if (lantern)
                restorePick(step, lantern, {
                    isRise: night.isRise,
                    difficulty: record.difficulty,
                    boost: record.boost,
                });
        }
        const seconds =
            record.rungAtSeconds >= 0
                ? Math.max(readUnixSeconds(step) - record.rungAtSeconds, 0)
                : 0;
        //  The plate's rows and totals, with the board's three columns for
        //  its list (R2-7), for a night held or lost: an unfinished night
        //  shows no plate.
        if (
            record.sealedRoster &&
            (outcome === NightOutcome.Held || outcome === NightOutcome.Lost)
        )
            writeNightResult(step, siege, record.sealedRoster, {
                list: night.list,
                isHeld: outcome === NightOutcome.Held,
                wavesCleared: record.wavesCleared,
                waves: record.waves,
                kills: record.kills,
                lowestFlame: record.lowestFlame,
                seconds,
                potEach: readPaidPot(night.pot, night.isRise),
            });
        const written = siege.get(NightRecordTrait);
        if (written)
            setTrait(step, siege, NightRecordTrait, {
                ...copyNightRecord(written),
                outcome,
            });
    }
    setTrait(step, siege, SiegeTrait, { ...record, stage, isSettled: true });
}

/** Pays `night`'s end at `outcome`, as its record says, at its lantern,
 *  `lantern`, where it still stands. A hold raises a rise and counts a replay at the lantern, pays
 *  each member the pot and each helper a quarter of it, and owes each
 *  member the level's first drop. */
function payNight(
    step: AuthoritativeStep,
    night: ReadNight,
    outcome: NightOutcome,
    lantern: Entity | undefined,
) {
    const accounts = readListAccounts(night.list);
    const members = readRole(night.list, NightRole.Member);
    if (outcome === NightOutcome.Held) {
        if (lantern && night.isRise)
            raiseLevel(step, lantern, accounts, readUnixSeconds(step));
        else if (lantern) countHeldNight(step, lantern, accounts);
        if (lantern) noteDayHold(step, lantern, night);
        for (const { account, role } of night.list) {
            payBack(step, account, {
                [Material.Ember]:
                    readNightShare(night, outcome, account)?.pot ?? 0,
            });
            if (role === NightRole.Helper) countNightHelp(step, account);
        }
        const row = readNightRow(night.level);
        awardDrops(step, members, row.level, row.drop, night.id);
    }
    //  A held rise keeps the stake, a loss a tenth of it, rounded up.
    for (const [account, back] of readNightReturns(night, outcome))
        payBack(step, account, back);
}

/** Rests the bell of `record`'s lantern's group after a lost night from
 *  level 4, `restSeconds` from the night's end, so the group's record
 *  keeps it through a room's restart. */
function restBell(
    step: AuthoritativeStep,
    record: Pick<SiegeRecord, "lantern" | "level" | "endedAtSeconds">,
) {
    const group = record.lantern?.get(LanternTrait)?.group;
    if (!group?.has(GroupTrait) || !isRestingLevel(record.level)) return;
    const endedAt =
        record.endedAtSeconds >= 0
            ? record.endedAtSeconds
            : readUnixSeconds(step);
    setGroupRecord(step, group, { restEndsAtSeconds: endedAt + restSeconds });
}

/** Notes on `lantern`'s group a held night's use of its world day: the
 *  rise's where the bell called a rise, and the replay's otherwise, with
 *  the difficulty it held its night at, which opens the next one on that
 *  night. */
function noteDayHold(
    step: AuthoritativeStep,
    lantern: Entity,
    night: Pick<ReadNight, "level" | "difficulty" | "isRise">,
) {
    const group = lantern.get(LanternTrait)?.group;
    const held = group?.get(GroupTrait);
    if (!group || !held) return;
    const nowSeconds = readUnixSeconds(step);
    setGroupRecord(
        step,
        group,
        night.isRise
            ? { riseHeldAtSeconds: nowSeconds }
            : {
                  replayHeldAtSeconds: nowSeconds,
                  heldDifficulties: readHeldDifficulties(
                      held,
                      night.level,
                      night.difficulty,
                  ),
              },
    );
}

/** Resumes the tank's clock a ward night paused (M-5): its stamp
 *  moves later by the night's length to its end, up to the night's
 *  scheduled end, the backstop, or for a held night the backstop and its
 *  last wave's settle. Time a stalled room ran past either runs on the
 *  tank. */
function resumeNightFuel(
    step: AuthoritativeStep,
    record: Pick<SiegeRecord, "lantern" | "stage" | "endedAtSeconds">,
) {
    if (!record.lantern) return;
    resumeFuelClock(
        step,
        record.lantern,
        record.endedAtSeconds,
        record.stage === SiegeStage.Held
            ? fuelPauseSeconds
            : nightBackstopSeconds,
    );
}

/** Lets the clock run again for each lantern no home night pauses, as a
 *  restart leaves one whose night the room lost: the time from its bell,
 *  up to the backstop, as the restart settles that night as a retreat.
 *  It reads every lantern on a room's first step and on a step a siege
 *  went, and otherwise only the lanterns written since the last step, so
 *  an idle room walks none of them. */
export function resumeIdleFuel(step: AuthoritativeStep) {
    const world = step.world;
    //  A siege gone since the last step, whatever started beside it: one
    //  of last step's sieges no longer stands.
    let isSiegeGone = !standingSieges.has(world);
    const last = standingSieges.get(world) ?? new Set<Entity>();
    standingSieges.set(world, last);
    let kept = 0;
    readEach(world, siegeEntities, (_traits, siege) => {
        if (last.has(siege)) kept++;
    });
    if (kept < last.size) isSiegeGone = true;
    last.clear();
    readEach(world, siegeEntities, (_traits, siege) => {
        last.add(siege);
    });
    idleLanterns.length = 0;
    //  Read each step, so the writes it tracks are this step's alone.
    readEach(world, writtenLanterns, ([record], entity) => {
        if (record.pausedAtSeconds >= 0) idleLanterns.push(entity);
    });
    if (isSiegeGone) {
        idleLanterns.length = 0;
        readEach(world, pausedLanterns, ([record], entity) => {
            if (record.pausedAtSeconds >= 0) idleLanterns.push(entity);
        });
    }
    for (const entity of idleLanterns) {
        if (isFuelPausedByNight(step.world, entity)) continue;
        resumeFuelClock(
            step,
            entity,
            readUnixSeconds(step),
            nightBackstopSeconds,
        );
    }
}

const pausedLanterns = createQuery(LanternTrait);
const Added = createAdded();
const Changed = createChanged();
//  A lantern a load added or a write set since the last read.
const writtenLanterns = createQuery(
    Or(Added(LanternTrait), Changed(LanternTrait)),
    LanternTrait,
);
const siegeEntities = createQuery(SiegeTrait);
//  The sieges that stood at each world's last step.
const standingSieges = new WeakMap<World, Set<Entity>>();
//  This step's paused lanterns, written in place.
const idleLanterns: Entity[] = [];

/** Settles what a restart left, before tonight's bells and orders: each
 *  night record not yet settled as it says it ended, and one still
 *  running as an interruption, everything put in back and owed until the
 *  player is back. Each of tonight's nights
 *  gets its siege back as it ended, so its bell rings no second siege; a
 *  night of another number is over. */
export function settleRestarts(
    step: AuthoritativeStep,
    tonight: { number: number; isNight: boolean },
    lanterns: readonly LanternLight[],
) {
    const ledger = readLedger(step.world);
    if (ledger.nights.length === 0) return;
    writeLedger(step, { ...ledger, nights: [] });
    const ended: ReadNight[] = [];
    for (const night of ledger.nights) {
        if (night.isSettled) {
            ended.push(night);
            continue;
        }
        const outcome =
            night.outcome === NightOutcome.Running
                ? NightOutcome.Interrupted
                : night.outcome;
        const lantern = findLanternAt(lanterns, night);
        payNight(step, night, outcome, lantern?.entity);
        if (outcome === NightOutcome.Lost)
            restBell(step, {
                lantern: lantern?.entity ?? null,
                level: night.level,
                endedAtSeconds: -1,
            });
        ended.push({ ...night, outcome, isSettled: true });
    }
    if (!tonight.isNight) return;
    for (const night of ended) {
        if (night.night !== tonight.number) continue;
        const lantern = findLanternAt(lanterns, night);
        if (!lantern) continue;
        const stage = readOutcomeStage(night.outcome);
        spawn(step, {
            position: [lantern.x, lantern.y, lantern.z],
            traits: [
                SiegeTrait({
                    lantern: lantern.entity,
                    night: night.night,
                    level: night.level > 0 ? night.level : lantern.level + 1,
                    difficulty: night.difficulty,
                    stage,
                    flame: stage === SiegeStage.Lost ? 0 : 100,
                    isSettled: true,
                    //  The list's size and the settling's second, as any
                    //  ended night keeps them.
                    defenders: Math.max(night.list.length, 1),
                    endedAtSeconds: readUnixSeconds(step),
                    sealedRoster: spawnSealedRoster(
                        step,
                        readListAccounts(night.list),
                        night.id,
                    ),
                }),
                SiegeRosterTrait(),
                NightRecordTrait(copyNightRecord(night)),
            ],
        });
    }
}

/** The siege stage a settled night's record stands again at. */
const readOutcomeStage = (outcome: NightOutcome): SiegeEndStage =>
    outcome === NightOutcome.Held
        ? SiegeStage.Held
        : outcome === NightOutcome.Lost
          ? SiegeStage.Lost
          : SiegeStage.Retreat;

/** The lantern of `lanterns` standing where `night`'s did. */
const findLanternAt = (
    lanterns: readonly LanternLight[],
    night: { x: number; z: number },
) =>
    lanterns.find(
        ({ x, z }) =>
            Math.abs(x - night.x) < 0.5 && Math.abs(z - night.z) < 0.5,
    );

/** Owes each of `accounts` this held night's `drop`, the drop of
 *  `level`, on the world's ledger; `settleOwed`, the same step, pays a
 *  player in the room each owed drop, oldest first. A player away is paid
 *  on return. Every held night is owed: only the player's own record,
 *  which an away player's room does not hold, says whether the level's
 *  drop paid the player before. */
function awardDrops(
    step: AuthoritativeStep,
    accounts: readonly string[],
    level: number,
    drop: DeepReadonly<Materials>,
    night: string,
) {
    if (accounts.length === 0) return;
    const ledger = readLedger(step.world);
    const drops = { ...ledger.drops };
    for (const account of accounts)
        drops[account] = [
            ...(drops[account] ?? []),
            { level, drop: { ...drop }, night },
        ];
    writeLedger(step, { ...ledger, drops });
}

/** Pays `player` `owed`'s drop, the first time the player holds a night of
 *  its level in this world, and marks the level paid (M-40). A drop of a
 *  level already paid pays nothing; one of no level pays whole. */
function payDrop(
    step: AuthoritativeStep,
    player: PlayerEntity,
    owed: DeepReadonly<OwedDrop>,
) {
    if (owed.level > 0 && readDroppedLevels(player).includes(owed.level))
        return;
    refundMaterials(step, player, { ...owed.drop });
    if (owed.level > 0) markDropped(step, player, owed.level);
    if (owed.night)
        noteFind(step, step.world, readPlayerId(player), owed.night, owed.drop);
}

/** The player in the room whose id is `account`, or undefined. */
const findPlayer = (world: World, account: string) =>
    account === ""
        ? undefined
        : readPlayers(world).find((player) => readPlayerId(player) === account);

/** Pays `account` `amounts`: to a player in the room as a pay is, owed on
 *  the player's own record where the bag is full, and owed on the world's
 *  ledger for a player away. */
export function payBack(
    step: AuthoritativeStep,
    account: string,
    amounts: DeepReadonly<Materials>,
) {
    if (account === "" || countMaterials(amounts) === 0) return;
    const player = findPlayer(step.world, account);
    if (player) {
        refundMaterials(step, player, amounts);
        return;
    }
    const ledger = readLedger(step.world);
    writeLedger(step, {
        ...ledger,
        owed: {
            ...ledger.owed,
            [account]: sumMaterials(ledger.owed[account] ?? {}, amounts),
        },
    });
}

/** Credits a held night to its helper, owed on the ledger while away. */
function countNightHelp(step: AuthoritativeStep, account: string) {
    const player = findPlayer(step.world, account);
    if (player) {
        countPlayerOutcome(step, { player, outcome: "nightsHelped" });
        return;
    }
    oweNightHelp(step, account);
}

/** Moves what the ledger owes each player back in the room onto the
 *  player's own record, pays a drop the player is owed, and gives each
 *  player in the room what the player is owed, as far as the bag has
 *  room. */
export function settleOwed(step: AuthoritativeStep) {
    const ledger = readLedger(step.world);
    const players = readPlayers(step.world);
    if (Object.keys(ledger.owed).length > 0) {
        const left = { ...ledger.owed };
        for (const player of players) {
            const owed = left[readPlayerId(player)];
            if (!owed) continue;
            oweMaterials(step, player, owed);
            delete left[readPlayerId(player)];
        }
        if (Object.keys(left).length !== Object.keys(ledger.owed).length)
            writeLedger(step, { ...ledger, owed: left });
    }
    const drops = readLedger(step.world).drops;
    if (Object.keys(drops).length > 0) {
        const left = { ...drops };
        for (const player of players) {
            const owed = left[readPlayerId(player)];
            if (!owed) continue;
            //  The oldest night first, as they were owed.
            for (const drop of owed) payDrop(step, player, drop);
            delete left[readPlayerId(player)];
        }
        if (Object.keys(left).length !== Object.keys(drops).length)
            writeLedger(step, { ...readLedger(step.world), drops: left });
    }
    payOwedNightHelp(step, players);
    for (const player of players) {
        const ranking = player.get(BoardRankingTrait);
        const receipt = player.get(PineReceiptTrait);
        const before =
            ranking?.waiting.length || receipt?.waiting.length
                ? readAllOwed(player)
                : null;
        payOwedItems(step, player);
        const owed = readOwed(player);
        if (countMaterials(owed) > 0) {
            const short = addMaterialsWithRemainder(step, player, owed);
            //  Nothing fitted: the debt stays as it was.
            if (countMaterials(short) !== countMaterials(owed))
                setOwed(step, player, short);
        }
        if (!before) continue;
        const after = readAllOwed(player);
        const boardWaiting = trimWaiting(ranking?.waiting, before, after);
        if (boardWaiting) writeRankingWaiting(step, player, boardWaiting);
        if (receipt) {
            const pineWaiting = trimWaiting(receipt.waiting, before, after);
            if (pineWaiting)
                setTrait(step, player, PineReceiptTrait, {
                    ...receipt,
                    roll: receipt.roll.map((stack) => ({ ...stack })),
                    waiting: pineWaiting,
                });
        }
    }
}

/** Everything `player` is owed, items and materials, by name. */
function readAllOwed(player: PlayerEntity): Record<string, number> {
    const all: Record<string, number> = { ...readOwedItems(player) };
    for (const [name, count] of Object.entries(readOwed(player)))
        all[name] = (all[name] ?? 0) + (count ?? 0);
    return all;
}

/** Takes what reached the pack this step off a waiting line, and never
 *  leaves more there than is still owed. Null while the line stays as is.
 *  ponytail: a debt of the same item from another pay is pooled with the
 *  roll's, so a delivery counts against the roll first; a debt kept per
 *  pay would tell them apart. */
function trimWaiting(
    held: readonly RolledStack[] | undefined,
    before: Readonly<Record<string, number>>,
    after: Readonly<Record<string, number>>,
) {
    if (!held?.length) return null;
    const waiting = readStillOwed(
        held.map(({ item, count }) => ({
            item,
            count:
                count - Math.max((before[item] ?? 0) - (after[item] ?? 0), 0),
        })),
        after,
        {},
    );
    const isSame =
        waiting.length === held.length &&
        waiting.every(({ count }, index) => count === held[index].count);
    return isSame ? null : waiting;
}

/** Gives `player` the rolled items owed, as far as the bag has room. An
 *  item the game no longer has stays owed, and holds up no other. */
function payOwedItems(step: AuthoritativeStep, player: PlayerEntity) {
    const owed = readOwedItems(player);
    const items = Object.keys(owed);
    if (items.length === 0) return;
    const character = findCharacter(step.world, player);
    if (!character) return;
    const left: Record<string, number> = {};
    let isPaid = false;
    for (const item of items) {
        const count = owed[item];
        const added = findItem(item)
            ? addItem(step, character, { item, count })
            : 0;
        if (added > 0) isPaid = true;
        if (added < count) left[item] = count - added;
    }
    if (isPaid) setOwedItems(step, player, left);
}

/** Puts `amounts` in `player`'s bag, and owes the player what does not
 *  fit: a refund's and a guardian's clear's pay alike. */
export function refundMaterials(
    step: AuthoritativeStep,
    player: PlayerEntity,
    amounts: Materials,
): Materials {
    const short = addMaterialsWithRemainder(step, player, amounts);
    if (countMaterials(short) > 0) oweMaterials(step, player, short);
    return short;
}

/** Pays `player` `amounts`, embers into the purse and the rest into the
 *  bag, and answers what did not fit. */
function addMaterialsWithRemainder(
    step: AuthoritativeStep,
    player: Entity,
    amounts: Materials,
): Materials {
    const added = addMaterials(step, player, amounts);
    const short: Materials = {};
    for (const [material, count] of Object.entries(amounts) as [
        keyof Materials,
        number,
    ][]) {
        const missing = count - (added[material] ?? 0);
        if (missing > 0) short[material] = missing;
    }
    return short;
}

/** How many of every material `amounts` holds together. */
const countMaterials = (amounts: Materials) =>
    Object.values(amounts).reduce(
        (sum: number, count) => sum + (count ?? 0),
        0,
    );

/** Whether `first` and `second` hold the same of every material. */
function isSameAmounts(
    first: Readonly<Record<string, number>>,
    second: Readonly<Record<string, number>>,
) {
    const names = new Set([...Object.keys(first), ...Object.keys(second)]);
    return [...names].every(
        (name) => (first[name] ?? 0) === (second[name] ?? 0),
    );
}

/** What a night dropped by its level while a ledger's drops named none,
 *  as records of version 2 and before hold it. */
const versionTwoDrops: readonly {
    level: number;
    drop: Readonly<Record<string, number>>;
}[] = [
    { level: 2, drop: { resin: 2 } },
    { level: 3, drop: { resin: 6, ember: 1 } },
    { level: 4, drop: { resin: 8, ember: 2 } },
    { level: 5, drop: { blackwood: 2, ember: 2 } },
    { level: 6, drop: { blackwood: 3, ember: 3 } },
    { level: 7, drop: { heartwood: 2, ember: 3 } },
    { level: 8, drop: { heartwood: 2, ember: 4 } },
    { level: 9, drop: { heartwood: 3, ember: 4 } },
    { level: 10, drop: { heartwood: 3, ember: 5 } },
    { level: 11, drop: { heartwood: 4, ember: 5 } },
    { level: 12, drop: { heartwood: 4, ember: 6 } },
];

/** The level whose night dropped `drop` then, or 0. */
const findVersionTwoLevel = (drop: Readonly<Record<string, number>>) =>
    versionTwoDrops.find((row) => isSameAmounts(row.drop, drop))?.level ?? 0;

const amount = z.int().check(z.positive());
const materialsSchema = z.partialRecord(z.enum(Material), amount);
const nightSchema = z.object({
    id: z.string(),
    night: z.int(),
    x: z.number(),
    z: z.number(),
    level: z.int().check(z.gte(0)),
    difficulty: z.enum(NightDifficulty),
    isRise: z.boolean(),
    isOpen: z.boolean(),
    pot: z.int().check(z.gte(0)),
    list: z.array(z.object({ account: z.string(), role: z.enum(NightRole) })),
    staker: z.string(),
    stake: materialsSchema,
    deposits: z.array(z.object({ account: z.string(), embers: amount })),
    sources: z.array(
        z.object({
            material: z.enum(Material),
            count: amount,
            from: z.string(),
        }),
    ),
    boostEmbers: z.int().check(z.gte(0)),
    outcome: z.enum(NightOutcome),
    isSettled: z.boolean(),
});

/** A night in flight as a version-5 ledger kept it. */
interface SavedRetreat {
    night: number;
    x: number;
    z: number;
    staker: string;
    stake: Record<string, number>;
    accounts: string[];
    members: string[];
}

/** One of tonight's ended nights as a version-5 ledger kept it. */
interface SavedEnded {
    night: number;
    x: number;
    z: number;
    stage: SiegeEndStage;
}

/** A version-5 night's fields the record kept beside it, empty. */
const readOldNight = (night: number, x: number, z: number) => ({
    id: `${readNightId(night, x, z, 0)}:v5`,
    night,
    x,
    z,
    level: 0,
    difficulty: NightDifficulty.Standard,
    isRise: false,
    isOpen: false,
    pot: 0,
    deposits: [] as NightDeposit[],
    sources: [] as NightSource[],
});

/** `owed` by account, each without its retired materials, and an account
 *  owed nothing else dropped. */
function dropRetiredOwed(owed: Record<string, Record<string, number>>) {
    return Object.fromEntries(
        Object.entries(owed)
            .map(
                ([account, amounts]) =>
                    [account, dropRetiredMaterials(amounts)] as const,
            )
            .filter(([, amounts]) => Object.keys(amounts).length > 0),
    );
}

/** `owed` by account, each account's resin as embers. */
const convertResinOwed = (owed: Record<string, Record<string, number>>) =>
    Object.fromEntries(
        Object.entries(owed).map(([account, amounts]) => [
            account,
            convertResinAmounts(amounts),
        ]),
    );

/** The night's ledger in the world's record: what players away are owed,
 *  and every night's record still standing: each in flight, which the next room
 *  settles as its record says it ended or as an interruption, and each of
 *  tonight's settled ones. A settlement's payments and its siege's end
 *  land in one checkpoint, so a restart never pays one twice and never
 *  pays half. */
export const ledgerSave = defineSave({
    scopes: ["world"],
    version: 10,
    migrations: {
        //  Version 1 kept the UTC day of each owed drop; the rolling wait
        //  counts from a moment, so that day's start stands in for it, as
        //  the player's record moves its last drop.
        2: ({
            drops,
            ...fields
        }: {
            drops: Record<string, { day: number; drop: unknown }[]>;
        }) => ({
            ...fields,
            drops: Object.fromEntries(
                Object.entries(drops).map(([account, owed]) => [
                    account,
                    owed.map(({ day, drop }) => ({
                        heldAtSeconds: day * 86_400,
                        drop,
                    })),
                ]),
            ),
        }),
        //  Version 2 kept each owed drop's moment for a rolling 20 hours;
        //  a level's drop pays once now (B-01), so each takes the level
        //  whose row drops the same, and 0, paying whole, where none does.
        3: ({
            drops,
            ...fields
        }: {
            drops: Record<
                string,
                { heldAtSeconds: number; drop: Record<string, number> }[]
            >;
        }) => ({
            ...fields,
            drops: Object.fromEntries(
                Object.entries(drops).map(([account, owed]) => [
                    account,
                    owed.map(({ drop }) => ({
                        level: findVersionTwoLevel(drop),
                        drop,
                    })),
                ]),
            ),
        }),
        //  Version 3 kept each defender's last wave alone, no late
        //  enrolments and no host: every wave to the last is marked, which
        //  pays as version 3's last-two-waves rule did, every defender
        //  counts from the first, and every defender reads as the host's,
        //  as version 3 paid them.
        4: ({
            retreats,
            ...fields
        }: {
            retreats: {
                activity: Record<string, { wave: number }>;
            }[];
        }) => ({
            ...fields,
            retreats: retreats.map((night) => ({
                ...night,
                activity: Object.fromEntries(
                    Object.entries(night.activity).map(([account, each]) => [
                        account,
                        {
                            ...each,
                            waves:
                                2 **
                                    Math.min(
                                        Math.max(each.wave, 0),
                                        maskWaves,
                                    ) -
                                1,
                        },
                    ]),
                ),
                late: [],
                members: [],
            })),
        }),
        //  Version 4 could hold stone, which left the economy: the stone
        //  goes, and every other amount stays.
        5: ({
            owed,
            drops,
            retreats,
            ...fields
        }: {
            owed: Record<string, Record<string, number>>;
            drops: Record<string, { drop: Record<string, number> }[]>;
            retreats: { stake: Record<string, number> }[];
        }) => ({
            ...fields,
            owed: dropRetiredOwed(owed),
            drops: Object.fromEntries(
                Object.entries(drops).map(([account, each]) => [
                    account,
                    each.map((owedDrop) => ({
                        ...owedDrop,
                        drop: dropRetiredMaterials(owedDrop.drop),
                    })),
                ]),
            ),
            retreats: retreats.map((night) => ({
                ...night,
                stake: dropRetiredMaterials(night.stake),
            })),
        }),
        //  Version 5 could hold resin, which became embers at 3 for 5.
        6: ({
            owed,
            drops,
            retreats,
            ...fields
        }: {
            owed: Record<string, Record<string, number>>;
            drops: Record<string, { drop: Record<string, number> }[]>;
            retreats: { stake: Record<string, number> }[];
        }) => ({
            ...fields,
            owed: convertResinOwed(owed),
            drops: Object.fromEntries(
                Object.entries(drops).map(([account, each]) => [
                    account,
                    each.map((owedDrop) => ({
                        ...owedDrop,
                        drop: convertResinAmounts(owedDrop.drop),
                    })),
                ]),
            ),
            retreats: retreats.map((night) => ({
                ...night,
                stake: convertResinAmounts(night.stake),
            })),
        }),
        //  Version 6 kept a night in flight to settle as a retreat, half
        //  its pot to its active defenders, and tonight's ended nights
        //  apart. A night in flight is an interruption now: its stake back
        //  and no pot. An ended night is a settled record of its end.
        7: ({
            retreats,
            ended,
            ...fields
        }: {
            retreats: SavedRetreat[];
            ended: SavedEnded[];
        }) => ({
            ...fields,
            nights: [
                ...retreats.map((night) => ({
                    ...readOldNight(night.night, night.x, night.z),
                    list: night.accounts.map((account) => ({
                        account,
                        role:
                            night.members.length === 0 ||
                            night.members.includes(account)
                                ? NightRole.Member
                                : NightRole.Helper,
                    })),
                    staker: night.staker,
                    stake: night.stake,
                    outcome: NightOutcome.Interrupted,
                    isSettled: false,
                })),
                ...ended.map((night) => ({
                    ...readOldNight(night.night, night.x, night.z),
                    list: [],
                    staker: "",
                    stake: {},
                    outcome: readStageOutcome(night.stage),
                    isSettled: true,
                })),
            ],
        }),
        //  Version 7's nights bought no boost.
        8: ({ nights, ...fields }: { nights: object[] }) => ({
            ...fields,
            nights: nights.map((night) => ({ ...night, boostEmbers: 0 })),
        }),
        //  Version 8 kept what a lost night's staker owed for its repair,
        //  the pieces a night broke still to put back, and each night's
        //  breaches: no piece holds health now, so none is struck, and
        //  each goes.
        9: ({
            owed,
            drops,
            nights,
        }: {
            owed: unknown;
            drops: unknown;
            nights: Record<string, unknown>[];
        }) => ({
            owed,
            drops,
            nights: nights.map((night) =>
                Object.fromEntries(
                    Object.entries(night).filter(
                        ([key]) => key !== "struck" && key !== "fallen",
                    ),
                ),
            ),
        }),
        //  Version 9 kept what each account was owed before each material
        //  took its unit.
        //  Version 9 kept every count before its material took its unit:
        //  the owed, the drops, and each night's stake and sources.
        10: ({
            owed,
            drops,
            nights,
            ...fields
        }: {
            owed: Record<string, Record<string, number>>;
            drops: Record<string, { drop: Record<string, number> }[]>;
            nights?: {
                stake: Record<string, number>;
                sources: { material: string; count: number }[];
            }[];
        }) => ({
            ...fields,
            ...(nights && {
                nights: nights.map((night) => ({
                    ...night,
                    stake: scaleStoredAmounts(night.stake),
                    sources: night.sources.map((source) => ({
                        ...source,
                        count: scaleStoredCount(source.material, source.count),
                    })),
                })),
            }),
            owed: Object.fromEntries(
                Object.entries(owed).map(([account, amounts]) => [
                    account,
                    scaleStoredAmounts(amounts),
                ]),
            ),
            drops: Object.fromEntries(
                Object.entries(drops).map(([account, owedDrops]) => [
                    account,
                    owedDrops.map((owedDrop) => ({
                        ...owedDrop,
                        drop: scaleStoredAmounts(owedDrop.drop),
                    })),
                ]),
            ),
        }),
    },
    schema: z.object({
        owed: z.record(z.string(), materialsSchema),
        drops: z.record(
            z.string(),
            z.array(
                z.object({
                    level: z.int().check(z.gte(0), z.lte(12)),
                    drop: materialsSchema,
                    night: z.optional(z.string()),
                }),
            ),
        ),
        nights: z.array(nightSchema),
    }),
    //  The ledger on the world keeps what is owed, and a running night adds
    //  its record while its siege stands.
    uncheckedEntityReads: true,
    read: ({ world }) => {
        const ledger = readLedger(world);
        const nights: ReadNight[] = [...ledger.nights];
        //  Every home night with a record: running, settled, or ended
        //  after the step's settlement ran, which a restart settles as
        //  its record says it ended.
        readEach(world, sieges, (_traits, siege) => {
            const night = readSiegeNight(siege);
            if (night) nights.push(night);
        });
        return copyLedger({ ...ledger, nights });
    },
    //  Every restore strips what left the game, so a record written at
    //  this version before an item retired comes back without it, as the
    //  stash, chest and cargo saves strip theirs.
    restore: ({ world, writer }, saved) =>
        addOrSetTrait(
            writer,
            world,
            NightLedgerTrait,
            copyLedger(dropRetiredLedger(saved)),
        ),
});

/** `ledger` without the materials that left the game, each record's other
 *  amounts as they were. */
function dropRetiredLedger(ledger: Ledger): Ledger {
    return {
        owed: dropRetiredOwed(ledger.owed),
        drops: Object.fromEntries(
            Object.entries(ledger.drops).map(([account, each]) => [
                account,
                each.map((owed) => ({
                    level: owed.level,
                    drop: dropRetiredMaterials(owed.drop),
                    ...(owed.night === undefined ? {} : { night: owed.night }),
                })),
            ]),
        ),
        nights: ledger.nights.map((night) => ({
            ...copyNight(night),
            stake: dropRetiredMaterials(night.stake),
        })),
    };
}
