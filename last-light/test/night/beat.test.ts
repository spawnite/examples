// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    isReadyToFeint,
    pickNearestSlot,
    readMoveInSlot,
    readSlotPlace,
    readWaitSpeed,
} from "../../src/night/beat";
import { commonPlaces, startingKnobs } from "../../src/night/table";

//  Where the commons waiting on one player stand: each takes the free
//  place nearest its own side, and no two of any crowd share a place.

describe("the waiting commons' places", () => {
    it("takes the vacancy on its own side of the hold ring, past one taken at the back", () => {
        const taken = new Set([0]);
        for (const slot of [1, 2]) {
            const { radians } = readSlotPlace(slot);
            expect(pickNearestSlot(taken, radians)).toBe(slot);
        }
    });

    it("fills the hold ring's last place before a ring farther out", () => {
        const taken = new Set(Array.from({ length: 17 }, (_, slot) => slot));
        expect(pickNearestSlot(taken, 0)).toBe(17);
    });

    it("moves a common waiting farther out in once a nearer place frees", () => {
        const taken = new Set(Array.from({ length: 19 }, (_, slot) => slot));
        taken.delete(5);
        //  The one on the ring past, behind the player, takes the hole.
        expect(readMoveInSlot(18, taken)).toBe(5);
        //  One on the hold ring itself stays.
        expect(readMoveInSlot(3, taken)).toBe(-1);
    });

    it("stands forty commons a body's width or more apart, the overflow on rings farther out", () => {
        const points = Array.from({ length: 40 }, (_, slot) => {
            const { radius, radians } = readSlotPlace(slot);
            return {
                x: Math.cos(radians) * radius,
                z: Math.sin(radians) * radius,
            };
        });
        let nearest = Infinity;
        for (let a = 0; a < points.length; a++)
            for (let b = a + 1; b < points.length; b++)
                nearest = Math.min(
                    nearest,
                    Math.hypot(
                        points[a].x - points[b].x,
                        points[a].z - points[b].z,
                    ),
                );
        expect(nearest).toBeGreaterThan(0.7);
        expect(readSlotPlace(0).radius).toBe(commonPlaces.holdRadius);
    });
    it("spreads its first places round the player: the back, the front, then the sides", () => {
        const degrees = [0, 1, 2, 3].map((slot) =>
            Math.round((readSlotPlace(slot).radians * 180) / Math.PI),
        );
        expect(degrees).toEqual([0, 180, 80, -100]);
    });

    it("leaves a third place on an open side of any two held turns on the hold ring, each swayed toward the other", () => {
        //  A place sways 0.35 m either way along the ring.
        const sway = 0.35 / commonPlaces.holdRadius;
        const side = startingKnobs.beat.sideRadians + 2 * sway;
        const apart = (a: number, b: number) => {
            const turn = Math.abs(a - b) % (2 * Math.PI);
            return Math.min(turn, 2 * Math.PI - turn);
        };
        const round = Array.from(
            { length: 18 },
            (_, slot) => readSlotPlace(slot).radians,
        );
        expect(readSlotPlace(18).radius).toBeGreaterThan(
            commonPlaces.holdRadius,
        );
        for (const a of round)
            for (const b of round) {
                if (apart(a, b) < side) continue;
                expect(
                    round.some(
                        (c) => apart(a, c) >= side && apart(b, c) >= side,
                    ),
                ).toBe(true);
            }
    });
});

describe("a waiting common's pace", () => {
    const run = 4.5;
    //  The sway's pace, 4 x 0.35 m over 2.4 s.
    const sway = (4 * 0.35) / 2.4;

    it("sways at the sway's pace on a place of a ring past a turn's reach", () => {
        //  Ring 2, 6 m out, on its place: 6.2 m from its player.
        expect(readWaitSpeed(6.2, 6, 0.4, run)).toBeCloseTo(sway, 6);
    });

    it("closes on a player who jogs off without a jump at a turn's reach", () => {
        const at = (away: number) => readWaitSpeed(away, 4.5, 0.9, run);
        expect(at(5.6) - at(5.4)).toBeLessThan(1.5);
        expect(at(5.4)).toBeGreaterThan(3.75);
    });
});

describe("a waiting common's feint", () => {
    it("feints only once it has stood on its place half a second", () => {
        const now = 10;
        //  Walking round to its place, its point 0.6 m ahead.
        expect(
            isReadyToFeint({ isThere: false, thereAtSeconds: -1 }, 2, 0.6, now),
        ).toBe(false);
        expect(
            isReadyToFeint({ isThere: true, thereAtSeconds: 9.8 }, 2, 0.6, now),
        ).toBe(false);
        expect(
            isReadyToFeint({ isThere: true, thereAtSeconds: 9.4 }, 2, 0.6, now),
        ).toBe(true);
    });
});
