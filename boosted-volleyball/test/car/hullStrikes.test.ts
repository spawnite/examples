// @vitest-environment node
import type { Entity, World } from "@spawnite/engine/core";
import { describe, expect, it } from "vitest";
import { createCarState } from "../../src/car/car";
import {
    createHullStrike,
    noteHullStrike,
    notePageHullStrike,
    readPageHullStrike,
} from "../../src/car/hullStrikes";
import { tuningDefaults } from "../../src/tuning/defaults";

//  The page's own record of its car's hard hull strikes, for the pad's
//  rumble: kept off the car's record, so a strike judged either side of the
//  line never rewinds the car.

describe("a hull strike's record", () => {
    it.each([
        [6.99, 9, 1],
        [7, 7, 2],
        [7.01, 7.01, 2],
        [12, 12, 2],
    ])(
        "over an unread 9 m/s strike at 1 s, a %d m/s strike at 2 s leaves %d m/s at %d s",
        (speed, kept, at) => {
            const strike = { speed: 9, atSeconds: 1 };
            noteHullStrike(strike, speed, 2);
            expect(strike).toEqual({ speed: kept, atSeconds: at });
        },
    );

    it("starts with no strike", () => {
        expect(createHullStrike()).toEqual({ speed: 0, atSeconds: -1 });
    });

    it("keeps each page's strikes by its world and its car", () => {
        const page = {} as World;
        const other = {} as World;
        const car = 3 as Entity;
        expect(readPageHullStrike(page, car)).toBeNull();
        notePageHullStrike(page, car, 4, 1);
        expect(readPageHullStrike(page, car)).toBeNull();
        notePageHullStrike(page, car, 8, 2);
        expect(readPageHullStrike(page, car)).toEqual({
            speed: 8,
            atSeconds: 2,
        });
        expect(readPageHullStrike(other, car)).toBeNull();
        expect(readPageHullStrike(page, 4 as Entity)).toBeNull();
    });

    it("leaves the car's record, which the room checks the page against, with no strike", () => {
        const keys = Object.keys(createCarState(0, { bars: tuningDefaults }));
        expect(keys.filter((key) => /strike/i.test(key))).toEqual([]);
    });
});
