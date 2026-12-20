import {
    defineTrait,
    readUnixSeconds,
    type Entity,
    type TickSource,
} from "@spawnite/engine/core";

//  The combat mark's record and its read, apart from the mark's rules in
//  `mark.ts`, so a rule that only asks whether a player is marked, such as
//  the planting's, imports no more of the PvP code.

/** On a player while marked: the Unix second the mark clears. */
export const CombatMarkTrait = defineTrait(
    "combatMark",
    { untilSeconds: 0 },
    { types: { untilSeconds: "float64" } },
);

/** Seconds left of `player`'s mark at `source`'s tick, 0 for none. */
export function readCombatMarkSeconds(
    source: TickSource,
    player: Entity,
): number {
    const until = player.get(CombatMarkTrait)?.untilSeconds ?? 0;
    return Math.max(0, until - readUnixSeconds(source));
}
