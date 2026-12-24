import { Gap, Stack, useLoading } from "@spawnite/engine";
import {
    useCallback,
    useEffect,
    useId,
    useLayoutEffect,
    useRef,
    type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";

//  The top of the screen's fixed places. The day's track draws them in
//  one Panel, each row at a height that never changes, so nothing in the
//  top bar moves when a line comes or goes. A part drawn from elsewhere,
//  such as a boss's bar or a notice, goes into its row through a portal
//  rather than as a Panel of its own, which the engine's top slot would
//  stack under the bar and move with every line above it. The news row
//  shows one line at a time, the highest rank, as Rust keeps its HUD
//  small and still in fixed places.

/** A row of the top of the screen that a part elsewhere draws into. */
export enum TopPlace {
    /** A small tag in the bar's right column, beside the Deep's depth:
     *  a state that lasts, with its clock, such as the combat mark. */
    Side = "side",
    /** A boss's name and bar: the Pine's boss or a fort's guardian. */
    Boss = "boss",
    /** One line that matters for seconds, the highest rank of those
     *  posted. */
    News = "news",
}

/** A news line's rank: the highest posted shows, the rest wait. */
export enum NewsRank {
    /** World news, such as the PvP zone's cache or a packed home. */
    Notice = 10,
    /** A place's title on entering the Deep or the PvP zone. */
    Place = 20,
    /** A lesson's line, the first time its moment comes. */
    Lesson = 30,
    /** A fort's guardian or guards stirring. */
    Guardian = 40,
    /** The night's start: what the player is there to do. */
    Lead = 50,
    /** A wave cleared, with the seconds to the next. */
    Cleared = 60,
    /** A lesson that also drives a cue outside the news row, such as the
     *  heal's prompt on the quick item or the flame-biter's warning: no
     *  other line holds it. */
    UrgentLesson = 70,
}

/** A news line posted: its part's id and its rank. A line stands only
 *  while its part draws it, so the row never holds words a part has
 *  left. */
export interface PostedNews {
    id: string;
    rank: NewsRank;
}

interface TopSlotsState {
    /** Each row's element, once the day's track has drawn it. */
    nodes: Partial<Record<TopPlace, HTMLElement>>;
    /** The news lines posted now, in the order posted. */
    news: readonly PostedNews[];
}

/** The rows' elements and the news posted, for every part of the page. */
export const useTopSlots = create<TopSlotsState>(() => ({
    nodes: {},
    news: [],
}));

/** The news line that shows of `news`: the highest rank, and of equal
 *  ranks the first posted, so a later line never pushes a shown one off. */
export function findShownNews(
    news: readonly Pick<PostedNews, "id" | "rank">[],
): string | null {
    let shown: Pick<PostedNews, "id" | "rank"> | null = null;
    for (const each of news) if (!shown || each.rank > shown.rank) shown = each;
    return shown?.id ?? null;
}

/** A line's time on screen: the milliseconds shown before the stint
 *  under way, and when that stint began, while the line shows. */
export interface ShownTime {
    shownMs: number;
    fromMs: number | null;
}

export const notShown: ShownTime = { shownMs: 0, fromMs: null };

/** `time` at `nowMs`, as the line starts or stops showing, so its time
 *  counts only while it is the line that shows, across every turn. */
export function spendShown(
    time: ShownTime,
    isShown: boolean,
    nowMs: number,
): ShownTime {
    if (isShown)
        return time.fromMs === null ? { ...time, fromMs: nowMs } : time;
    return time.fromMs === null
        ? time
        : { shownMs: time.shownMs + nowMs - time.fromMs, fromMs: null };
}

/** The milliseconds `time` has shown at `nowMs`, the stint under way
 *  included. */
export const readShownMs = (time: ShownTime, nowMs: number) =>
    time.shownMs + (time.fromMs === null ? 0 : nowMs - time.fromMs);

/** Posts the line `id` of `rank`, or moves its rank, keeping its place. */
function postNews(id: string, rank: NewsRank) {
    useTopSlots.setState(({ news }) => ({
        news: news.some((each) => each.id === id)
            ? news.map((each) =>
                  each.id === id && each.rank !== rank ? { id, rank } : each,
              )
            : [...news, { id, rank }],
    }));
}

/** Takes down the line `id`. */
function leaveNews(id: string) {
    useTopSlots.setState(({ news }) => ({
        news: news.filter((each) => each.id !== id),
    }));
}

/** Whether a line ranked above `rank` is posted now, so a part that waits
 *  its turn, such as a lesson, holds its clock. */
export function isNewsAbove(rank: NewsRank) {
    return useTopSlots.getState().news.some((each) => each.rank > rank);
}

/** The same as a hook, which renders again as lines come and go. */
export function useNewsAbove(rank: NewsRank) {
    return useTopSlots((state) => state.news.some((each) => each.rank > rank));
}

/** The element a row draws, registered by its place. */
export function TopRow({
    place,
    className,
    label,
}: {
    place: TopPlace;
    className: string;
    label: string;
}) {
    //  One callback for the row's life, so React hands it the element once
    //  and null once, at its mount and its unmount.
    const register = useCallback(
        (element: HTMLDivElement | null) =>
            useTopSlots.setState(({ nodes }) =>
                nodes[place] === (element ?? undefined)
                    ? {}
                    : { nodes: { ...nodes, [place]: element ?? undefined } },
            ),
        [place],
    );
    return (
        <Stack
            ref={register}
            gap={Gap.None}
            aria-label={label}
            className={className}
        >
            {null}
        </Stack>
    );
}

/** `children` in the row `place`. Where no day's track draws the row,
 *  as in a test that mounts one part alone, `children` stand where they
 *  are, since the page mounts the track with its HUD before any line. */
export function TopSlot({
    place,
    children,
}: {
    place: TopPlace;
    children: ReactNode;
}) {
    const node = useTopSlots((state) => state.nodes[place]);
    return node ? createPortal(children, node) : children;
}

/** `children` as a news line of `rank`: posted while mounted, and drawn
 *  in the news row while it is the line that shows. A live line, such as
 *  an offer with its countdown, stands while its part draws it. A line of
 *  one-time news passes `showMs`: once it has shown that long, its time
 *  counted only while it is the line that shows and no loading screen
 *  covers the page, `onShown` tells its part to take it down. So a line a higher one holds back waits in its part
 *  for its turn, and nothing outlives the part that drew it. */
export function TopNews({
    rank,
    showMs,
    onShown,
    children,
}: {
    rank: NewsRank;
    showMs?: number;
    onShown?: () => void;
    children: ReactNode;
}) {
    const id = useId();
    const isShown = useTopSlots((state) => findShownNews(state.news) === id);
    const isCovered = useLoading((state) => state.covered);
    const isSeen = isShown && !isCovered;
    const time = useRef(notShown);
    const done = useRef(onShown);
    done.current = onShown;
    useLayoutEffect(() => {
        postNews(id, rank);
    }, [id, rank]);
    useLayoutEffect(() => () => leaveNews(id), [id]);
    useEffect(() => {
        if (!isSeen) return;
        time.current = spendShown(time.current, true, performance.now());
        const timer =
            showMs === undefined
                ? undefined
                : setTimeout(
                      () => done.current?.(),
                      showMs - readShownMs(time.current, performance.now()),
                  );
        return () => {
            clearTimeout(timer);
            time.current = spendShown(time.current, false, performance.now());
        };
    }, [isSeen, showMs]);
    return isShown ? <TopSlot place={TopPlace.News}>{children}</TopSlot> : null;
}
