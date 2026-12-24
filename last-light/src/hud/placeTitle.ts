import type { World } from "@spawnite/engine/core";
import type { Lesson } from "./lessons";

//  The place's title: a banner at the top centre on entering the Deep,
//  each of its depths and the PvP zone, as Elden Ring, Dark Souls and
//  Valheim write an area's name over the view on entering it (from
//  memory). One shows at a time: a second place's waits behind the first,
//  and a newer crossing of the same place replaces its own. Any title
//  waits while a fight's own prompt holds the top of the screen, and one
//  that has waited `titleWaitSeconds` is dropped as stale. This file holds
//  the rules and each world's queue; `PlaceTitleView.tsx` draws it.

/** Who posts a title: a newer post replaces only its own source's. */
export enum TitleSource {
    Deep = "deep",
    Pvp = "pvp",
}

/** The title's accent: the Deep's cold, the PvP zone's danger, or none. */
export enum TitleTone {
    Plain = "plain",
    Deep = "deep",
    Danger = "danger",
}

/** One place's title. */
export interface PlaceTitle {
    source: TitleSource;
    /** The place's name. */
    title: string;
    /** The one line under it, or none, as a depth's name stands alone. */
    line?: string;
    /** Lines a first visit adds under the line. */
    more?: readonly string[];
    tone: TitleTone;
    /** The lesson a first visit's lines teach, marked once they show. */
    lesson?: Lesson;
    /** Explicit hold duration in seconds, overriding the default rule. */
    seconds?: number;
}

/** Seconds a title stays, fades included: one with a sentence long enough
 *  to read once, a first visit's with its lines longer, and a name alone
 *  a glance. Estimates the play check tunes. */
export const titleSentenceSeconds = 6;
export const titleFirstVisitSeconds = 15;
export const titleNameSeconds = 3;

/** How long `title` stays, by its explicit hold or what it carries. */
export function readTitleSeconds(title: PlaceTitle): number {
    if (title.seconds !== undefined) return title.seconds;
    if (title.more && title.more.length > 0) return titleFirstVisitSeconds;
    return title.line ? titleSentenceSeconds : titleNameSeconds;
}

/** A title showing since `atSeconds`, game seconds, posted at
 *  `postedAtSeconds` and gone by `untilSeconds` where it has a deadline. */
export interface ShownTitle extends WaitingTitle {
    atSeconds: number;
}

/** A title waiting: the game second it was posted at, which orders it,
 *  the second its wait counts from, which a news line's hold moves on,
 *  and its deadline, if any. */
export interface WaitingTitle {
    title: PlaceTitle;
    postedAtSeconds: number;
    sinceSeconds: number;
    untilSeconds?: number;
}

/** The title showing, and those waiting in the order posted. */
export interface TitleQueue {
    shown: ShownTitle | null;
    waiting: readonly WaitingTitle[];
    /** The game second a pause began, while a higher line of the top's
     *  news holds the row or a loading screen covers the page: the queue's
     *  clock stands still until it ends. */
    pausedAtSeconds?: number;
}

/** Which of two titles posted on one step shows first: the Deep's, then
 *  the PvP zone's, as the Deep's title names the larger place. */
const titleRanks: Record<TitleSource, number> = {
    [TitleSource.Deep]: 0,
    [TitleSource.Pvp]: 1,
};

/** Seconds a title waits behind a fight's prompt or another title before
 *  it is dropped: the place it names has gone stale. */
export const titleWaitSeconds = 30;

export const emptyTitles: TitleQueue = { shown: null, waiting: [] };

/** `queue` with `title` posted at `now`, gone by `untilSeconds` where
 *  given: it replaces its own source's, shown or waiting, and waits
 *  behind another's. A title of a lower rank shown on this same step goes
 *  back to waiting, so the order never hangs on which view read first. */
export function postTitle(
    queue: TitleQueue,
    title: PlaceTitle,
    now: number,
    untilSeconds?: number,
): TitleQueue {
    let shown = queue.shown;
    const waiting = queue.waiting.filter(
        (each) => each.title.source !== title.source,
    );
    if (shown?.title.source === title.source) shown = null;
    else if (
        shown &&
        shown.atSeconds === now &&
        titleRanks[shown.title.source] > titleRanks[title.source]
    ) {
        const { atSeconds: _, ...back } = shown;
        waiting.unshift(back);
        shown = null;
    }
    const posted: WaitingTitle = {
        title,
        postedAtSeconds: now,
        sinceSeconds: now,
    };
    if (untilSeconds !== undefined) posted.untilSeconds = untilSeconds;
    return keepPause(queue, { shown, waiting: [...waiting, posted] });
}

/** Whether `title` has run out at `now`: past its deadline, or waited
 *  `titleWaitSeconds`. */
const isLapsed = (title: WaitingTitle, now: number) =>
    now - title.sinceSeconds >= titleWaitSeconds ||
    (title.untilSeconds !== undefined && now >= title.untilSeconds);

/** The first title to show of `waiting`: the earliest posted, and of
 *  those posted on one step, the lowest rank. */
function findNext(waiting: readonly WaitingTitle[]) {
    let next = 0;
    for (let index = 1; index < waiting.length; index++) {
        const each = waiting[index];
        const best = waiting[next];
        if (
            each.postedAtSeconds < best.postedAtSeconds ||
            (each.postedAtSeconds === best.postedAtSeconds &&
                titleRanks[each.title.source] < titleRanks[best.title.source])
        )
            next = index;
    }
    return next;
}

/** When `shown` ends: its seconds from when it showed, or its deadline
 *  where that comes first. */
export const readTitleEnd = (shown: ShownTitle) =>
    Math.min(
        shown.atSeconds + readTitleSeconds(shown.title),
        shown.untilSeconds ?? Number.POSITIVE_INFINITY,
    );

const noQuiet: ReadonlySet<TitleSource> = new Set();

/** `queue` at `now`: a shown title past its end goes, a stale one waiting
 *  is dropped, and the next shows unless `isHeld`. A source in `quiet`
 *  shows nothing, as the PvP zone's in a claim's light: its shown title
 *  goes back to wait with what is left of its seconds as a deadline, and
 *  another source's may show meanwhile. A title shown as a hold starts
 *  keeps its clock, and only hides. While `isPaused`, as a higher line of
 *  the top's news holds the row or a loading screen covers the page, the
 *  queue's clock stands still: a title shown or waiting goes on after it
 *  from where it stood, so none is lost unseen. A deadline still runs. */
export function advanceTitles(
    queue: TitleQueue,
    now: number,
    isHeld: boolean,
    quiet: ReadonlySet<TitleSource> = noQuiet,
    isPaused = false,
): TitleQueue {
    if (isPaused)
        return queue.pausedAtSeconds === undefined
            ? { ...queue, pausedAtSeconds: now }
            : queue;
    if (queue.pausedAtSeconds !== undefined)
        queue = resumeTitles(queue, queue.pausedAtSeconds, now);
    let shown = queue.shown;
    let waiting = queue.waiting.filter((each) => !isLapsed(each, now));
    if (shown && now >= readTitleEnd(shown)) shown = null;
    if (shown && quiet.has(shown.title.source)) {
        waiting = [
            {
                title: shown.title,
                postedAtSeconds: shown.postedAtSeconds,
                sinceSeconds: shown.sinceSeconds,
                untilSeconds: readTitleEnd(shown),
            },
            ...waiting,
        ];
        shown = null;
    }
    const ready = waiting.filter((each) => !quiet.has(each.title.source));
    if (!shown && !isHeld && ready.length > 0) {
        const next = ready[findNext(ready)];
        shown = { ...next, atSeconds: now };
        waiting = waiting.filter((each) => each !== next);
    }
    if (shown === queue.shown && waiting.length === queue.waiting.length)
        return queue;
    return { shown, waiting };
}

/** `queue` after a pause from `fromSeconds` to `now`: the shown title's
 *  start and each waiting one's wait clock moved on by the part of the
 *  pause it stood through, so one posted during it gains only the seconds
 *  since. Each post time, which orders them, and each deadline stay where
 *  they stood. */
function resumeTitles(
    { shown, waiting }: TitleQueue,
    fromSeconds: number,
    now: number,
) {
    const since = (seconds: number) =>
        seconds + now - Math.max(fromSeconds, seconds);
    return {
        shown: shown && { ...shown, atSeconds: since(shown.atSeconds) },
        waiting: waiting.map((each) => ({
            ...each,
            sinceSeconds: since(each.sinceSeconds),
        })),
    };
}

/** `next`, a change of `queue`, still paused where `queue` was. */
const keepPause = (queue: TitleQueue, next: TitleQueue): TitleQueue =>
    queue.pausedAtSeconds === undefined
        ? next
        : { ...next, pausedAtSeconds: queue.pausedAtSeconds };

/** `queue` with every title of `source` gone, shown or waiting, as a
 *  place the player stepped back out of. */
export function dropTitles(queue: TitleQueue, source: TitleSource): TitleQueue {
    const isShownOf = queue.shown?.title.source === source;
    const waiting = queue.waiting.filter(
        (each) => each.title.source !== source,
    );
    if (!isShownOf && waiting.length === queue.waiting.length) return queue;
    return keepPause(queue, {
        shown: isShownOf ? null : queue.shown,
        waiting,
    });
}

/** Each world's queue, on the page alone, and the sources quiet on it. */
const queues = new WeakMap<World, TitleQueue>();
const quiets = new WeakMap<World, ReadonlySet<TitleSource>>();

/** Notes whether `source` is quiet on `world`'s page now. */
export function notePlaceQuiet(
    world: World,
    source: TitleSource,
    isQuiet: boolean,
) {
    const from = quiets.get(world) ?? noQuiet;
    if (from.has(source) === isQuiet) return;
    const next = new Set(from);
    if (isQuiet) next.add(source);
    else next.delete(source);
    // eslint-disable-next-line replay/module-state -- the page's HUD queue, which no room or replay reads
    quiets.set(world, next);
}

/** `world`'s queue. */
export const readTitles = (world: World) => queues.get(world) ?? emptyTitles;

/** Posts `title` on `world`'s queue at `now`, gone by `untilSeconds`
 *  where given. */
export function postPlaceTitle(
    world: World,
    title: PlaceTitle,
    now: number,
    untilSeconds?: number,
) {
    // eslint-disable-next-line replay/module-state -- the page's HUD queue, which no room or replay reads
    queues.set(world, postTitle(readTitles(world), title, now, untilSeconds));
}

/** Drops every title of `source` from `world`'s queue. */
export function dropPlaceTitles(world: World, source: TitleSource) {
    const queue = readTitles(world);
    const dropped = dropTitles(queue, source);
    // eslint-disable-next-line replay/module-state -- the page's HUD queue, which no room or replay reads
    if (dropped !== queue) queues.set(world, dropped);
}

/** The lessons a title has shown on each world's page, which the room's
 *  mark may trail, and the player's record of lessons as last read. */
interface TaughtLessons {
    told: ReadonlySet<Lesson>;
    seen: readonly string[];
}

const taught = new WeakMap<World, TaughtLessons>();

const noLessons: TaughtLessons = { told: new Set(), seen: [] };

/** Notes that a title showed `lesson` on `world`'s page. */
export function noteTaughtLesson(world: World, lesson: Lesson) {
    const from = taught.get(world) ?? noLessons;
    // eslint-disable-next-line replay/module-state -- the page's HUD queue, which no room or replay reads
    taught.set(world, { ...from, told: new Set(from.told).add(lesson) });
}

/** Whether a title showed `lesson` on `world`'s page. */
export const isLessonTaught = (world: World, lesson: Lesson) =>
    taught.get(world)?.told.has(lesson) ?? false;

/** Settles `world`'s taught lessons against the player's record `seen`,
 *  and says which the record still lacks, for the page to mark again. A
 *  mark the room took off, as a play check's start over does, is no
 *  longer taught, as the lesson line treats it. */
export function settleTaughtLessons(
    world: World,
    seen: readonly string[],
): Lesson[] {
    const from = taught.get(world) ?? noLessons;
    const told = [...from.told].filter(
        (lesson) => !(from.seen.includes(lesson) && !seen.includes(lesson)),
    );
    // eslint-disable-next-line replay/module-state -- the page's HUD queue, which no room or replay reads
    taught.set(world, { told: new Set(told), seen });
    return told.filter((lesson) => !seen.includes(lesson));
}

/** Advances `world`'s queue to `now`, and says what shows: null while
 *  `isHeld`, as a fight's prompt holds the top of the screen, or while
 *  `isPaused`, as a higher line of the top's news holds its row. */
export function stepPlaceTitles(
    world: World,
    now: number,
    isHeld: boolean,
    isPaused = false,
): ShownTitle | null {
    const queue = advanceTitles(
        readTitles(world),
        now,
        isHeld,
        quiets.get(world),
        isPaused,
    );
    // eslint-disable-next-line replay/module-state -- the page's HUD queue, which no room or replay reads
    queues.set(world, queue);
    return isHeld || isPaused ? null : queue.shown;
}
