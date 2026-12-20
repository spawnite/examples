import type { World } from "@spawnite/engine/core";
import {
    findPipNamedStep,
    findPipSpan,
    goalChapters,
    isPipSpanDone,
    readGoalWords,
    readMineFacts,
    readPipName,
    stripSoftHyphens,
    type ChapterFacts,
    type ChapterRule,
} from "./goalPlate";
import {
    findSpanLead,
    GuideStep,
    guideSteps,
    readGuideStep,
    readLedStep,
    TrackedStepTrait,
} from "./guide";
import { FarmItem } from "./items";
import { FarmMap, FarmMapTrait, isMapOpen } from "./maps";
import { readMineRoadSteps } from "./mineRoad";
import { isBakeryStaffed, isFirstCartRunComplete } from "./harbourRoad";
import { isFarmHandHired } from "./farmJob";
import { isWorkshopStanding } from "./requests";
import { bakery, mill } from "./workshops";

//  Satisfactory's Space Elevator and Stardew Valley's Community Center
//  each name one far goal and break it into named parts. Here the far
//  goal is the route of the four maps: each handed to its villagers in
//  turn, then ore brought from the mine to the smith.

/** Where a map stands on the route. */
export enum RouteState {
    /** Its chapter done: the map runs itself. */
    Running = "running",
    /** The map whose chapter the player works through now. */
    Now = "now",
    /** Shut until the map before it runs. */
    Ahead = "ahead",
}

/** One step of a chapter on the route, by its name and the chain's step
 *  it ends at, and whether it is done. */
export interface RouteStep {
    name: string;
    end: GuideStep;
    isDone: boolean;
    /** Not built yet: it comes in an update. */
    isComing?: boolean;
    /** Whether the guide leads to it now, at the player's press. */
    isGuided?: boolean;
    /** Whether the plate leads to one of its steps now. */
    isCurrent?: boolean;
    /** The plate's words for the step it waits on, which a press leads
     *  to first, such as a house's repair before its villager's hire, as
     *  plain words for the step's label. */
    waitsOn?: string;
}

/** One map on the route: its chapter's name, where it stands, whether
 *  the player stands on it, and whether the route focuses it, with its
 *  chapter's steps. */
export interface RouteStop {
    map: FarmMap;
    title: string;
    state: RouteState;
    isHere: boolean;
    isFocus: boolean;
    steps: readonly RouteStep[];
}

/** The maps the route shows, in its order. */
//  The inside is the mine's on the route, whose chapter it carries on,
//  and the glade stands before the route.
export const routeMaps: readonly FarmMap[] = Object.values(FarmMap).filter(
    (map) => map !== FarmMap.MineInside && map !== FarmMap.Glade,
);

/** `map`'s chapter in the plate's table, or none yet. */
const findChapter = (map: FarmMap) =>
    goalChapters.find((chapter) => chapter.map === map);

/** The chapter whose pips hold the one ending at `end`, or none. */
const findPipChapter = (end: GuideStep) =>
    goalChapters.find(({ pips }) => pips.some((pip) => pip.end === end));

/** What the route's pips read on `world`, where they stand. */
const readRouteFacts = (world: World): ChapterFacts => ({
    isMillBuilt: isWorkshopStanding(world, mill.name),
    isBakeryBuilt: isWorkshopStanding(world, bakery.name),
    isBakeryStaffed: isBakeryStaffed(world),
    isFarmHandHired:
        isMapOpen(world, FarmMap.Village) || isFarmHandHired(world),
    isCartRunComplete: isFirstCartRunComplete(world),
    ...readMineFacts(world),
});

/** Each of `chapter`'s steps by name, done as `isRouteStepDone` reads. */
function readRouteSteps(world: World, chapter: ChapterRule) {
    return chapter.pips.map((pip) => ({
        name: readPipName(pip),
        end: pip.end,
        isDone: isRouteStepDone(world, pip.end),
        ...(pip.isComing && { isComing: true }),
    }));
}

/** Whether the map after `map` on the route stands open. */
function isNextMapOpen(world: World, map: FarmMap) {
    const next = routeMaps[routeMaps.indexOf(map) + 1];
    return !!next && isMapOpen(world, next);
}

//  A step whose road already stands open counts done, as the objective
//  page says, so a map runs once the next opens, or once the guide is
//  past its chapter's last pip.
/** Whether `map`'s chapter is done. */
function isRunning(world: World, map: FarmMap) {
    if (isNextMapOpen(world, map)) return true;
    const chapter = findChapter(map);
    return (
        !!chapter &&
        readRouteSteps(world, chapter).every(({ isDone }) => isDone)
    );
}

/** Whether the guide has reached `map`'s chapter: false on a farm begun
 *  again, whose guide stands back at its first goal. A map with no
 *  chapter in the plate's table yet counts begun. */
export function isChapterBegun(world: World, map: FarmMap) {
    const chapter = findChapter(map);
    return (
        !chapter ||
        guideSteps.indexOf(readGuideStep(world)) >=
            guideSteps.indexOf(chapter.from)
    );
}

/** What `readRoute` takes: whether the route shows at a chapter's end. */
export interface ReadRouteOptions {
    isEnd?: boolean;
}

//  A map's road decides its lock, not the chapters' order: a map opened
//  past one whose chapter is not done, as a dev page opened by its
//  address leaves the farm, stands open, never locked, and a map whose
//  own road is shut stays locked whatever the map past it.
/** Where a map stands on the route: each open map whose chapter is not
 *  done is a map now, the first of them the one a chapter's end
 *  focuses, and each shut one ahead. */
const readStates = (world: World) =>
    routeMaps.map((map) => {
        if (!isMapOpen(world, map)) return RouteState.Ahead;
        return isRunning(world, map) ? RouteState.Running : RouteState.Now;
    });

/** What `readStopSteps` takes: the stop's map, where it stands, and
 *  whether the route focuses it. */
type StopStepsOptions = Pick<RouteStop, "map" | "state" | "isFocus">;

/** The steps a stop lists: the mine's whatever the route focuses, its
 *  road's while it is shut and the harbour stands open, as its gate's card
 *  does, none before the player reaches the harbour, and once open its
 *  chapter's pips; on any other stop the route focuses, its chapter's. */
function readStopSteps(
    world: World,
    { map, state, isFocus }: StopStepsOptions,
): RouteStep[] {
    const chapter = findChapter(map);
    //  By the saved road, so the card reads alike on every map.
    if (map === FarmMap.Mine && !isMapOpen(world, map))
        return isMapOpen(world, FarmMap.Harbour)
            ? readMineRoadSteps(world)
            : [];
    //  The mine's chapter lists on every map, each pip met, to do or
    //  coming, as its design asks.
    if (!isFocus && map !== FarmMap.Mine) return [];
    //  A map that runs keeps its steps done, whatever a villager on it
    //  stopped doing since.
    if (!chapter) return [];
    return readRouteSteps(world, chapter).map((step) => ({
        ...step,
        isDone: step.isDone || state === RouteState.Running,
    }));
}

/** `step` as a press on it leads: done once none of its chain's steps is
 *  left, though the chain has not reached it, guided while the player's
 *  press leads to it, and what it waits on where a press leads to a step
 *  before the one its name says. */
function readStepLead(world: World, step: RouteStep): RouteStep {
    if (step.isDone || step.isComing) return step;
    const span = findPipSpan(step.end);
    const lead = span && findSpanLead(world, span);
    if (!span || !lead) return { ...step, isDone: true };
    const isGuided = world.get(TrackedStepTrait)?.end === step.end;
    const at = guideSteps.indexOf(readLedStep(world));
    const isCurrent =
        at >= guideSteps.indexOf(span.from) &&
        at <= guideSteps.indexOf(span.end);
    //  It waits only on a step before the one its name says, as the
    //  plate's then reads, so "Build the mill" never waits on itself.
    const isBeforeNamed =
        guideSteps.indexOf(lead) <
        guideSteps.indexOf(findPipNamedStep(step.end));
    if (!isBeforeNamed || lead === GuideStep.Done)
        return { ...step, isGuided, isCurrent };
    return {
        ...step,
        isGuided,
        isCurrent,
        waitsOn: stripSoftHyphens(readGoalWords(lead, FarmItem.Wheat).title),
    };
}

//  The book's rows and a pressed step's track both read this, so the
//  plate never keeps leading to a step the book has ticked, as Hazel's
//  hire ticks once her handshake opens the village's road, before the
//  walk there. A track reads it each step, so it reads the facts only
//  for a pip whose rule needs them.
/** Whether the Route step ending at `end` is done: its chapter's road on
 *  open, none of its chain's steps left, or its pip filled, by its saved
 *  fact or by the chain past it with what it builds standing. */
export function isRouteStepDone(world: World, end: GuideStep) {
    const chapter = findPipChapter(end);
    const pip = chapter?.pips.find((pip) => pip.end === end);
    if (!chapter || !pip || isNextMapOpen(world, chapter.map)) return true;
    if (!pip.isComing && isPipSpanDone(world, end)) return true;
    const isPast =
        guideSteps.indexOf(end) < guideSteps.indexOf(readGuideStep(world));
    if (!pip.isReached && !pip.isMet) return isPast;
    const facts = readRouteFacts(world);
    return (
        pip.isReached?.(facts) === true ||
        (isPast && (pip.isMet?.(facts) ?? true))
    );
}

/** The four maps in the route's order: those that run, the one the player
 *  works through now, and those ahead.
 *  The book focuses the map the player stands on, with its chapter's
 *  steps; a chapter's end focuses the map now, before the player walks
 *  there. */
export function readRoute(
    world: World,
    { isEnd = false }: ReadRouteOptions = {},
): RouteStop[] {
    const states = readStates(world);
    const standing = world.get(FarmMapTrait)?.map;
    //  The mine's inside stands on the route as the mine.
    const here = standing === FarmMap.MineInside ? FarmMap.Mine : standing;
    const focus = isEnd ? routeMaps[states.indexOf(RouteState.Now)] : here;
    return routeMaps.map((map, index) => {
        const chapter = findChapter(map);
        const state = states[index] ?? RouteState.Ahead;
        const isFocus = map === focus;
        //  The shut mine lists the harbour's last steps too, so only the
        //  chapter a step belongs to marks it current.
        const steps = readStopSteps(world, { map, state, isFocus }).map(
            (step) => {
                const read = readStepLead(world, step);
                const isOwn = chapter?.pips.some(({ end }) => end === step.end);
                return isOwn ? read : { ...read, isCurrent: false };
            },
        );
        return {
            map,
            title: chapter?.title ?? "",
            state,
            isHere: map === here,
            isFocus,
            steps,
        };
    });
}
