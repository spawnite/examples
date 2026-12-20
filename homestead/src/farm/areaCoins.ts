import {
    addCoins,
    defineTrait,
    readEvents,
    setTrait,
    type Authority,
    type AuthoritativeStep,
    type World,
} from "@spawnite/engine/core";
import { RequestFilledEvent } from "../kits/diorama-village";
import { FarmMap, FarmMapTrait } from "./maps";
import { ItemsSoldEvent, StallTrait } from "./plot";
import { readFarmHours, readHoursDay } from "./farmHours";

//  The coins each map made on each farm day, which the world map's coin
//  chip reads, and the night's report can: Stardew Valley's shipping bin
//  and Hay Day's sales count a day's takings the same way (from memory).

/** The farm days the record keeps: a week, so it stays small however long
 *  the farm runs. */
export const areaCoinDays = 7;

/** One farm day's coins, by the map they came from. */
export interface AreaCoinDay {
    /** The farm day, which turns at dawn, as `readFarmHours` counts. */
    day: number;
    coins: Partial<Record<FarmMap, number>>;
}

/** On the world: the last `areaCoinDays` farm days' coins by map, oldest
 *  first, each day that made any. */
export const AreaCoinsTrait = defineTrait("areaCoins", {
    days: (): AreaCoinDay[] => [],
});

/** The farm day `world` stands in, which turns at dawn. */
const readFarmDay = (world: World) => readHoursDay(readFarmHours(world));

/** Counts `coins` toward `area`'s takings today, and drops the days past
 *  the record's week. */
export function creditAreaCoins(
    writer: Authority,
    world: World,
    area: FarmMap,
    coins: number,
) {
    if (coins <= 0) return;
    const today = readFarmDay(world);
    const days = (world.get(AreaCoinsTrait)?.days ?? []).filter(
        ({ day }) => day > today - areaCoinDays && day !== today,
    );
    const held = world
        .get(AreaCoinsTrait)
        ?.days.find(({ day }) => day === today);
    days.push({
        day: today,
        coins: { ...held?.coins, [area]: (held?.coins[area] ?? 0) + coins },
    });
    setTrait(writer, world, AreaCoinsTrait, { days });
}

/** Pays `coins` into `holder`'s wallet, as `addCoins` does, and counts
 *  them toward `area`'s takings today: the map they were made on, which a
 *  ship at the quay names as the harbour wherever the player stands. */
export function addFarmCoins(
    step: AuthoritativeStep,
    holder: Parameters<typeof addCoins>[1],
    coins: number,
    area: FarmMap,
) {
    addCoins(step, holder, coins);
    creditAreaCoins(step, step.world, area, coins);
}

/** The coins `area` made today. */
export function readAreaCoins(world: World, area: FarmMap) {
    const today = readFarmDay(world);
    return (
        world.get(AreaCoinsTrait)?.days.find(({ day }) => day === today)?.coins[
            area
        ] ?? 0
    );
}

/** The map the player stands on, whose stall or board a sale there pays
 *  from. */
export const readStandingMap = (world: World) =>
    world.get(FarmMapTrait)?.map ?? FarmMap.Farm;

/** Counts each sale at a stall and each request the board filled this
 *  step toward the map the player stands on. Both pay by `addCoins`
 *  themselves: the stall's module loads before this one can, and the
 *  board is a kit's, so their events name the coins. */
export function creditEventCoins(step: AuthoritativeStep) {
    const credit = (coins: number) =>
        creditAreaCoins(step, step.world, readStandingMap(step.world), coins);
    for (const { entity, record } of readEvents(step, ItemsSoldEvent))
        if (entity?.has(StallTrait)) credit(record.coins);
    for (const { record } of readEvents(step, RequestFilledEvent))
        credit(record.coins);
}
