import type { DeepReadonly } from "@spawnite/engine/core";
import { Material, type Materials } from "../gathering/resources";

//  What players put into a home's lantern for its next level, as plain
//  lists: each put in the order it came, so the latest comes out first and
//  a tie goes to the earliest. A put counts toward the need while its
//  player is one of those the night would list, and only a counted put is
//  ever spent.

/** Some of one material a player put into the lantern. */
export interface LanternPut {
    account: string;
    material: Material;
    count: number;
}

type Puts = DeepReadonly<LanternPut[]>;

const isSameThing = (put: Readonly<LanternPut>, other: Readonly<LanternPut>) =>
    put.account === other.account && put.material === other.material;

/** The entries of `amounts` above none. */
const listAmounts = (amounts: DeepReadonly<Materials>) =>
    (Object.entries(amounts) as [Material, number | undefined][]).flatMap(
        ([material, count]) =>
            count !== undefined && count > 0 ? [{ material, count }] : [],
    );

/** `puts` with `put` the latest, added to the one before it where that is
 *  the same player's of the same material. */
export function addPut(puts: Puts, put: Readonly<LanternPut>): LanternPut[] {
    const next = puts.map((each) => ({ ...each }));
    const last = next.at(-1);
    if (last && isSameThing(last, put)) last.count += put.count;
    else next.push({ ...put });
    return next;
}

/** A copy of `materials` with `embers` more embers: a stake with the
 *  boost's embers beside it. */
export const addEmbers = (
    materials: DeepReadonly<Materials>,
    embers: number,
): Materials =>
    embers > 0
        ? {
              ...materials,
              [Material.Ember]: (materials[Material.Ember] ?? 0) + embers,
          }
        : { ...materials };

/** What `puts` come to, or those of `accounts` alone. */
export function sumPuts(puts: Puts, accounts?: readonly string[]): Materials {
    const sum: Materials = {};
    for (const { account, material, count } of puts)
        if (!accounts || accounts.includes(account))
            sum[material] = (sum[material] ?? 0) + count;
    return sum;
}

/** What `need` still lacks of the puts of `counted`. */
export function readDue(
    need: DeepReadonly<Materials>,
    puts: Puts,
    counted: readonly string[],
): Materials {
    const held = sumPuts(puts, counted);
    const due: Materials = {};
    for (const { material, count } of listAmounts(need)) {
        const left = count - (held[material] ?? 0);
        if (left > 0) due[material] = left;
    }
    return due;
}

/** `puts` without `taken`, which comes off the player's latest puts of the
 *  material. Throws where the player put in less. */
export function takePut(puts: Puts, taken: Readonly<LanternPut>): LanternPut[] {
    let left = taken.count;
    const next: LanternPut[] = [];
    for (const put of [...puts].reverse()) {
        const out = isSameThing(put, taken) ? Math.min(left, put.count) : 0;
        left -= out;
        if (put.count > out) next.push({ ...put, count: put.count - out });
    }
    if (left > 0)
        throw new Error(
            `takePut: ${taken.account} put in ${left} less ${taken.material} than ${taken.count}.`,
        );
    return next.reverse();
}

/** `puts` with what the puts of `counted` hold past `need` taken out,
 *  latest first: what stays, and what goes back in that order. */
export function trimPuts(
    puts: Puts,
    need: DeepReadonly<Materials>,
    counted: readonly string[],
): { kept: LanternPut[]; back: LanternPut[] } {
    const held = sumPuts(puts, counted);
    const kept: LanternPut[] = [];
    const back: LanternPut[] = [];
    for (const put of [...puts].reverse()) {
        const { account, material, count } = put;
        const over = (held[material] ?? 0) - (need[material] ?? 0);
        const out = counted.includes(account)
            ? Math.min(Math.max(over, 0), count)
            : 0;
        if (out > 0) {
            held[material] = (held[material] ?? 0) - out;
            back.push({ account, material, count: out });
        }
        if (count > out) kept.push({ account, material, count: count - out });
    }
    return { kept: kept.reverse(), back };
}

/** `puts` with `spend` taken out of the puts of `counted`, latest first:
 *  what stays, and what was spent in that order. A replay's boost spends
 *  this way, so what the list put in past it stays for the rise. */
export function spendLatest(
    puts: Puts,
    spend: DeepReadonly<Materials>,
    counted: readonly string[],
): { kept: LanternPut[]; spent: LanternPut[] } {
    const left: Materials = { ...spend };
    const kept: LanternPut[] = [];
    const spent: LanternPut[] = [];
    for (const put of [...puts].reverse()) {
        const { account, material, count } = put;
        const out = counted.includes(account)
            ? Math.min(left[material] ?? 0, count)
            : 0;
        if (out > 0) {
            left[material] = (left[material] ?? 0) - out;
            spent.push({ account, material, count: out });
        }
        if (count > out) kept.push({ account, material, count: count - out });
    }
    return { kept: kept.reverse(), spent };
}

/** Shares `back` among the players of `puts`, each material in proportion
 *  to what each put in: every share rounded down, and the units left over
 *  one at a time to the largest remaining fraction, a tie to the player
 *  whose first put came earlier. A player it gives nothing is left out. */
export function shareReturn(
    puts: Puts,
    back: DeepReadonly<Materials>,
): Map<string, Materials> {
    const shares = new Map<string, Materials>();
    for (const { material, count: total } of listAmounts(back)) {
        const of = new Map<string, number>();
        for (const put of puts)
            if (put.material === material)
                of.set(put.account, (of.get(put.account) ?? 0) + put.count);
        const held = [...of.values()].reduce((sum, count) => sum + count, 0);
        if (held === 0) continue;
        const parts = [...of].map(([account, count]) => ({
            account,
            count: Math.floor((count * total) / held),
            rest: (count * total) % held,
        }));
        let left = parts.reduce((sum, { count }) => sum - count, total);
        //  A stable sort, so a tie keeps the order of the first puts.
        for (const part of [...parts].sort((a, b) => b.rest - a.rest)) {
            if (left <= 0) break;
            part.count++;
            left--;
        }
        for (const { account, count } of parts)
            if (count > 0)
                shares.set(account, {
                    ...shares.get(account),
                    [material]: count,
                });
    }
    return shares;
}
