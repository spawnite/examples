// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Material } from "../../src/gathering/resources";
import { BenchRefusal } from "../../src/lantern/bench";
import { formatWait, readCraftRefusalLine } from "../../src/lantern/lines";
import {
    cycleSeconds,
    duskSeconds,
    nightSeconds,
    readCycleClock,
    readSecondsToBell,
} from "../../src/night/clock";

//  A refused bell, craft or rise names what is missing and the next
//  action or time, before anything is spent (B-16), from one table.

const nightStart = cycleSeconds - nightSeconds;
const duskStart = nightStart - duskSeconds;

describe("the refusal lines", () => {
    it("say a wait in seconds under a minute and in whole minutes past it", () => {
        expect(formatWait(0.2)).toBe("1 s");
        expect(formatWait(42)).toBe("42 s");
        expect(formatWait(61)).toBe("2 min");
        expect(formatWait(600)).toBe("10 min");
    });

    it("count down to the bell's window at dusk", () => {
        const noon = readCycleClock(duskStart - 300);
        expect(readSecondsToBell(noon)).toBe(300);
        //  Past the night's window, the next day's.
        const late = readCycleClock(nightStart + 200);
        expect(readSecondsToBell(late)).toBe(cycleSeconds - 200 - duskSeconds);
        //  Inside the window, open from dusk through the night's first 120 s.
        const dusk = readCycleClock(duskStart + 30);
        expect(readSecondsToBell(dusk)).toBe(0);
        const nightfall = readCycleClock(nightStart + 30);
        expect(readSecondsToBell(nightfall)).toBe(0);
    });

    it("name a craft's missing materials, its level, and the next action", () => {
        const cost = {
            [Material.Ember]: 24,
            [Material.Ore]: 8,
            [Material.Sulfur]: 4,
        };
        expect(
            readCraftRefusalLine(BenchRefusal.NotEnough, {
                cost,
                held: { [Material.Ember]: 24, [Material.Sulfur]: 1 },
                level: 3,
            }),
        ).toBe("Needs 8 more ore and 3 more sulfur: gather them, then make it");
        //  The item's own name, not its id.
        expect(
            readCraftRefusalLine(BenchRefusal.NotEnough, {
                cost: { [Material.Wood]: 12 },
                held: {},
                level: 1,
            }),
        ).toBe("Needs 12 more wood: gather them, then make it");
        expect(
            readCraftRefusalLine(BenchRefusal.Locked, {
                cost,
                held: {},
                level: 3,
            }),
        ).toBe("Opens at level 3: raise your lantern, then make it");
        expect(
            readCraftRefusalLine(BenchRefusal.QueueFull, {
                cost,
                held: {},
                level: 3,
            }),
        ).toBe("Your queue holds 8 crafts: wait for one or cancel one");
    });

    it("send a craft refused away from a table to the group's own in sight, else to a table under the home's roof", () => {
        const context = { cost: {}, held: {}, level: 2 };
        expect(
            readCraftRefusalLine(BenchRefusal.NoBench, {
                ...context,
                hasTable: false,
            }),
        ).toBe("Make it at a crafting table under your home's roof");
        expect(
            readCraftRefusalLine(BenchRefusal.NoBench, {
                ...context,
                hasTable: true,
            }),
        ).toBe("Stand at your crafting table to make it");
        //  The night's line names the table, not the lantern.
        expect(
            readCraftRefusalLine(BenchRefusal.HomeGone, {
                ...context,
                hasTable: true,
            }),
        ).toBe("Your crafting table opens when your home's night ends");
    });
});
