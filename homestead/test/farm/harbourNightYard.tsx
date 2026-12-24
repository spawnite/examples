import { expect } from "vitest";
import type { Scene } from "@spawnite/engine/testing";
import { farmDaySeconds } from "../../src/farm/closedTime";
import { quayJobRules } from "../../src/farm/harbourJobs";
import type { HillHouse } from "../../src/farm/hill";
import { stallGoods } from "../../src/farm/plot";
import { readDayOrder } from "../../src/farm/quay";
import {
    holdHarbourToWait,
    openHillJob,
    readQuayShip,
    setClock,
    type HarbourPaceOptions,
} from "./harbourYard";

//  The harbour's nights, from one ship to the next, as its extended files
//  hold a time away over one to a wait.

/** The most one load of the quay hand's pays: the day's ship asks at most
 *  six of a good. The time away may pay up to one load fewer at each ship a
 *  span meets: each ship's change wakes the hand's round again after his
 *  walk back, never sooner than waiting. */
export const load = Math.max(
    ...stallGoods.map(({ price }) => price * quayJobRules.load),
);

/** The game seconds `hours` of the farm's day take. */
export const readSeconds = (hours: number) => (hours * farmDaySeconds) / 24;

/** What `openDayThree` takes: the job's house, the hour, and whether the
 *  foundry stands open, so day 4's ship is the foundry's. */
export interface DayThreeOptions {
    house: HillHouse;
    hour: number;
    isFoundryOpen: boolean;
}

/** `house`'s villager at their job on day 3 at `hour`, past the opening
 *  ship's longer stay, with day 3's ship docked. */
export async function openDayThree(
    scene: Scene,
    { house, hour, isFoundryOpen }: DayThreeOptions,
) {
    const yard = await openHillJob(scene, house, {
        day: 2,
        hour: 8,
        isFoundryOpen,
    });
    setClock(yard, 3, hour);
    expect(readQuayShip(yard)?.order).toBe(readDayOrder(3, isFoundryOpen).name);
    return yard;
}

/** A night away from the harbour, and the most coins it may pay under
 *  waiting. */
export interface HarbourNight extends HarbourPaceOptions {
    within: number;
}

/** Holds the time away over a night to a wait of it that jumps the night's
 *  still hours: some pay, never more, and near it. */
export async function expectNightHeld(
    scene: Scene,
    { open, seconds, within }: HarbourNight,
) {
    const { aways } = await holdHarbourToWait(scene, {
        open,
        rows: [{ seconds, within }],
        isNightJumped: true,
    });
    expect(aways[0]).toBeGreaterThan(0);
}
