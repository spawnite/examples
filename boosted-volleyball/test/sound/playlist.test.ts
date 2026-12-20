// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    createPlaylist,
    peekNextTrack,
    takeNextTrack,
} from "../../src/sound/playlist";

//  The session's music order: the hero first, then the other tracks in a
//  shuffled order with none twice in a row, the hero back among them once
//  every other track has played.

/** A repeatable random number source, from a seed. */
function seeded(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 2 ** 32;
    };
}

/** The first `count` tracks a playlist of `trackCount` plays. */
function draw(trackCount: number, count: number, seed = 1) {
    const playlist = createPlaylist(trackCount);
    const random = seeded(seed);
    return Array.from({ length: count }, () => takeNextTrack(playlist, random));
}

describe("takeNextTrack", () => {
    it.each([1, 2, 3, 7])("starts on the hero, seed %i", (seed) => {
        expect(draw(6, 1, seed)).toEqual([0]);
    });

    it("plays every other track once before any repeats", () => {
        for (const seed of [1, 2, 3, 4, 5]) {
            const firstPass = draw(6, 6, seed).slice(1);
            expect([...firstPass].sort((a, b) => a - b)).toEqual([
                1, 2, 3, 4, 5,
            ]);
        }
    });

    it("puts the hero back among the tracks after the first pass", () => {
        for (const seed of [1, 2, 3, 4, 5]) {
            const secondPass = draw(6, 12, seed).slice(6);
            expect([...secondPass].sort((a, b) => a - b)).toEqual([
                0, 1, 2, 3, 4, 5,
            ]);
        }
    });

    it("never plays a track twice in a row, across passes", () => {
        for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
            const order = draw(6, 200, seed);
            for (let i = 1; i < order.length; i += 1)
                expect(order[i]).not.toBe(order[i - 1]);
        }
    });

    it("shuffles: two sessions can play their tracks in other orders", () => {
        const orders = new Set(
            [1, 2, 3, 4, 5, 6].map((seed) => draw(6, 6, seed).join()),
        );
        expect(orders.size).toBeGreaterThan(1);
    });

    it("alternates two tracks and repeats one alone", () => {
        expect(draw(2, 5)).toEqual([0, 1, 0, 1, 0]);
        expect(draw(1, 3)).toEqual([0, 0, 0]);
    });
});

describe("peekNextTrack", () => {
    it("names the track the next take plays, and takes nothing", () => {
        for (const seed of [1, 2, 3]) {
            const playlist = createPlaylist(6);
            const random = seeded(seed);
            for (let i = 0; i < 20; i += 1) {
                const peeked = peekNextTrack(playlist, random);
                expect(peekNextTrack(playlist, random)).toBe(peeked);
                expect(takeNextTrack(playlist, random)).toBe(peeked);
            }
        }
    });
});
