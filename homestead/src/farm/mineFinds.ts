import { defineTrait, type World } from "@spawnite/engine/core";
import type { MineRoom } from "./mineRooms";

//  The mine inside's finds the player changes by the day or once, apart
//  from its rules in mineInside.ts so the stall reads the shelf with no
//  loop between them.

/** On the world: the inside's finds that change by the day or once, the
 *  player's, so the land save keeps them beside the inside's part: each
 *  torch lit by its spot's id, each glowcap patch's farm day picked, the
 *  farm day the vein was last cut out, each room's geode, and the fossils
 *  set on the miners' shelf. */
export const MineFindsTrait = defineTrait("mineFinds", {
    litTorches: (): string[] => [],
    pickedGlowcaps: (): Record<string, number> => ({}),
    veinSpentOnDay: null as number | null,
    geodes: (): Partial<Record<MineRoom, MineGeode>> => ({}),
    shelf: 0,
});

/** A room's geode: the spot it stands on, the farm day it was placed
 *  there, and the last dawn it was kept through cut partway, which a
 *  spent one waits a dawn past. Its swings, its rolled reward and
 *  whether it is spent the kit's gatherable keeps, under a key that names
 *  the day it was placed. */
export interface MineGeode {
    spot: string;
    placedOnDay: number;
    /** @defaultValue its `placedOnDay` */
    keptOnDay?: number;
}

/** The fossil shelf's places, what each fossil set pays once, and the
 *  price a fossil sells for at the stall once the shelf is full. */
export const shelfRules = { places: 6, coins: 50, fossilPrice: 30 };

/** The fossils set on the shelf on `world`. */
export const readShelf = (world: World) =>
    world.get(MineFindsTrait)?.shelf ?? 0;

/** Whether every place on the shelf holds a fossil: its milestone, and
 *  a fossil's sale at the stall. */
export const isShelfFull = (world: World) =>
    readShelf(world) >= shelfRules.places;
