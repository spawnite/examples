import { HealthTrait, type Entity } from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import { HealItem, isHealItem } from "../deep/heals";
import { readQuickItemInHand, readSelectedQuickItem } from "./quickHand";

//  The line that teaches the quick key, over the quick item's card: the
//  heal lesson, whose turn and mark are the lessons' own, as
//  wiki/mechanics/night.md says.

/** How the line says to heal: a press where the card shows a heal at hand,
 *  and a hold, for the wheel, where only another one is. */
export enum HealLesson {
    Press = "Press",
    Hold = "Hold",
}

/** What the line's moment reads of the player. */
export interface HealLessonState {
    health: number;
    maximum: number;
    /** How many the card shows of its heal, 0 where it shows none. */
    shownHeals: number;
    /** How many of every heal are in the bag. */
    heals: number;
    isHealInHand: boolean;
}

/** The line, or null where its moment does not stand: hurt, with a heal,
 *  and none in hand. */
export function readHealLesson({
    health,
    maximum,
    shownHeals,
    heals,
    isHealInHand,
}: HealLessonState): HealLesson | null {
    if (isHealInHand || heals <= 0) return null;
    if (health <= 0 || health >= maximum) return null;
    return shownHeals > 0 ? HealLesson.Press : HealLesson.Hold;
}

/** The heal lesson's line for `character` now, or null. */
export function readCharacterLesson(character: Entity) {
    const health = character.get(HealthTrait);
    const inHand = readQuickItemInHand(character);
    const selected = readSelectedQuickItem(character);
    return readHealLesson({
        health: health?.current ?? 0,
        maximum: health?.maximum ?? 0,
        shownHeals: isHealItem(selected) ? countItem(character, selected) : 0,
        heals:
            countItem(character, HealItem.Bandage) +
            countItem(character, HealItem.Tonic),
        isHealInHand: inHand !== null && isHealItem(inHand),
    });
}
