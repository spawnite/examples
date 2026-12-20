import { useFrame } from "@react-three/fiber";
import { useEvent, useWorld } from "@spawnite/engine";
import { readGameSeconds, type Entity } from "@spawnite/engine/core";
import { useMemo, useRef } from "react";
import {
    readSetPressGuesses,
    SetPressedEvent,
    type SetPressGuess,
} from "../../ball/setPresses";

//  The one observation of a set press on a page, which the press's sound
//  and its look both read. The page's own press plays from its guess at
//  once, and the room's event for that command only corrects it. Every
//  other press plays from the room's event.

/** A press this page plays, or a correction of one it played. */
export type HeardPress =
    | {
          kind: "press";
          car: Entity;
          isSet: boolean;
          /** The page's own guess alone knows a refused ball stood in
           *  reach. */
          isReached?: boolean;
          /** The game seconds of the press's tick. */
          startSeconds: number;
      }
    | { kind: "correct"; car: Entity; isSet: boolean };

/** How old a press may be when this page hears it and still play: past
 *  a round trip and the page's lead, short of a hidden page's backlog. */
export const heardPressSeconds = 1;

/** The page's own presses a feed played, by request id, at most this
 *  many: more than the presses a car makes in a round trip. */
const playedLimit = 16;

/** What a feed took of the page's own presses. */
export interface SetPressFeed {
    /** Each request id the feed took, oldest first: the outcome it played,
     *  or null for a guess it dropped unplayed, which the room's event of
     *  it may still play. */
    readonly played: Map<number, boolean | null>;
}

/** A feed that plays none of `guesses`, the page's guesses before it
 *  began. */
export function createSetPressFeed(
    guesses: readonly SetPressGuess[],
): SetPressFeed {
    const feed: SetPressFeed = { played: new Map() };
    for (const guess of guesses) markPlayed(feed, guess.requestId, null);
    return feed;
}

function markPlayed(
    feed: SetPressFeed,
    requestId: number,
    isSet: boolean | null,
) {
    feed.played.delete(requestId);
    feed.played.set(requestId, isSet);
    while (feed.played.size > playedLimit) {
        const [oldest] = feed.played.keys();
        if (oldest === undefined) break;
        feed.played.delete(oldest);
    }
}

/** The page's guesses `feed` has not played, as presses, each marked
 *  played. A guess past its moment at `nowSeconds` is marked and
 *  dropped. */
export function takeGuessedPresses(
    feed: SetPressFeed,
    guesses: readonly SetPressGuess[],
    nowSeconds: number,
): HeardPress[] {
    const heard: HeardPress[] = [];
    for (const { car, isSet, isReached, requestId, atSeconds } of guesses) {
        if (feed.played.has(requestId)) continue;
        if (nowSeconds - atSeconds > heardPressSeconds) {
            markPlayed(feed, requestId, null);
            continue;
        }
        markPlayed(feed, requestId, isSet);
        heard.push({
            kind: "press",
            car,
            isSet,
            isReached,
            startSeconds: atSeconds,
        });
    }
    return heard;
}

/** The room's event of a press, as this page plays it: a correction where
 *  its cause is a press `feed` played with the other outcome, nothing
 *  where it played the same one or the press is past its moment, and a
 *  press otherwise, a guess the feed dropped unplayed included. */
export function hearRoomPress(
    feed: SetPressFeed,
    {
        car,
        isSet,
        cause,
        startSeconds,
        nowSeconds,
    }: {
        car: Entity;
        isSet: boolean;
        /** This page's request id of its own press, null for another's. */
        cause: number | null;
        startSeconds: number;
        nowSeconds: number;
    },
): HeardPress | null {
    if (cause !== null) {
        const played = feed.played.get(cause);
        if (played === isSet) return null;
        if (played !== undefined && played !== null) {
            markPlayed(feed, cause, isSet);
            return { kind: "correct", car, isSet };
        }
    }
    if (nowSeconds - startSeconds > heardPressSeconds) return null;
    if (cause !== null) markPlayed(feed, cause, isSet);
    return { kind: "press", car, isSet, startSeconds };
}

/** Calls `onPress` once for each set press this page plays, its own at
 *  once from its guess and every other car's from the room, and once for
 *  each correction of a press it played. A guess the room refuses before
 *  it counts, such as a press a teammate's set spent first, stays played:
 *  the room emits nothing to correct it. */
export function useSetPresses(onPress: (press: HeardPress) => void) {
    const world = useWorld();
    const onPressRef = useRef(onPress);
    onPressRef.current = onPress;
    const feed = useMemo(
        () => createSetPressFeed(readSetPressGuesses(world)),
        [world],
    );
    const takeGuesses = () => {
        for (const press of takeGuessedPresses(
            feed,
            readSetPressGuesses(world),
            readGameSeconds(world),
        ))
            onPressRef.current(press);
    };
    useFrame(takeGuesses);
    useEvent(SetPressedEvent, ({ record, entity, cause, tick }) => {
        if (entity === null) return;
        //  A guess from this frame's steps plays before the room's word
        //  of it, which then only corrects it.
        takeGuesses();
        const heard = hearRoomPress(feed, {
            car: entity,
            isSet: record.isSet,
            cause,
            startSeconds: readGameSeconds({ world, tick }),
            nowSeconds: readGameSeconds(world),
        });
        if (heard) onPressRef.current(heard);
    });
}
