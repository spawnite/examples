import { homePressTolerance } from "../home/pressTolerance";
import {
    addTrait,
    createQuery,
    defineEvent,
    emitEvent,
    findCharacterPlayer,
    InteractedEvent,
    InteractTrait,
    readEach,
    readEvents,
    readPlayerId,
    removeTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import { GroupTrait, isFixtureGroup } from "../group/group";
import { readCardHelpers } from "../night/list";
import { isRunning, SiegeTrait } from "../night/siege";
import { isLanternUser, LanternTrait, type LanternRecord } from "./lantern";

//  A lantern's window opens on the interact key, as a chest does. Each
//  lantern of a group stands an Interact while no night is fought at it.
//  A member's
//  press, or a press by a helper on a home's card, tells that player's page
//  alone to open the window.

/** Metres from a lantern a player opens its window at. */
export const lanternOpenReach = 3;

/** The prompt a lantern's Interact stands with, which a member's page
 *  words for itself. */
const openPrompt = "Open the lantern";

/** A member's press on a lantern, emitted on the lantern to that member
 *  alone. */
export const LanternOpenedEvent = defineEvent("lanternOpened");

const lanterns = createQuery(LanternTrait);
const sieges = createQuery(SiegeTrait);
//  Scratch, written in place: the lanterns a night is fought at.
const fought = new Set<Entity>();

/** Stands each group's lantern's Interact while no night is fought at it,
 *  and takes it down while one is. The sieges are walked once a step, not
 *  once a lantern. */
export function keepLanternPrompts(step: AuthoritativeStep) {
    fought.clear();
    readEach(step.world, sieges, ([record], siege) => {
        if (record.lantern && isRunning(siege)) fought.add(record.lantern);
    });
    readEach(step.world, lanterns, (_traits, lantern) => {
        const isWanted =
            lantern.get(LanternTrait)?.group != null && !fought.has(lantern);
        const has = lantern.has(InteractTrait);
        if (isWanted && !has)
            addTrait(step, lantern, InteractTrait, {
                prompt: openPrompt,
                radius: lanternOpenReach,
                distanceTolerance: homePressTolerance,
            });
        else if (!isWanted && has) removeTrait(step, lantern, InteractTrait);
    });
}

/** Whether the player can open this lantern's window. A fixture home
 *  has the empty group the window allows anyone to use. */
export function mayOpenLantern(
    lantern: Pick<LanternRecord, "group" | "planter">,
    playerId: string,
) {
    if (lantern.planter === "") {
        const group = lantern.group?.get(GroupTrait);
        if (group && isFixtureGroup(group)) return true;
    }
    return isLanternUser(lantern, playerId);
}

/** Tells each permitted player who pressed the lantern's Interact since
 *  the last step to open its window. */
export function answerLanternPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const lantern = entity?.get(LanternTrait);
        if (!entity || !lantern || !record.by) continue;
        const player = findCharacterPlayer(step.world, record.by);
        const account = player && readPlayerId(player);
        //  A helper on a home's card opens its window too.
        if (
            player &&
            account &&
            (mayOpenLantern(lantern, account) ||
                readCardHelpers(step.world, entity).includes(account))
        )
            emitEvent(step, LanternOpenedEvent, { entity, to: player });
    }
}
