import { defineTrait, Reach, type DeepReadonly } from "@spawnite/engine/core";
import { Material, type Materials } from "../gathering/resources";
import type { LanternPut } from "./deposit";

//  A home night's one record, written as its bell rings and closed at its
//  end: the pick, the list with each role, what was put in, and how it
//  ended. Settlement reads only the record, so a restart pays every night
//  once, as the record says it ended.

/** Each player's part on a night's list, fixed as the bell rings. */
export enum NightRole {
    /** A member of the home: wins the night's pot whole. */
    Member = "member",
    /** A helper from another home: wins a quarter of it. */
    Helper = "helper",
}

/** How a night ended, as its record keeps it. */
export enum NightOutcome {
    /** Rung and not yet decided. */
    Running = "running",
    /** Its last wave fell: the pot pays, a rise raises. */
    Held = "held",
    /** Its flame went out or its list went down. */
    Lost = "lost",
    /** A restart, or the stalled night's backstop: everything put in goes
     *  back, and nothing is raised, paid or spent. */
    Interrupted = "interrupted",
}

/** One player on a night's list. */
export interface NightListed {
    account: string;
    role: NightRole;
}

/** Embers a player put into the lantern for the night, in the order the
 *  start spent them. */
export interface NightDeposit {
    account: string;
    embers: number;
}

/** Some of the stake's materials, and the player who put them in, whom a
 *  return goes back to. */
export interface NightSource {
    material: Material;
    count: number;
    /** The player's account. */
    from: string;
}

/** The record's own fields, beside the siege's live state. */
export interface NightRecordFields {
    /** The attempt's id, which names this night alone. */
    id: string;
    /** Whether the bell called a rise, rather than a replay. */
    isRise: boolean;
    /** Whether the home opened the night to helpers. */
    isOpen: boolean;
    /** The pot a member of the list wins on a hold, before a replay's
     *  share: fixed as the bell rings. */
    pot: number;
    list: NightListed[];
    /** Who started the night, and the whole of what it staked. */
    staker: string;
    stake: Materials;
    deposits: NightDeposit[];
    sources: NightSource[];
    /** The embers the deposits paid for the boost, beside the stake. */
    boostEmbers: number;
    outcome: NightOutcome;
}

/** A home night's record, on its siege, the room's alone. */
export const NightRecordTrait = defineTrait(
    "nightRecord",
    {
        id: "",
        isRise: false,
        isOpen: false,
        pot: 0,
        list: () => [] as NightListed[],
        staker: "",
        stake: (): Materials => ({}),
        deposits: () => [] as NightDeposit[],
        sources: () => [] as NightSource[],
        boostEmbers: 0,
        outcome: NightOutcome.Running,
    },
    { reach: Reach.Authority },
);

/** The id of the night rung on `night` at `x`, `z` at `rungAtSeconds`. */
export const readNightId = (
    night: number,
    x: number,
    z: number,
    rungAtSeconds: number,
) => `${night}@${x.toFixed(1)},${z.toFixed(1)}#${rungAtSeconds.toFixed(3)}`;

/** The accounts of `list` in `role`, in list order. */
export const readRole = (list: readonly NightListed[], role: NightRole) =>
    list.filter((listed) => listed.role === role).map(({ account }) => account);

/** The accounts of `list`, in list order. */
export const readListAccounts = (list: readonly NightListed[]) =>
    list.map(({ account }) => account);

/** What a helper on the list wins on a hold paying `paid` to each member:
 *  a quarter, rounded down. */
export const readHelperPay = (paid: number) => Math.floor(paid / 4);

/** A plain copy of `record`'s fields, as a trait's read holds them, to
 *  write back with a change. */
export const copyNightRecord = (
    record: DeepReadonly<NightRecordFields>,
): NightRecordFields => ({
    id: record.id,
    isRise: record.isRise,
    isOpen: record.isOpen,
    pot: record.pot,
    list: record.list.map((listed) => ({ ...listed })),
    staker: record.staker,
    stake: { ...record.stake },
    deposits: record.deposits.map((deposit) => ({ ...deposit })),
    sources: record.sources.map((source) => ({ ...source })),
    boostEmbers: record.boostEmbers,
    outcome: record.outcome,
});

/** What `puts`, spent by a start, write on the night's record. */
export const splitPuts = (
    puts: DeepReadonly<LanternPut[]>,
): Pick<NightRecordFields, "deposits" | "sources"> => ({
    deposits: puts.flatMap(({ account, material, count }) =>
        material === Material.Ember ? [{ account, embers: count }] : [],
    ),
    sources: puts.flatMap(({ account, material, count }) =>
        material === Material.Ember ? [] : [{ material, count, from: account }],
    ),
});

/** What each player put in for `record`'s night, in order. A night the
 *  world's clock rang, and one from before the lantern held anything, was
 *  staked whole by its staker. */
export function readNightPuts(
    record: DeepReadonly<
        Pick<NightRecordFields, "staker" | "stake" | "deposits" | "sources">
    >,
): LanternPut[] {
    const puts = [
        ...record.deposits.map(({ account, embers }) => ({
            account,
            material: Material.Ember,
            count: embers,
        })),
        ...record.sources.map(({ material, count, from }) => ({
            account: from,
            material,
            count,
        })),
    ];
    if (puts.length > 0) return puts;
    return (Object.entries(record.stake) as [Material, number][]).map(
        ([material, count]) => ({ account: record.staker, material, count }),
    );
}
