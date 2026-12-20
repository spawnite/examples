// @vitest-environment node
import type { Entity } from "@spawnite/engine/core";
import { describe, expect, it } from "vitest";
import type { SetPressGuess } from "../../../src/ball/setPresses";
import {
    createSetPressFeed,
    hearRoomPress,
    heardPressSeconds,
    takeGuessedPresses,
} from "../../../src/views/set/setPresses";

//  The one observation of a set press on a page: the page's own guess
//  plays at once, the room's event for that same command only corrects
//  it, and every other car's press plays from the room's event.

const own = 3 as Entity;
/** The page's game seconds as it hears each press. */
const now = 10.2;
const other = 7 as Entity;

const guess = (
    requestId: number,
    isSet: boolean,
    atSeconds = 10,
): SetPressGuess => ({ car: own, isSet, requestId, atSeconds });

const room = (
    car: Entity,
    isSet: boolean,
    cause: number | null,
    startSeconds = 10,
) => ({ car, isSet, cause, startSeconds, nowSeconds: now });

describe("the set press feed", () => {
    it("plays the page's guess once, however many frames read it", () => {
        const feed = createSetPressFeed([]);
        const guesses = [guess(1, true)];
        expect(takeGuessedPresses(feed, guesses, now)).toEqual([
            { kind: "press", car: own, isSet: true, startSeconds: 10 },
        ]);
        expect(takeGuessedPresses(feed, guesses, now)).toEqual([]);
    });

    it("plays no guess the page made before the feed began", () => {
        const guesses = [guess(1, true)];
        const feed = createSetPressFeed(guesses);
        expect(takeGuessedPresses(feed, guesses, now)).toEqual([]);
        expect(
            takeGuessedPresses(feed, [...guesses, guess(2, false)], now),
        ).toEqual([
            { kind: "press", car: own, isSet: false, startSeconds: 10 },
        ]);
    });

    it.each([
        ["the same outcome", true, null],
        [
            "the other outcome",
            false,
            { kind: "correct", car: own, isSet: false },
        ],
    ])(
        "answers the room's event for a guessed press with %s with no second press",
        (_name, isSet, expected) => {
            const feed = createSetPressFeed([]);
            takeGuessedPresses(feed, [guess(1, true)], now);
            expect(hearRoomPress(feed, room(own, isSet, 1))).toEqual(expected);
            //  The correction once: the same word again changes nothing.
            expect(hearRoomPress(feed, room(own, isSet, 1))).toBeNull();
        },
    );

    it("plays the room's event for the page's own press it never guessed, once", () => {
        const feed = createSetPressFeed([]);
        expect(hearRoomPress(feed, room(own, false, 4))).toEqual({
            kind: "press",
            car: own,
            isSet: false,
            startSeconds: 10,
        });
        expect(hearRoomPress(feed, room(own, false, 4))).toBeNull();
    });

    it("plays every other car's press, each event once", () => {
        const feed = createSetPressFeed([]);
        expect(hearRoomPress(feed, room(other, true, null))).toEqual({
            kind: "press",
            car: other,
            isSet: true,
            startSeconds: 10,
        });
        expect(hearRoomPress(feed, room(other, false, null))).toEqual({
            kind: "press",
            car: other,
            isSet: false,
            startSeconds: 10,
        });
    });

    it("plays no press heard past its moment, and no guess either", () => {
        const feed = createSetPressFeed([]);
        const late = now - heardPressSeconds - 0.01;
        expect(hearRoomPress(feed, room(other, true, null, late))).toBeNull();
        expect(takeGuessedPresses(feed, [guess(1, true, late)], now)).toEqual(
            [],
        );
        //  A guess at its moment still plays.
        expect(
            takeGuessedPresses(feed, [guess(2, true, now - 0.1)], now),
        ).toHaveLength(1);
    });

    it("answers the room's event for a guess it dropped as a press of its own, played only at its moment", () => {
        const late = now - heardPressSeconds - 0.1;
        const feed = createSetPressFeed([]);
        takeGuessedPresses(feed, [guess(1, true, late)], now);
        //  No correction of a cue never played, and no cue past its moment.
        expect(hearRoomPress(feed, room(own, false, 1, late))).toBeNull();
        takeGuessedPresses(feed, [guess(2, true, late)], now);
        expect(hearRoomPress(feed, room(own, true, 2))).toEqual({
            kind: "press",
            car: own,
            isSet: true,
            startSeconds: 10,
        });
    });

    it("plays the room's event for a guess made before the feed began", () => {
        const feed = createSetPressFeed([guess(1, true)]);
        expect(hearRoomPress(feed, room(own, true, 1))).toEqual({
            kind: "press",
            car: own,
            isSet: true,
            startSeconds: 10,
        });
    });

    it("keeps the presses it played to a bound, so a long match holds no list", () => {
        const feed = createSetPressFeed([]);
        for (let requestId = 1; requestId <= 100; requestId += 1)
            takeGuessedPresses(feed, [guess(requestId, true)], now);
        expect(feed.played.size).toBeLessThanOrEqual(16);
        //  The newest stay played.
        expect(hearRoomPress(feed, room(own, true, 100))).toBeNull();
    });
});
