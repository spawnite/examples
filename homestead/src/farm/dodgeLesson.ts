import {
    createQuery,
    DownedTrait,
    readTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { DashTrait } from "../combat/dashCut";
import { EnemyTrait } from "../combat/enemyGroups";
import { HayknotTrait, hayknotVariants } from "../combat/hayknots";
import { dashSwitch } from "../combat/swordplay";
import { isSwordCrafted } from "./benchWeapons";
import { combatSwitches } from "./combat";
import { FarmMap, FarmMapTrait } from "./maps";

//  Hades shows its dash's key in the first rooms of a first run, where
//  the first enemies come (from memory). The glade teaches stepping away
//  from a swing, so on the farm the dash's lesson waits for the first
//  enemy that notices the player, where a dodge first matters.

/** The dash's lesson on the farm: its line, and the call beside the
 *  key or the pad's button, or under the button a finger taps. */
export const dodgeLesson = {
    line: "Dash out of its way",
    calls: { key: "Dodge", touch: "Tap to dodge", pad: "Dodge" },
} as const;

/** The maps that keep the dash off: the glade, whose hayknot dummy
 *  teaches stepping away before the dash, and the mine's inside, which
 *  draws no sword or bar. */
const dashlessMaps: ReadonlySet<FarmMap> = new Set([
    FarmMap.Glade,
    FarmMap.MineInside,
]);

//  Set here rather than beside the other switches in combat.ts, which the
//  maps import: the guide's lessons load this file wherever the farm runs.
dashSwitch.isOn = (world) => {
    const map = world.get(FarmMapTrait)?.map;
    return combatSwitches.dash && map !== undefined && !dashlessMaps.has(map);
};

/** The farm's enemies, each a hayknot. */
export const enemies = createQuery(EnemyTrait, HayknotTrait);

/** Whether `enemy`, standing and no training dummy, notices the player. */
export function isNoticing(enemy: Entity) {
    const hayknot = readTrait(enemy, HayknotTrait);
    return (
        !!hayknot?.isNoticing &&
        !hayknotVariants[hayknot.variant].isDummy &&
        !enemy.has(DownedTrait)
    );
}

/** Whether an enemy standing on `world` has noticed the player, a
 *  training dummy aside. */
export function isNoticedByEnemy(world: World) {
    for (const enemy of world.query(enemies))
        if (isNoticing(enemy)) return true;
    return false;
}

/** Whether the dash can be pressed on `world`: on, and the sword made,
 *  since the dash is the sword's. */
export const isDodgeOn = (world: World) =>
    dashSwitch.isOn(world) && isSwordCrafted(world);

/** Whether `character` has dashed since it appeared. */
export const hasDashed = (character: Entity) =>
    (readTrait(character, DashTrait)?.count ?? 0) > 0;
