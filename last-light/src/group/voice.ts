import {
    defineVoiceChat,
    readPlayerId,
    voiceChannel,
    type PlayerEntity,
    type VoiceTalkAction,
    type World,
} from "@spawnite/engine/core";
import { findPlayerGroup, GroupTrait } from "./group";

//  The game's voice chat, as the voice design page lays out for Last Light:
//  players nearby on the talk key, V, and the player's own group at any
//  distance on the group talk key, B. Both keys are the platform's own,
//  so the player's binding follows them from game to game. The group is
//  the game's own, so the party channel reads it with `groupBy`, not the
//  engine's `parties()`, which the game does not run, nor a team channel,
//  which `teams({ freeForAll: true })` would leave silent.

/** Metres within which a nearby voice plays at full volume. */
export const nearbyFullMetres = 5;

/** Metres at which a nearby voice falls silent: past it the room forwards
 *  nothing of the speaker. */
export const nearbySilentMetres = 35;

/** The group `player` is in, by its id, which never changes while the
 *  group stands, or undefined for a player in no group, who reaches nobody
 *  on the party channel. */
export function readVoiceGroup(
    world: World,
    player: PlayerEntity,
): string | undefined {
    const group = findPlayerGroup(world, readPlayerId(player));
    return group?.get(GroupTrait)?.id || undefined;
}

/** The same audiences with the party on either talk key. */
export function createLastLightVoiceChat(partyAction: VoiceTalkAction) {
    return defineVoiceChat({
        channels: {
            nearby: voiceChannel({
                label: "Nearby",
                talkAction: "pushToTalk",
                proximity: {
                    minDistance: nearbyFullMetres,
                    maxDistance: nearbySilentMetres,
                },
            }),
            party: voiceChannel({
                label: "Party",
                talkAction: partyAction,
                groupBy: readVoiceGroup,
            }),
        },
    });
}

/** Who hears whom: everyone nearby on V, placed and fading, and the
 *  player's own group on B, flat, at any distance. */
export const voiceChat = createLastLightVoiceChat("pushToTalkGroup");
