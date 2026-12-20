import {
    addOrSetTrait,
    createQuery,
    defineTrait,
    DiedEvent,
    DownedTrait,
    findCharacterPlayer,
    readDisplayName,
    readEach,
    readEvents,
    readPlayerId,
    removeTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";

//  The knockout's PvP side. A player another player downs is knocked out,
//  never killed, as the Deep's knockout lays down any player at no health,
//  and the cargo bag takes the cargo, the only thing at risk. This file
//  records who did it, for the player's knocked-out panel.

/** On a knocked-out player's character that another player downed: that
 *  player's id and name. It goes as the character stands again. */
export const KnockedOutByTrait = defineTrait("knockedOutBy", {
    player: "",
    name: "",
});

const recorded = createQuery(KnockedOutByTrait);

//  Scratch, written in place each step.
const standing: Entity[] = [];

/** Records the downer of each player another player knocked out this
 *  step, and forgets it for each character standing again. */
export function recordDowners(step: AuthoritativeStep) {
    const world = step.world;
    for (const { entity, record } of readEvents(step, DiedEvent)) {
        const downer = record.instigatorPlayer;
        if (!entity || !downer) continue;
        const player = findCharacterPlayer(world, entity);
        if (!player || player === downer) continue;
        addOrSetTrait(step, entity, KnockedOutByTrait, {
            player: readPlayerId(downer),
            name: readDisplayName(downer),
        });
    }
    standing.length = 0;
    readEach(world, recorded, (_traits, character) => {
        if (!character.has(DownedTrait)) standing.push(character);
    });
    for (const character of standing)
        removeTrait(step, character, KnockedOutByTrait);
}
