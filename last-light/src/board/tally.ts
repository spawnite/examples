import {
    addOrSetTrait,
    defineTrait,
    readGameSeconds,
    readPlayerId,
    readPlayerName,
    readPlayers,
    Reach,
    type AuthoritativeStep,
    type DeepReadonly,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    BoardColumn,
    boardColumns,
    type BoardEntry,
    type PlayerTally,
} from "./rules";

//  What a fight adds up for its board, on the fight's siege, the room's
//  alone (R2-7): each player's damage, embers picked up or banked and
//  revives, each with the game second it reached its value, which settles
//  a tie. A home night and the Pine's event keep it the same way; the
//  siege's own code calls in at a hit, a bank and a revive.

/** One revive the tally counted: a revived player counts once for its
 *  reviver in `reviveSeconds`. */
export interface CountedRevive {
    reviver: string;
    revived: string;
    atSeconds: number;
}

/** No player tallied yet, as a fresh siege holds it. */
const noTallies: Record<string, PlayerTally> = {};

/** No player named yet. */
const noNames: Record<string, string> = {};

/** On a siege, the room's alone: each player's tally by account, in the
 *  order the fight first met them, each player's name as the fight first
 *  met them, so the board names a player who left before its end, the
 *  creatures each player's hit downed, which the night's result lists,
 *  and the revives of the last 60 s. */
export const BoardTallyTrait = defineTrait(
    "boardTally",
    {
        players: () => ({ ...noTallies }),
        order: () => [] as string[],
        names: () => ({ ...noNames }),
        kills: (): Record<string, number> => ({}),
        revives: () => [] as CountedRevive[],
    },
    { reach: Reach.Authority },
);

/** A tally that names each of `accounts` in the room by its player's
 *  name now, as a night's start meets them, so a listed player who leaves
 *  before a hit keeps a name on the board and the plate. */
export function startTally(world: World, accounts: readonly string[]) {
    const names: Record<string, string> = {};
    for (const player of readPlayers(world)) {
        const account = readPlayerId(player);
        if (accounts.includes(account)) names[account] = readPlayerName(player);
    }
    return BoardTallyTrait({ names });
}

/** A tally as plain values, to change and write back. */
export interface TallyRecord {
    players: Record<string, PlayerTally>;
    order: string[];
    names: Record<string, string>;
    /** The creatures each player's hit downed, by account. */
    kills: Record<string, number>;
    revives: CountedRevive[];
}

type Tally = DeepReadonly<TallyRecord>;

/** What one addition to a column adds, and the game second it lands. */
interface TallyAddition {
    amount: number;
    atSeconds: number;
}

/** R2-7: seconds in which a revived player counts once for its reviver. */
export const reviveSeconds = 60;

/** A tally of nothing, reached at no second. */
function emptyTally(): PlayerTally {
    return {
        [BoardColumn.Damage]: { value: 0, reachedAtSeconds: 0 },
        [BoardColumn.Embers]: { value: 0, reachedAtSeconds: 0 },
        [BoardColumn.Revives]: { value: 0, reachedAtSeconds: 0 },
    };
}

/** `siege`'s tally as plain copies to write back. */
function copyTally(siege: Entity): TallyRecord {
    const tally: Tally | undefined = siege.get(BoardTallyTrait);
    const players: Record<string, PlayerTally> = {};
    for (const account in tally?.players ?? {}) {
        const each = tally?.players[account];
        if (!each) continue;
        players[account] = {
            [BoardColumn.Damage]: { ...each.damage },
            [BoardColumn.Embers]: { ...each.embers },
            [BoardColumn.Revives]: { ...each.revives },
        };
    }
    return {
        players,
        order: [...(tally?.order ?? [])],
        names: { ...tally?.names },
        kills: { ...tally?.kills },
        revives: (tally?.revives ?? []).map((revive) => ({ ...revive })),
    };
}

/** Writes `tally` on `siege`, naming each player it met who has no name
 *  yet from the players in the room. */
function writeTally(
    step: AuthoritativeStep,
    siege: Entity,
    tally: TallyRecord,
) {
    for (const account of tally.order) {
        if (tally.names[account]) continue;
        const player = readPlayers(step.world).find(
            (each) => readPlayerId(each) === account,
        );
        tally.names[account] = readPlayerName(player ?? null);
    }
    addOrSetTrait(step, siege, BoardTallyTrait, tally);
}

/** Each player's name as `siege`'s fight first met them, by account. */
export const readTallyNames = (
    siege: Entity,
): Readonly<Record<string, string>> =>
    siege.get(BoardTallyTrait)?.names ?? noNames;

/** Adds `amount` to `account`'s `column` in `tally`, reached now. */
function addTo(
    tally: TallyRecord,
    account: string,
    column: BoardColumn,
    { amount, atSeconds }: TallyAddition,
) {
    let player = tally.players[account];
    if (!player) {
        player = emptyTally();
        tally.players[account] = player;
        tally.order.push(account);
    }
    player[column].value += amount;
    player[column].reachedAtSeconds = atSeconds;
}

//  The step's hits, gathered so each siege's tally is written once a step
//  however many hits land: flat lists kept at module scope.
const hitSieges: Entity[] = [];
const hitAccounts: string[] = [];
const hitAmounts: number[] = [];
const hitSeconds: (number | undefined)[] = [];
let hitCount = 0;

/** Notes `amount` of health `account`'s hit removed from one of `siege`'s
 *  creatures. If provided, `atSeconds` is the hit's own game time. */
export function noteHit(
    siege: Entity,
    account: string,
    amount: number,
    atSeconds?: number,
) {
    if (!(amount > 0) || account === "") return;
    hitSieges[hitCount] = siege;
    hitAccounts[hitCount] = account;
    hitAmounts[hitCount] = amount;
    hitSeconds[hitCount] = atSeconds;
    hitCount++;
}

/** Adds the hits `noteHit` gathered this step to their sieges' tallies,
 *  one write a siege. */
export function writeHits(step: AuthoritativeStep) {
    const atSeconds = readGameSeconds(step);
    for (let first = 0; first < hitCount; first++) {
        const siege = hitSieges[first];
        if (hitSieges.indexOf(siege) < first) continue;
        const tally = copyTally(siege);
        for (let hit = first; hit < hitCount; hit++)
            if (hitSieges[hit] === siege)
                addTo(tally, hitAccounts[hit], BoardColumn.Damage, {
                    amount: hitAmounts[hit],
                    atSeconds: hitSeconds[hit] ?? atSeconds,
                });
        writeTally(step, siege, tally);
    }
    hitSieges.length = 0;
    hitSeconds.length = 0;
    hitCount = 0;
}

/** Notes each creature of `siege` that `accounts` downed this step, one
 *  each, as the killing hit's player; one write for them all. */
export function noteKills(
    step: AuthoritativeStep,
    siege: Entity,
    accounts: readonly string[],
) {
    if (accounts.length === 0) return;
    const tally = copyTally(siege);
    for (const account of accounts)
        tally.kills[account] = (tally.kills[account] ?? 0) + 1;
    writeTally(step, siege, tally);
}

/** Notes `count` embers of `account`'s in `siege`'s embers column: on a
 *  home night every ember picked up, at the Pine those banked that
 *  restored flame (R2-7). */
export function noteEmbersTaken(
    step: AuthoritativeStep,
    siege: Entity,
    account: string,
    count: number,
) {
    if (!(count > 0) || account === "") return;
    const tally = copyTally(siege);
    addTo(tally, account, BoardColumn.Embers, {
        amount: count,
        atSeconds: readGameSeconds(step),
    });
    writeTally(step, siege, tally);
}

/** Notes `reviver`'s revive of `revived` on `siege`: it counts once for
 *  each revived player in `reviveSeconds` (R2-7). */
export function noteRevive(
    step: AuthoritativeStep,
    siege: Entity,
    reviver: string,
    revived: string,
) {
    if (reviver === "" || revived === "") return;
    const atSeconds = readGameSeconds(step);
    const tally = copyTally(siege);
    tally.revives = tally.revives.filter(
        (revive) => atSeconds - revive.atSeconds < reviveSeconds,
    );
    const isCounted = tally.revives.some(
        (revive) => revive.reviver === reviver && revive.revived === revived,
    );
    if (!isCounted) {
        addTo(tally, reviver, BoardColumn.Revives, { amount: 1, atSeconds });
        tally.revives.push({ reviver, revived, atSeconds });
    }
    writeTally(step, siege, tally);
}

/** The board's entries for `accounts` on `siege`, in the order the fight
 *  first met them, those it never met after, each at nothing. */
export function readBoardEntries(
    siege: Entity,
    accounts: readonly string[],
): BoardEntry[] {
    return orderBoardEntries(siege.get(BoardTallyTrait), accounts);
}

/** `accounts`' entries from `tally`, in the order the fight first met
 *  them, which settles the board's last ties. */
export function orderBoardEntries(
    tally: DeepReadonly<Pick<TallyRecord, "players" | "order">> | undefined,
    accounts: readonly string[],
): BoardEntry[] {
    const order = tally?.order ?? [];
    //  An account the fight never met keeps its place after those it met.
    const place = (account: string, index: number) => {
        const met = order.indexOf(account);
        return met < 0 ? order.length + index : met;
    };
    const ranked = accounts
        .map((account, index) => ({ account, at: place(account, index) }))
        .sort((first, second) => first.at - second.at)
        .map(({ account }) => account);
    return ranked.map((account) => {
        const each = tally?.players[account];
        const entry = emptyTally();
        if (each)
            for (const column of boardColumns)
                entry[column] = { ...each[column] };
        return { account, tally: entry };
    });
}
