import {
    defineTrait,
    readGameSeconds,
    readSecondsSince,
    setTrait,
    type Authority,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    advanceGatherable,
    advanceRequestBoard,
    advanceWorkshop,
    GatherableTrait,
    RequestBoardTrait,
    WorkshopTrait,
} from "../kits/diorama-village";
import { BarnTrait, layBarn } from "./barn";
import { WelcomeBackTrait } from "./closedTime";
import { FarmItem } from "./items";
import { FarmMap, FarmMapTrait } from "./maps";
import { OrchardTrait } from "./orchard";
import { PlotTrait } from "./plot";
import { advancePlot } from "./plotTimer";
import {
    advanceOrchardTree,
    countGatherableRun,
    countWorkshopRun,
} from "./sleep";
import type { VillagerJob } from "./jobs";
import {
    countStacked,
    countUp,
    createEmptyNightRun,
    type ItemCounts,
    type NightRun,
} from "./tally";

//  Stardew Valley runs every location's crops at the day's end wherever
//  the farmer stands, and Hay Day's fields grow while the game is away.
//  Here a map the player left stands still, unmounted, and runs on by the
//  time away as the player walks back onto it, with the code a slept
//  night runs, and a card says what ran, as the night's report does.
// ponytail: the time away is the game's own, a number on each map's
// part; the engine's read of the seconds a level stood unmounted
// takes its place.

/** How long the player was away from a map: the game seconds, a night
 *  slept elsewhere and a load's closed time among them, and the dawns the
 *  farm's day turned at. */
export interface AwayTime {
    seconds: number;
    days: number;
}

/** Seconds the card stands after an arrival before it goes. */
export const arrivalReportSeconds = 8;

/** On the world: what the map the player arrived on ran while they were
 *  away, which the card at the screen's top shows, the places it counted,
 *  and when it last counted. `map` is null while the card stands down. */
export const ArrivalReportTrait = defineTrait("arrivalReport", {
    map: null as FarmMap | null,
    run: createEmptyNightRun,
    //  A development build mounts each entity twice, and each mount
    //  restores and runs on its part again from the kept land.
    counted: (): string[] => [],
    atSeconds: 0,
    /** The coins the villagers' sales paid the wallet meanwhile, such as
     *  the village bakery's customers' from a crate already stocked. */
    coins: 0,
});

/** The lists of a run that count by item or kind. */
const runLists = [
    "ripened",
    "made",
    "regrown",
    "laid",
    "fruit",
    "carted",
] as const;

/** Adds each count of `from` into `into`. */
function addRun(into: NightRun, from: NightRun) {
    for (const list of runLists)
        for (const [item, count] of Object.entries(from[list]))
            //  Object.entries loses the key type, and every list counts by
            //  a string key of its own set.
            countUp(into[list] as Record<string, number>, item, count);
    for (const [job, counts] of Object.entries(from.stacked) as [
        VillagerJob,
        ItemCounts,
    ][])
        for (const [item, count] of Object.entries(counts) as [
            FarmItem,
            number,
        ][])
            countStacked(into, { job, item, count });
    for (const [job, coins] of Object.entries(from.earned) as [
        VillagerJob,
        number,
    ][])
        countUp(into.earned, job, coins);
}

const isRunEmpty = (run: NightRun) =>
    runLists.every((list) => Object.keys(run[list]).length === 0) &&
    Object.keys(run.stacked).length === 0 &&
    Object.keys(run.earned).length === 0;

/** Whether the arrival's card stands with something the map ran. */
export function isArrivalRunShown(world: World) {
    const report = world.get(ArrivalReportTrait);
    return !!report?.map && (!isRunEmpty(report.run) || report.coins > 0);
}

/** A fed barn's missed dawn, as `layAtDawn` lays at a dawn the player
 *  saw, counted into `run`. */
function layWhileAway(writer: Authority, barn: Entity, run: NightRun) {
    const laid = layBarn(writer, barn);
    if (!laid) return;
    countUp(run.laid, FarmItem.Egg, laid.eggs);
    countUp(run.laid, FarmItem.Milk, laid.milk);
}

/** What `catchUpLandPart` takes: the entity just restored, its place on
 *  its map, and the time the player was away. */
export interface CatchUpOptions {
    entity: Entity;
    place: string;
    away: AwayTime;
}

/** Runs `entity`, a part of the map the player arrived on just restored
 *  from the save, on by the time `away`: a plot through its stages, a
 *  bare orchard tree's regrowth, a workshop's batch, a tree's, boulder's
 *  or woodlot spot's wait, a board's empty slots, and a fed barn's dawn,
 *  the job's land with the player's. Counts what ran at `place` into the
 *  arrival's card, once. */
export function catchUpLandPart(
    writer: Authority,
    world: World,
    { entity, place, away }: CatchUpOptions,
) {
    const run = createEmptyNightRun();
    const { seconds } = away;
    const options = { seconds, run };
    if (seconds > 0) {
        if (entity.has(PlotTrait)) advancePlot(writer, world, entity, options);
        if (entity.has(OrchardTrait))
            advanceOrchardTree(writer, world, entity, options);
        if (entity.has(WorkshopTrait)) {
            countWorkshopRun(entity, options);
            advanceWorkshop(writer, entity, seconds);
        }
        if (entity.has(GatherableTrait)) {
            countGatherableRun(entity, options);
            advanceGatherable(writer, entity, seconds);
        }
        if (entity.has(RequestBoardTrait))
            advanceRequestBoard(writer, entity, seconds);
    }
    if (away.days > 0 && entity.has(BarnTrait))
        layWhileAway(writer, entity, run);
    countArrivalRun(writer, world, { place, run });
}

/** What `countArrivalRun` takes: the place the run is counted for, once,
 *  the run, and the coins it paid the wallet. */
export interface ArrivalRunOptions {
    place: string;
    run: NightRun;
    /** @defaultValue 0 */
    coins?: number;
    /** Whether a load's own settle ran it, which counts on the
     *  welcome-back card whatever crossing the load finishes.
     *  @defaultValue false */
    isLoad?: boolean;
}

/** Counts what ran at `place` while the player was away into the
 *  arrival's card, once a place. On a load past closed time it counts
 *  into the welcome-back card instead, since a load's own map ran only
 *  the closed seconds. */
export function countArrivalRun(
    writer: Authority,
    world: World,
    { place, run, coins = 0, isLoad = false }: ArrivalRunOptions,
) {
    const card = world.get(WelcomeBackTrait);
    if (
        card &&
        card.movedSeconds > 0 &&
        (isLoad || world.get(FarmMapTrait)?.from === null)
    ) {
        if ((isRunEmpty(run) && coins <= 0) || card.counted.includes(place))
            return;
        const total = createEmptyNightRun();
        addRun(total, card.run);
        addRun(total, run);
        //  The card names who made each good, so it stands for a
        //  villager's goods or coins, not for a crop or a tree alone.
        const isEarned =
            coins > 0 ||
            Object.values(run.stacked).some(
                (counts) => Object.keys(counts).length > 0,
            );
        setTrait(writer, world, WelcomeBackTrait, {
            run: total,
            coins: card.coins + coins,
            counted: [...card.counted, place],
            isShown: card.isShown || isEarned,
        });
        return;
    }
    const report = world.get(ArrivalReportTrait);
    if ((isRunEmpty(run) && coins <= 0) || report?.counted.includes(place))
        return;
    const total = createEmptyNightRun();
    if (report?.map) addRun(total, report.run);
    addRun(total, run);
    setTrait(writer, world, ArrivalReportTrait, {
        map: world.get(FarmMapTrait)?.map ?? FarmMap.Farm,
        run: total,
        counted: [...(report?.counted ?? []), place],
        atSeconds: readGameSeconds(world),
        coins: (report?.map ? report.coins : 0) + coins,
    });
}

/** Stands the arrival's card down: at once, as the player leaves a map
 *  or a save loads. */
export function clearArrivalReport(writer: Authority, world: World) {
    setTrait(writer, world, ArrivalReportTrait, {
        map: null,
        run: createEmptyNightRun(),
        counted: [],
        coins: 0,
    });
}

/** Stands the arrival's card down once its seconds have run. */
export function endArrivalReport(step: AuthoritativeStep) {
    const report = step.world.get(ArrivalReportTrait);
    if (
        report?.map &&
        readSecondsSince(step, report.atSeconds) >= arrivalReportSeconds
    )
        clearArrivalReport(step, step.world);
}
