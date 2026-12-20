import { readTrait, type Entity, type World } from "@spawnite/engine/core";
import { SkillName } from "../combat/skillHits";
import { skillsSwitch } from "../combat/swordplay";
import { TripleSlashTrait } from "../combat/tripleSlash";
import { isSwordCrafted } from "./benchWeapons";
import { enemies, isNoticing } from "./dodgeLesson";
import { combatSwitches } from "./combat";
import { FarmMap, FarmMapTrait } from "./maps";

//  Hades shows a new boon's key as the next fight starts (from memory).
//  The farm's dodge is taught first, as the first enemy notices the
//  player, so the slash waits for the next one: one lesson in a fight at
//  a time, each where it helps.

/** The multi slash's lesson on the farm: its line, and the call beside
 *  the key or the pad's button, or under the button a finger taps. The
 *  call names the slash as its button on the bar does. */
export const skillLesson = {
    line: "Cut it down with a skill",
    calls: { key: "Multi slash", touch: "Tap to slash", pad: "Multi slash" },
} as const;

//  Set here, as the dash's switch is in dodgeLesson.ts, rather than beside
//  the switches in combat.ts, which the maps import.
const farmSkillsOn = new Set<string>(combatSwitches.skills);

/** The maps where the skills `combatSwitches.skills` lists work: none
 *  today. They arrive on the first map after the farm that fights, once
 *  they are polished, so a map added here draws them on its bar and
 *  brings the slash's lesson. A test adds the farm to drive them. */
export const skillMaps = new Set<FarmMap>();

/** The farm's rule for the skills: those `combatSwitches.skills` lists,
 *  on the maps `skillMaps` holds. Gatewick puts this back as it goes. */
export const isFarmSkillOn: typeof skillsSwitch.isOn = (world, skill) => {
    const map = world.get(FarmMapTrait)?.map;
    return farmSkillsOn.has(skill) && map !== undefined && skillMaps.has(map);
};
skillsSwitch.isOn = isFarmSkillOn;

/** For each world whose dodge lesson is done, the enemies that noticed
 *  the player before they could bring the slash's lesson, until each lets
 *  the player go. */
const staleNotices = new WeakMap<World, Set<Entity>>();

//  The dodge's lesson ends at the first dash, often with its enemy still
//  on the player, so a notice that began before then is the dodge's and
//  brings no second lesson in the same breath.
// ponytail: kept per world in memory, so a reload counts every enemy then
// noticing as stale, which only waits for the next notice.
/** Whether an enemy began to notice the player on `world` since
 *  `isArmed` first held, the dodge's lesson done: the next enemy, never
 *  the one still on the player. Read it on every step while the lesson
 *  waits, so it sees each notice begin. */
export function isNoticedAfresh(world: World, isArmed: boolean) {
    if (!isArmed) {
        staleNotices.delete(world);
        return false;
    }
    let stale = staleNotices.get(world);
    const isFirstRead = !stale;
    if (!stale) {
        stale = new Set();
        staleNotices.set(world, stale);
    }
    let isFresh = false;
    for (const enemy of world.query(enemies)) {
        if (!isNoticing(enemy)) stale.delete(enemy);
        else if (isFirstRead) stale.add(enemy);
        else if (!stale.has(enemy)) isFresh = true;
    }
    return isFresh;
}

/** Whether the multi slash can be pressed on `world`: switched on there,
 *  and the sword made, since the slash is the sword's. */
export const isSlashOn = (world: World) =>
    skillsSwitch.isOn(world, SkillName.TripleSlash) && isSwordCrafted(world);

/** Whether `character` has slashed since it appeared. */
export const hasSlashed = (character: Entity) =>
    (readTrait(character, TripleSlashTrait)?.count ?? 0) > 0;
