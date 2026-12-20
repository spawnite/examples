import {
    addTrait,
    CharacterTrait,
    createQuery,
    DownedTrait,
    findCharacter,
    findCharacterPlayer,
    InteractChoiceTrait,
    InteractedEvent,
    InteractTrait,
    isPlayer,
    PlayerTrait,
    readDisplayName,
    readEach,
    readEvents,
    removeTrait,
    setTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { keeperCapsule } from "../movement/keeperBody";
import { findDownedInReach, isInReviveReach, reviveReach } from "./knockout";
import { readHealInUse } from "./heals";
import { WardDeathTrait } from "./wardDeath";

//  The revive on the Interact key: a knocked-out player is an Interact
//  another player presses, and it is chosen ahead of any other prompt in
//  reach, so nobody feeds the lantern over a friend who lies by it.

const downedPlayers = createQuery(DownedTrait, CharacterTrait);
const prompted = createQuery(InteractTrait, CharacterTrait);
const players = createQuery(PlayerTrait);
const changing: Entity[] = [];

/** Stands the revive's prompt on each knocked-out player and takes it off
 *  one who stands again. One who died on their ward night stands at home,
 *  untouched, so holds none. */
export function keepRevivePrompts(step: AuthoritativeStep) {
    const { world } = step;
    changing.length = 0;
    readEach(world, downedPlayers, (_, character) => {
        if (
            !character.has(InteractTrait) &&
            !character.has(WardDeathTrait) &&
            findCharacterPlayer(world, character)
        )
            changing.push(character);
    });
    for (const character of changing)
        addTrait(step, character, InteractTrait, {
            prompt: `Get ${readDisplayName(character)} up`,
            //  The engine meets the presser's body, so the prompt it offers
            //  by itself never passes the revive's own reach.
            radius: reviveReach - keeperCapsule.radius,
        });
    changing.length = 0;
    readEach(world, prompted, (_, character) => {
        if (!character.has(DownedTrait) || character.has(WardDeathTrait))
            changing.push(character);
    });
    for (const character of changing)
        removeTrait(step, character, InteractTrait);
}

/** Sets each player's chosen Interact to the knocked-out player in their
 *  reach, over whatever else stands nearer.
 *  ponytail: the engine chooses by distance and facing alone; an Interact
 *  priority there would lift this. */
export function chooseDowned(step: AuthoritativeStep) {
    const { world } = step;
    if (world.queryFirst(DownedTrait) === undefined) return;
    readEach(world, players, (_, player) => {
        const presser = isPlayer(player) ? findCharacter(world, player) : null;
        const choice = player.get(InteractChoiceTrait);
        if (
            !presser ||
            !choice ||
            presser.has(DownedTrait) ||
            readHealInUse(presser)
        )
            return;
        const interactable = findDownedInReach(world, presser);
        if (!interactable?.has(InteractTrait)) return;
        if (choice.interactable === interactable && choice.presser === presser)
            return;
        setTrait(step, player, InteractChoiceTrait, { interactable, presser });
    });
}

/** Each knocked-out player's prompt pressed this step from within the
 *  revive's reach, with who pressed. */
export function* readRevivePresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const reviver = record.by;
        if (
            entity?.has(DownedTrait) &&
            reviver?.isAlive() &&
            isInReviveReach(entity, reviver)
        )
            yield { downed: entity, reviver };
    }
}
