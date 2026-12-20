import {
    createQuery,
    findController,
    findEntity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import { readEntityCourt, sharedCourt } from "../arena/courts";
import { SideTrait, type Side } from "../rules/sides";
import { findMatchRoom, isOutOfPrivateContest } from "./matchRoomRecord";

const seats = createQuery(SideTrait);

export const lobbyVoiceGroup = "lobby";

type VoiceGroup = typeof lobbyVoiceGroup | Side;

/** What decides a player's voice group. */
export interface VoiceSeat {
    /** Whether a match record stands in the room, or the room is a match
     *  room, whose record its first step makes. */
    isInMatch: boolean;
    /** The side of the player's car seated on the shared court, or null
     *  where the match seats none. */
    side: Side | null;
    /** Whether the player left the lobby's private contest. */
    isOutOfContest: boolean;
}

/** The voice group `seat` puts a player in, or undefined for none, which
 *  hears nobody and is heard by nobody. */
export function decideVoiceGroup({
    isInMatch,
    side,
    isOutOfContest,
}: VoiceSeat): VoiceGroup | undefined {
    if (!isInMatch || isOutOfContest) return lobbyVoiceGroup;
    return side ?? undefined;
}

export interface VoiceGroupOptions {
    /** Whether the room is a match room the queue fills. */
    isMatchRoom: boolean;
}

/** The side of `player`'s car seated on the shared court, where every
 *  match plays: a drill's rally on a practice court of the player's own
 *  seats no one in the room's match. */
function readSeatedSide(world: World, player: PlayerEntity): Side | null {
    const seat = findEntity(
        world,
        seats,
        (car) =>
            readEntityCourt(car) === sharedCourt &&
            findController(world, car) === player,
    );
    return seat?.get(SideTrait)?.side ?? null;
}

/** `player`'s voice group as the room's world stands, the voice chat's
 *  `groupBy`. */
export function readVoiceGroup(
    world: World,
    player: PlayerEntity,
    { isMatchRoom }: VoiceGroupOptions,
): VoiceGroup | undefined {
    // A queue room can accept players before it creates the match record.
    const isInMatch = isMatchRoom || findMatchRoom(world) !== undefined;
    return decideVoiceGroup({
        isInMatch,
        side: isInMatch ? readSeatedSide(world, player) : null,
        isOutOfContest:
            !isMatchRoom && isInMatch && isOutOfPrivateContest(world, player),
    });
}
