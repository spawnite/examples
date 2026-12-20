import {
    addOrSetTrait,
    defineSave,
    defineTrait,
    readPlayerId,
    Reach,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type EntityAuthority,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { z } from "@spawnite/schema";
import { CacheClaimsTrait } from "../landmarks/chest";

/** Outcomes that the player can read on their own card. */
export interface PlayerCounts {
    nightsHelped: number;
    cachesTaken: number;
    pineWins: number;
}

const PlayerCountsTrait = defineTrait(
    "playerCounts",
    { nightsHelped: 0, pineWins: 0 },
    { reach: Reach.Owner },
);

type CountedOutcome = keyof typeof PlayerCountsTrait.schema;

/** The totals a player sees for this world. The cache already keeps its own count. */
export function readPlayerCounts(player: Entity): PlayerCounts {
    return {
        ...readSavedCounts(player),
        cachesTaken: player.get(CacheClaimsTrait)?.count ?? 0,
    };
}

function readSavedCounts(player: Entity) {
    return player.get(PlayerCountsTrait) ?? PlayerCountsTrait.schema;
}

interface OutcomeCount {
    player: PlayerEntity;
    outcome: CountedOutcome;
    count?: number;
}

/** Adds the outcome when its settlement pays the player. */
export function countPlayerOutcome(
    writer: EntityAuthority,
    { player, outcome, count = 1 }: OutcomeCount,
) {
    const kept = readSavedCounts(player);
    addOrSetTrait(writer, player, PlayerCountsTrait, {
        ...kept,
        [outcome]: kept[outcome] + count,
    });
}

export const playerCountsSave = defineSave({
    scopes: ["player"],
    perWorld: true,
    version: 1,
    schema: z.object({
        nightsHelped: z._default(z.int().check(z.nonnegative()), 0),
        pineWins: z._default(z.int().check(z.nonnegative()), 0),
    }),
    read: ({ player }) => readSavedCounts(player),
    restore: ({ writer, player }, saved) =>
        addOrSetTrait(writer, player, PlayerCountsTrait, saved),
});

const noHelp: Record<string, number> = {};
const OwedNightHelpTrait = defineTrait(
    "owedNightHelp",
    { accounts: () => ({ ...noHelp }) },
    { reach: Reach.Authority },
);

/** Keeps a count for the helper who was away when the night held. */
export function oweNightHelp(step: AuthoritativeStep, account: string) {
    const accounts = step.world.get(OwedNightHelpTrait)?.accounts ?? noHelp;
    addOrSetTrait(step, step.world, OwedNightHelpTrait, {
        accounts: { ...accounts, [account]: (accounts[account] ?? 0) + 1 },
    });
}

/** Moves each returning helper's count onto their own record once. */
export function payOwedNightHelp(
    step: AuthoritativeStep,
    players: readonly PlayerEntity[],
) {
    const accounts = step.world.get(OwedNightHelpTrait)?.accounts;
    if (!accounts || Object.keys(accounts).length === 0) return;
    let left: Record<string, number> | undefined;
    for (const player of players) {
        const account = readPlayerId(player);
        const count = (left ?? accounts)[account];
        if (!count) continue;
        left ??= { ...accounts };
        delete left[account];
        countPlayerOutcome(step, { player, outcome: "nightsHelped", count });
    }
    if (left)
        setTrait(step, step.world, OwedNightHelpTrait, { accounts: left });
}

export const owedNightHelpSave = defineSave({
    scopes: ["world"],
    version: 1,
    schema: z.object({
        accounts: z._default(
            z.record(z.string(), z.int().check(z.nonnegative())),
            {},
        ),
    }),
    read: ({ world }) => ({
        accounts: { ...world.get(OwedNightHelpTrait)?.accounts },
    }),
    restore: ({ writer, world }, saved) =>
        addOrSetTrait(writer, world, OwedNightHelpTrait, saved),
});
