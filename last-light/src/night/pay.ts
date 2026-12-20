import {
    addOrSetTrait,
    createQuery,
    defineTrait,
    Reach,
    readEach,
    readField,
    readPlayerId,
    readPlayers,
    removeTrait,
    type Authority,
    type AuthoritativeStep,
    type Entity,
    type DeepReadonly,
    type World,
} from "@spawnite/engine/core";
import type { Materials } from "../gathering/resources";
import { addEmbers, shareReturn, sumPuts } from "./deposit";
import {
    NightOutcome,
    NightRecordTrait,
    NightRole,
    readHelperPay,
    readNightPuts,
    type NightRecordFields,
} from "./record";
import { readStakeBack } from "./rest";
import { readPaidPot } from "./ringing";
import { SiegeTrait } from "./siege";

//  What a night paid each player on its list, as the settlement pays it and
//  as the player's own result card reads it: one function for both, sent to
//  that player's page alone, so a card never works a payout out from live
//  state the settlement has changed since.

/** One player's part of a settled night. */
export interface NightPay {
    /** The night's record id, which its sealed roster names. */
    night: string;
    role: NightRole;
    isRise: boolean;
    outcome: NightOutcome;
    /** The player's own share of the pot: won by a hold, forfeited by a
     *  loss, and none on an interruption. */
    pot: number;
    /** What the player put in for a rise. */
    stake: Materials;
    /** What came back of it, the player's share of the night's return. */
    stakeBack: Materials;
    /** What the night's drop paid the player, on the first hold of its
     *  level alone: the room's note, which the record cannot know. */
    find?: Materials;
}

/** What `record`'s night, ended as `outcome`, pays `account`, or null for
 *  an account off its list. */
export function readNightShare(
    record: DeepReadonly<NightRecordFields>,
    outcome: NightOutcome,
    account: string,
): NightPay | null {
    const listed = record.list.find((each) => each.account === account);
    if (!listed) return null;
    return composeNightPay(
        record,
        outcome,
        listed.role,
        sumPuts(readNightPuts(record), [account]),
        readNightReturns(record, outcome).get(account) ?? {},
    );
}

function composeNightPay(
    record: DeepReadonly<NightRecordFields>,
    outcome: NightOutcome,
    role: NightRole,
    stake: Materials,
    stakeBack: Materials,
): NightPay {
    const paid = readPaidPot(record.pot, record.isRise);
    const isDecided =
        outcome === NightOutcome.Held || outcome === NightOutcome.Lost;
    return {
        night: record.id,
        role,
        isRise: record.isRise,
        outcome,
        pot: !isDecided
            ? 0
            : role === NightRole.Member
              ? paid
              : readHelperPay(paid),
        stake,
        stakeBack,
    };
}

/** The level `pay`'s night, rung to `level`, left its lantern at: a held
 *  rise raised it to `level`, a rise that did not hold left it one under,
 *  and a replay is of the group's own level, which no end moves. */
export const readLeftLevel = (
    { isRise, outcome }: Pick<NightPay, "isRise" | "outcome">,
    level: number,
) => (isRise && outcome !== NightOutcome.Held ? level - 1 : level);

/** What `record`'s night, ended as `outcome`, gives back to each player who
 *  put something in, in proportion to what each put in. */
export const readNightReturns = (
    record: DeepReadonly<NightRecordFields>,
    outcome: NightOutcome,
): Map<string, Materials> =>
    shareReturn(
        readNightPuts(record),
        readReturnedStake(
            record.isRise,
            outcome,
            record.stake,
            record.boostEmbers,
        ),
    );

/** What a night ended as `outcome` gives back of `stake` and the boost's
 *  `boostEmbers`: nothing on a held night, all but the stake's kept tenth
 *  on a loss, which spends the boost, and all of both otherwise. */
export function readReturnedStake(
    isRise: boolean,
    outcome: NightOutcome,
    stake: DeepReadonly<Materials>,
    boostEmbers = 0,
): Materials {
    if (outcome === NightOutcome.Lost) return readStakeBack(stake);
    if (outcome === NightOutcome.Held) return isRise ? {} : { ...stake };
    return addEmbers(stake, boostEmbers);
}

/** On a player, that player's page alone: their part of each settled night
 *  that still stands. Never saved: a restart that stands a settled night
 *  again writes it again. */
export const NightPayTrait = defineTrait(
    "nightPay",
    { nights: () => [] as NightPay[] },
    { reach: Reach.Owner },
);

/** On a held night's siege, the room's alone: what its drop paid each
 *  account on its list, which each account's night pay carries to its page
 *  on whatever seat it holds while the result stands, so a result card
 *  names a find the room paid and never one a level paid before. Never
 *  saved: a card after a restart names no find. */
export const NightFindsTrait = defineTrait(
    "nightFinds",
    { byAccount: (): Record<string, Materials> => ({}) },
    { reach: Reach.Authority },
);

const settled = createQuery(SiegeTrait, NightRecordTrait);
const paid = createQuery(NightPayTrait);
interface NightPayIndex {
    sieges: Entity[];
    lists: SettledList[];
    bySiege: Map<Entity, SettledReceipts>;
    byAccount: Map<string, NightPay[]>;
    /** Each settled siege by its record's id, where its finds are noted. */
    byNight: Map<string, Entity>;
}

type SettledList = DeepReadonly<NightRecordFields["list"]>;

interface SettledReceipts {
    list: SettledList;
    pays: Map<string, NightPay>;
}

const payIndexes = new WeakMap<World, NightPayIndex>();
const nightsSettled: Entity[] = [];
const settledLists: SettledList[] = [];
const noPays: readonly DeepReadonly<NightPay>[] = [];

/** Composes one receipt set, splitting the return once in the order
 *  its record gives. The first roster row names each account's role. */
function readSettledReceipts(
    record: DeepReadonly<NightRecordFields>,
): SettledReceipts {
    const stakes = new Map<string, Materials>();
    for (const { account, material, count } of readNightPuts(record)) {
        let stake = stakes.get(account);
        if (!stake) {
            stake = {};
            stakes.set(account, stake);
        }
        stake[material] = (stake[material] ?? 0) + count;
    }
    const returns = readNightReturns(record, record.outcome);
    const pays = new Map<string, NightPay>();
    for (const { account, role } of record.list) {
        if (pays.has(account)) continue;
        pays.set(
            account,
            composeNightPay(
                record,
                record.outcome,
                role,
                stakes.get(account) ?? {},
                returns.get(account) ?? {},
            ),
        );
    }
    return { list: record.list, pays };
}

/** Rebuilds the account index when the settled roster set changes, keeping
 *  its query order. The pay of a settled record is fixed. */
function readPayIndex(world: World) {
    nightsSettled.length = 0;
    settledLists.length = 0;
    readEach(world, settled, ([siege, record], entity) => {
        if (!siege.isSettled) return;
        nightsSettled.push(entity);
        settledLists.push(record.list);
    });
    const index = payIndexes.get(world);
    if (
        index?.sieges.length === nightsSettled.length &&
        nightsSettled.every(
            (siege, position) =>
                siege === index.sieges[position] &&
                settledLists[position] === index.lists[position],
        )
    )
        return index;

    const bySiege = new Map<Entity, SettledReceipts>();
    const byAccount = new Map<string, NightPay[]>();
    const byNight = new Map<string, Entity>();
    for (const [position, siege] of nightsSettled.entries()) {
        const kept = index?.bySiege.get(siege);
        let receipts: SettledReceipts;
        if (kept && kept.list === settledLists[position]) receipts = kept;
        else {
            const record = siege.get(NightRecordTrait);
            if (!record) continue;
            receipts = readSettledReceipts(record);
        }
        bySiege.set(siege, receipts);
        const id = siege.get(NightRecordTrait)?.id;
        if (id) byNight.set(id, siege);
        for (const [account, pay] of receipts.pays) {
            const nights = byAccount.get(account);
            if (nights) nights.push(pay);
            else byAccount.set(account, [pay]);
        }
    }
    const next = {
        sieges: [...nightsSettled],
        lists: [...settledLists],
        bySiege,
        byAccount,
        byNight,
    };
    payIndexes.set(world, next);
    return next;
}

/** Notes on `night`'s siege that its drop paid `account` `drop`, or
 *  nothing where its result no longer stands. */
export function noteFind(
    writer: Authority,
    world: World,
    account: string,
    night: string,
    drop: DeepReadonly<Materials>,
) {
    let siege = null as Entity | null;
    readEach(world, settled, ([, record], entity) => {
        if (!siege && record.id === night) siege = entity;
    });
    if (!siege) return;
    const byAccount = siege.get(NightFindsTrait)?.byAccount ?? {};
    addOrSetTrait(writer, siege, NightFindsTrait, {
        byAccount: { ...byAccount, [account]: { ...drop } },
    });
}

/** Whether two finds pay the same, none and none included, without
 *  allocating, since it runs on each settled pay every step. */
function isSameFind(
    held: DeepReadonly<Materials> | undefined,
    next: DeepReadonly<Materials> | undefined,
) {
    if (!held || !next) return held === next;
    for (const kind in held)
        if (held[kind as keyof Materials] !== next[kind as keyof Materials])
            return false;
    for (const kind in next) if (!(kind in held)) return false;
    return true;
}

/** What the siege `byNight` holds for `night` noted as paid `account`. */
const readFind = (
    byNight: ReadonlyMap<string, Entity>,
    account: string,
    night: string,
) => byNight.get(night)?.get(NightFindsTrait)?.byAccount[account];

/** Whether `held` is `next` with each night's find noted for `account`. */
function isSamePay(
    byNight: ReadonlyMap<string, Entity>,
    account: string,
    held: readonly DeepReadonly<NightPay>[],
    next: readonly DeepReadonly<NightPay>[],
) {
    if (held.length !== next.length) return false;
    for (let index = 0; index < held.length; index++) {
        const { night } = next[index];
        if (held[index].night !== night) return false;
        if (!isSameFind(held[index].find, readFind(byNight, account, night)))
            return false;
    }
    return true;
}

/** `pay` with the find noted for `account` on its night. */
function withFind(
    byNight: ReadonlyMap<string, Entity>,
    account: string,
    pay: NightPay,
): NightPay {
    const find = readFind(byNight, account, pay.night);
    return find ? { ...pay, find: { ...find } } : pay;
}

/** Writes on each player in the room their part of each settled night on
 *  whose list they stand, with what its drop paid them, a player back
 *  after the settlement or on a new seat too. */
export function keepNightPays(step: AuthoritativeStep) {
    const { byAccount, byNight } = readPayIndex(step.world);
    if (byAccount.size === 0 && !step.world.queryFirst(paid)) return;
    for (const player of readPlayers(step.world)) {
        const account = readPlayerId(player);
        const nights = byAccount.get(account);
        const held = readField(player, NightPayTrait, "nights") ?? noPays;
        if (isSamePay(byNight, account, held, nights ?? noPays)) continue;
        if (nights)
            addOrSetTrait(step, player, NightPayTrait, {
                nights: nights.map((pay) => withFind(byNight, account, pay)),
            });
        else removeTrait(step, player, NightPayTrait);
    }
}

/** The page's own part of `night`, the id its sealed roster names, or
 *  undefined until the room sent it, or off its list. */
export const findNightPay = (
    player: Entity | null | undefined,
    night: string,
) => player?.get(NightPayTrait)?.nights.find((pay) => pay.night === night);
