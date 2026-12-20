import {
    addOrSetTrait,
    definePlugin,
    defineTrait,
    LeaveReason,
    Reach,
    readMatch,
    readPlayerId,
    readTrait,
    setQueueEligibility,
    type AuthoritativeStep,
    type Entity,
    type PlayerId,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { rankedQueue } from "../room";
import { findMatchEntity, MatchPhase, MatchTrait } from "../rules/match";
import { readRatedPlayerIds } from "../rules/result";
import {
    findMatchRoom,
    MatchMode,
    MatchRoomPhase,
    MatchRoomTrait,
    rankedQueueName,
} from "./matchRoomRecord";

export const rankedAbandonSeconds = 180;
export const rankedAbandonStatus = "Left a Ranked match";

/** The players whose first confirmed abandon in this contest booked a
 *  block, private to the room. A rating report or a return retry must not
 *  extend the block. */
const RankedAbandonsTrait = defineTrait(
    "courtRankedAbandons",
    () => ({ playerIds: [] as PlayerId[] }),
    { reach: Reach.Authority },
);

/** Confirmed abandons still count if a player returns before the result. */
export function readBlockedRankedLeavers(holder: Entity): readonly PlayerId[] {
    return readTrait(holder, RankedAbandonsTrait)?.playerIds ?? [];
}

/** Books the first block for each leaver, also at the frozen result for
 *  departures that had no confirmed abandon hook. */
export function blockRankedLeavers(
    step: AuthoritativeStep,
    holder: Entity,
    ids: readonly PlayerId[],
) {
    const previous = readBlockedRankedLeavers(holder);
    const blocked = new Set(previous);
    for (const id of ids) {
        if (blocked.has(id)) continue;
        blocked.add(id);
        setQueueEligibility(step, id, {
            queue: rankedQueue,
            blockedForSeconds: rankedAbandonSeconds,
            status: rankedAbandonStatus,
        });
    }
    if (blocked.size !== previous.length)
        addOrSetTrait(step, holder, RankedAbandonsTrait, {
            playerIds: [...blocked],
        });
}

/** Blocks Ranked alone, once when a player abandons a running rated match. */
export function blockRankedAbandon(
    step: AuthoritativeStep,
    player: PlayerEntity,
) {
    const holder = findMatchRoom(step.world);
    if (!holder) return;
    const record = readTrait(holder, MatchRoomTrait);
    if (
        record?.mode !== MatchMode.Ranked ||
        record.isInPlace ||
        record.phase !== MatchRoomPhase.Playing ||
        record.hasResult
    )
        return;
    // The winner may already be decided on this tick, before the room
    // writes the match result. Leaving then is not abandoning a match.
    const match = findMatchEntity(step.world)?.get(MatchTrait);
    if (
        !match ||
        match.winner !== null ||
        match.phase === MatchPhase.Off ||
        match.phase === MatchPhase.Over
    )
        return;
    const id = readPlayerId(player);
    const assembled = readMatch(step)?.assembled;
    const ratedIds = assembled
        ? readRatedPlayerIds(assembled)
        : record.startedIds;
    if (!ratedIds.includes(id)) return;
    blockRankedLeavers(step, holder, [id]);
}

/** Blocks Ranked once when a player presses Leave match while a rated
 *  match's room assembles: a free leave after seeing the roster would be
 *  a dodge. The platform rates a player who reached the room and left
 *  as a leaver. A page closed during its load books nothing here. */
export function blockRankedAssemblyLeave(
    step: AuthoritativeStep,
    player: PlayerEntity,
) {
    const holder = findMatchRoom(step.world);
    if (!holder) return;
    const record = readTrait(holder, MatchRoomTrait);
    const match = readMatch(step);
    if (
        record?.phase !== MatchRoomPhase.Assembling ||
        record.isInPlace ||
        match?.queueName !== rankedQueueName
    )
        return;
    const id = readPlayerId(player);
    if (
        match.groups.some((group) =>
            group.members.some((member) => member.playerId === id),
        )
    )
        blockRankedLeavers(step, holder, [id]);
}

/** An explicit Leave match is handled before the move home. A lost link
 *  does not count until its hold ends. An idle removal is a leave too.
 *  Connection replacement is not confirmed until the result counts
 *  whether the new connection reached the room. */
export const rankedAbandons = definePlugin(() => ({
    name: "ranked-abandons",
    onPlayerLeave: ({ step, player, reason }) => {
        if (
            reason === LeaveReason.Left ||
            reason === LeaveReason.HoldEnded ||
            reason === LeaveReason.Idle
        )
            blockRankedAbandon(step, player);
    },
}));
