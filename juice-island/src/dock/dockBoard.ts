import {
    hashNumbers,
    createQuery,
    defineCommand,
    defineEvent,
    emitEvent,
    EventReplication,
    EventScope,
    defineSave,
    definePlugin,
    defineSystem,
    defineTrait,
    editList,
    findEntity,
    integer,
    list,
    maxCommandBurst,
    maxCommandsPerSecond,
    Phase,
    readCommands,
    readEvents,
    readTrait,
    readUnixSeconds,
    readWorldStanding,
    setTrait,
    WorldStanding,
    type AuthoritativeStep,
    type Authority,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { findCreditedPlayer } from "../workers/helpers";
import { createListTrimStep } from "../records/listSteps";
import type {
    CargoHandle,
    CargoTransferContext,
} from "@spawnite/engine/carrying";
import { BoatTrait, hasOpeningSailed } from "./boat";
import { isSale } from "../juice/bottleBook";
import { chain } from "../juice/chain";
import {
    EastHopperTrait,
    FruitPickedEvent,
    PressTrait,
    readJuicery,
} from "../juice/stations";
import { blendRecipes, blends, fruits } from "../juice/recipes";
import { isRecipeLearned } from "../juice/upgrades";
import { IslandAction, writeIslandLog } from "../records/islandRecord";

//  The dock's tasks: a board of three
//  tasks made of the chain's own actions, one chosen at a time, each
//  finished one a star on the dock's track. Township's three small tasks
//  and Hay Day's wait before a new order are the precedent; nothing here
//  expires.

/** What a task counts: fruit shaken into a player's basket, fruit walked
 *  into a hopper, bottles sold, or bottles loaded onto a boat. */
export enum DockAction {
    Pick = "pick",
    Press = "press",
    Sell = "sell",
    Load = "load",
}

export interface DockTaskRow {
    /** Kept in a saved place, so a row is removed rather than renamed. */
    id: string;
    name: string;
    action: DockAction;
    /** Its picture under the HUD's `assets/ui`. */
    picture: string;
    /** The goods it counts, or every good of its action when left out. */
    counts?: readonly CargoHandle[];
    /** Whether the board draws it only once the Juicery knows a recipe. */
    needsRecipe?: boolean;
    target: number;
}

const { lime, orange } = fruits;

/** The pool the board draws from, about five minutes of one player's
 *  hands each at the board's opening. */
export const dockTasks: readonly DockTaskRow[] = [
    {
        id: "pick-fruit",
        name: "Pick fruit",
        action: DockAction.Pick,
        picture: "lime-tree",
        target: 36,
    },
    {
        id: "pick-oranges",
        name: "Pick oranges",
        action: DockAction.Pick,
        picture: "orange-tree",
        counts: [orange.fruit],
        target: 24,
    },
    {
        id: "fill-hoppers",
        name: "Fill the hoppers",
        action: DockAction.Press,
        picture: "third-press",
        target: 36,
    },
    {
        id: "fill-limes",
        name: "Fill with limes",
        action: DockAction.Press,
        picture: "faster-press",
        counts: [lime.fruit],
        target: 24,
    },
    {
        id: "sell-bottles",
        name: "Sell bottles",
        action: DockAction.Sell,
        picture: "juice-bottle",
        target: 24,
    },
    {
        id: "sell-orange",
        name: "Sell orange juice",
        action: DockAction.Sell,
        picture: "orange-labels",
        counts: [orange.juice],
        target: 12,
    },
    {
        id: "sell-blends",
        name: "Sell blends",
        action: DockAction.Sell,
        picture: "citrus-twist",
        counts: blendRecipes.map((recipe) => blends[recipe].juice),
        needsRecipe: true,
        target: 6,
    },
    {
        id: "load-boats",
        name: "Load the boats",
        action: DockAction.Load,
        picture: "boat",
        target: 12,
    },
];

export interface TrackStep {
    /** Kept in the record's earned steps, so a step is never renamed. */
    id: string;
    stars: number;
    name: string;
    picture: string;
}

/** The dock's track, in the order of the stars each asks for. */
export const trackSteps: readonly TrackStep[] = [
    { id: "bunting", stars: 1, name: "Bunting", picture: "flag" },
    { id: "planters", stars: 3, name: "Planters", picture: "planter" },
    { id: "lights", stars: 6, name: "Dock lights", picture: "dock-lights" },
    { id: "flag", stars: 10, name: "Harbour flag", picture: "flag" },
    { id: "arch", stars: 15, name: "Welcome arch", picture: "welcome-arch" },
];

/** Seconds a finished task's place waits before a new task fills it. */
export const refillSeconds = 8 * 3600;

/** A place holding a task: its row, the target it was drawn with, its
 *  count, and its draw number, which a choice names. */
export interface DockTask {
    task: string;
    target: number;
    count: number;
    draw: number;
}

/** A place waiting for its next task, and the row that finished there,
 *  which its refill never draws. */
export interface DockRefill {
    refillsAtSeconds: number;
    finished: string;
}

export type DockPlace = DockTask | DockRefill;

/** A dock step earned, for its chime: a page hears it only as the step
 *  is earned, never from a record that loads. */
export const DockStepEarnedEvent = defineEvent("dockStepEarned", () => ({}), {
    scope: EventScope.Global,
    replication: EventReplication.Cosmetic,
});

/** The board's places, each a task or a refill. */
const placeCount = 3;

export const DockBoardTrait = defineTrait(
    "islandDockBoard",
    {
        places: list(
            (): DockPlace => ({ refillsAtSeconds: 0, finished: "" }),
            placeCount,
        ),
        chosen: (): number | null => null,
        stars: 0,
        /** The track's steps earned, kept so a moved threshold takes none
         *  away. */
        earned: list("", trackSteps.length),
        draws: 0,
    },
    { types: { stars: "uint32", draws: "uint32" } },
);

/** Version 2 cuts the stored places and steps to their most, which
 *  version 1 kept as plain arrays. */
export const dockBoardSaves = defineSave({
    scopes: ["world"],
    each: DockBoardTrait,
    version: 2,
    migrations: {
        2: createListTrimStep({ places: 3, earned: 5 }),
    },
});

const boardQuery = createQuery(DockBoardTrait);

export function findDockBoard(world: World) {
    return findEntity(world, boardQuery);
}

export function readDockBoard(world: World) {
    const board = findDockBoard(world);
    return (board && readTrait(board, DockBoardTrait)) || undefined;
}

/** Whether the board is open, read from the boat, so no flag is kept. */
export function isDockBoardOpen(world: World) {
    return hasOpeningSailed(world);
}

export function findDockTaskRow(id: string) {
    return dockTasks.find((row) => row.id === id);
}

/** Whether a place holds a task, for a place as written or as read. */
export function isDockTask<Place extends DockPlace | Readonly<DockPlace>>(
    place: Place | undefined,
): place is Extract<Place, { task: string }> {
    return place !== undefined && "task" in place;
}

/** Whether the island has earned the track's step `id`. */
export function isTrackStepEarned(world: World, id: string) {
    return readDockBoard(world)?.earned.includes(id) ?? false;
}

/** The track's next step to earn, or undefined once the dock is complete. */
export function findNextStep(earned: readonly string[]) {
    return trackSteps.find((step) => !earned.includes(step.id));
}

type Writer = Authority | AuthoritativeStep;

export interface CountOptions {
    /** Whose workers moved the goods; a hire's, or none, counts nothing. */
    carrier: Entity | null;
    action: DockAction;
    /** Each good's cargo name. */
    goods: readonly string[];
}

/** Counts `goods` toward the chosen task when it is of `action` and a
 *  player's hands moved them, in the caller's transaction. The count that
 *  reaches the target finishes the task once: a star, each step it earns,
 *  a log line, a refill eight hours on and the next task chosen. Goods
 *  past the target count nothing. */
export function countDockTask(
    writer: Writer,
    world: World,
    { carrier, action, goods }: CountOptions,
) {
    const player = carrier && findCreditedPlayer(world, carrier);
    const entity = findDockBoard(world);
    const board = entity && readTrait(entity, DockBoardTrait);
    if (!player || !entity || !board || board.chosen === null) return;
    const place = board.places[board.chosen];
    const row = isDockTask(place) ? findDockTaskRow(place.task) : undefined;
    if (!isDockTask(place) || !row || row.action !== action) return;
    const counted = goods.filter(
        (cargo) => !row.counts || row.counts.some(({ name }) => name === cargo),
    ).length;
    if (counted === 0) return;
    const count = Math.min(place.target, place.count + counted);
    const places = editList(writer, entity, DockBoardTrait.fields.places);
    if (count < place.target) {
        places.set(board.chosen, { ...place, count });
        return;
    }
    places.set(board.chosen, {
        refillsAtSeconds: readUnixSeconds(world) + refillSeconds,
        finished: place.task,
    });
    const stars = board.stars + 1;
    //  Each step `stars` reaches, never taking one away.
    const earned = editList(writer, entity, DockBoardTrait.fields.earned);
    const before = earned.length;
    for (const step of trackSteps)
        if (step.stars <= stars && !earned.items.includes(step.id))
            earned.push(step.id);
    setTrait(writer, entity, DockBoardTrait, {
        chosen: findNextTask(places.items, board.chosen),
        stars,
    });
    if (earned.length > before) emitEvent(writer, DockStepEarnedEvent, {});
    writeIslandLog(writer, world, {
        player,
        action: IslandAction.Finished,
        thing: place.task,
    });
}

/** The place after `from`, round the board, that holds a task, or null. */
function findNextTask(places: readonly DockPlace[], from: number) {
    for (let offset = 1; offset <= places.length; offset++) {
        const index = (from + offset) % places.length;
        if (isDockTask(places[index])) return index;
    }
    return null;
}

/** Whether a transfer into `to` is of `action`: fruit into a hopper, a sale
 *  at the counter, onto the boat or at the bar, or a load onto the boat. */
function isTransferOf(to: Entity, action: DockAction) {
    if (action === DockAction.Press)
        return to.has(PressTrait) || to.has(EastHopperTrait);
    if (action === DockAction.Sell) return isSale(to);
    return action === DockAction.Load && to.has(BoatTrait);
}

/** A transfer's goods toward the task chosen as it lands, counted once:
 *  a boat load is a sale and a load, so the bottle that finishes one
 *  never counts again toward the task chosen next. */
export function countDockTransfer({
    writer,
    world,
    to,
    carrier,
    items,
}: CargoTransferContext) {
    const chosen = readChosenTask(world);
    const action = chosen && findDockTaskRow(chosen.task)?.action;
    if (!to || !action || !isTransferOf(to, action)) return;
    countDockTask(writer, world, {
        carrier,
        action,
        goods: items.map(({ cargo }) => cargo),
    });
}

function countPicks(step: AuthoritativeStep) {
    for (const { record } of readEvents(step, FruitPickedEvent))
        countDockTask(step, step.world, {
            carrier: record.picker,
            action: DockAction.Pick,
            goods: Array<string>(record.count).fill(record.fruit),
        });
}

interface DrawOptions {
    draw: number;
    /** The row that just finished in the place, which it never draws. */
    except: string;
}

/** A task for a place: a row of an action no other place holds, never
 *  `except`, and one that needs a recipe only once the Juicery knows one,
 *  picked by the draw number. */
function drawTask(
    world: World,
    others: readonly DockPlace[],
    { draw, except }: DrawOptions,
): DockTask {
    const held = new Set(
        others.flatMap((place) => {
            const row = isDockTask(place) && findDockTaskRow(place.task);
            return row ? [row.action] : [];
        }),
    );
    const juicery = readJuicery(world);
    const isBlending = blendRecipes.some((recipe) =>
        isRecipeLearned(juicery, recipe),
    );
    const pool = dockTasks.filter(
        (row) =>
            !held.has(row.action) &&
            row.id !== except &&
            (!row.needsRecipe || isBlending),
    );
    if (pool.length === 0)
        throw new Error(
            "dockBoard.ts: no task row is left to draw; give each action a row that needs no recipe.",
        );
    const row = pool[Math.floor(hashNumbers(draw) * pool.length)];
    return { task: row.id, target: row.target, count: 0, draw };
}

/** Whether a place takes a new task: empty, refilled by now, or holding a
 *  row a later version removed. */
function isDue(place: DockPlace | undefined, now: number) {
    if (place === undefined) return true;
    return isDockTask(place)
        ? !findDockTaskRow(place.task)
        : now >= place.refillsAtSeconds;
}

/** Opens the board with three tasks, fills each place that is due or whose
 *  row a later version removed, and chooses a task while none is. */
function refillBoard(step: AuthoritativeStep) {
    const entity = findDockBoard(step.world);
    const board = entity && readTrait(entity, DockBoardTrait);
    if (!entity || !board || !isDockBoardOpen(step.world)) return;
    const now = readUnixSeconds(step);
    let isAnyDue = board.places.length < placeCount;
    for (const place of board.places) isAnyDue ||= isDue(place, now);
    const isChosenHeld =
        board.chosen !== null && isDockTask(board.places[board.chosen]);
    //  An idle board, the most ticks, allocates nothing.
    if (!isAnyDue && (isChosenHeld || !board.places.some(isDockTask))) return;
    const places = editList(step, entity, DockBoardTrait.fields.places);
    let draws = board.draws;
    for (let index = 0; index < placeCount; index++) {
        const place = places.items[index];
        if (!isDue(place, now)) continue;
        const task = drawTask(
            step.world,
            places.items.filter((_, other) => other !== index),
            {
                draw: draws++,
                except: place && !isDockTask(place) ? place.finished : "",
            },
        );
        if (index < places.length) places.set(index, task);
        else places.push(task);
    }
    const found = places.items.findIndex(isDockTask);
    const chosen =
        board.chosen !== null && isDockTask(places.items[board.chosen])
            ? board.chosen
            : found < 0
              ? null
              : found;
    setTrait(step, entity, DockBoardTrait, { draws, chosen });
}

/** Why the room refuses a choice from the board's sheet. */
export enum DockRefusal {
    /** A visitor helps with the chosen task but never chooses one. */
    Visitor = "visitor",
    /** The second boat has not sailed yet. */
    Unopened = "unopened",
    /** The place holds another task, or none: the sheet was stale. */
    TaskChanged = "task-changed",
}

/** Answers each choice from the board's sheet: a member's or the owner's
 *  of a task still on the board, logged with who chose it. */
function answerChoices(step: AuthoritativeStep) {
    for (const command of readCommands(
        step,
        dockBoard.commands.chooseDockTask,
    )) {
        const entity = findDockBoard(step.world);
        const board = entity && readTrait(entity, DockBoardTrait);
        const place = board?.places[command.payload.place];
        if (readWorldStanding(command.player) === WorldStanding.Visitor)
            command.refuse(DockRefusal.Visitor);
        else if (!isDockBoardOpen(step.world))
            command.refuse(DockRefusal.Unopened);
        else if (
            !entity ||
            !isDockTask(place) ||
            place.draw !== command.payload.draw
        )
            command.refuse(DockRefusal.TaskChanged);
        else {
            setTrait(step, entity, DockBoardTrait, {
                chosen: command.payload.place,
            });
            writeIslandLog(step, step.world, {
                player: command.player,
                action: IslandAction.Chose,
                thing: place.task,
            });
            command.accept();
        }
    }
}

export const dockBoard = definePlugin(() => ({
    name: "dock-board",
    commands: {
        chooseDockTask: defineCommand(
            {
                place: integer(0, placeCount - 1),
                /** The task's draw number, so a stale sheet never chooses
                 *  the task that replaced it. */
                draw: integer(0, 1_000_000_000),
            },
            {
                refusals: Object.values(DockRefusal),
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
    },
    systems: [
        defineSystem({
            name: "picks",
            phase: Phase.Rules,
            after: [chain.systems.land],
            description:
                "Counts each pick's fruit landing in a player's basket toward the dock's chosen task.",
            run: countPicks,
        }),
        defineSystem({
            name: "refill",
            phase: Phase.Rules,
            description:
                "Opens the dock's board, fills each place that is due, and chooses a task while none is.",
            run: refillBoard,
        }),
        defineSystem({
            name: "choose",
            phase: Phase.Rules,
            answers: ["chooseDockTask"],
            description:
                "Sets the dock's chosen task on a member's or the owner's choice.",
            run: answerChoices,
        }),
    ],
}))();

/** The chosen task, or undefined while none is or before the island
 *  mounts. */
export function readChosenTask(world: World): DockTask | undefined {
    const board = readDockBoard(world);
    const place =
        board?.chosen === null ? undefined : board?.places[board.chosen];
    return isDockTask(place) ? place : undefined;
}
