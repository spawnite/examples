// @vitest-environment node
import { expect } from "vitest";
import {
    dropPlayer,
    it,
    readHeldEvents,
    runAuthoritativeSystemForTest,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import { homeFadeAfterSeconds, homeFadeSeconds } from "../../src/home/fade";
import { HomeStandsEvent } from "../../src/home/dawn";
import { HomePiece } from "../../src/home/pieces";
import { HomeGoneTrait } from "../../src/home/traits";
import { readLanternLights } from "../../src/night/lanterns";
import { readStartList } from "../../src/night/list";
import { callSiege, endSiege, SiegeStage } from "../../src/night/siege";
import { columnLeaveSeconds } from "../../src/night/firstDusk";
import { at, makeSite, mustPlace, start, type Site } from "./site";

//  The dawn line: when a home's own night ends and its last piece has
//  returned, each member in the room is told once that the home stands
//  again. An event, so a page that joins later hears nothing of it.

/** A night rung at the site's lantern, under way. */
function ring(made: Site) {
    const siege = runAuthoritativeSystemForTest(made, (step) => {
        const [lantern] = readLanternLights(step.world);
        return callSiege(step, lantern, {
            night: 1,
            level: lantern.level + 1,
            stake: {},
            staker: "fixture",
            list: readStartList(step.world, lantern, ""),
            isOpen: true,
            firstDusk: false,
        });
    });
    if (!siege) throw new Error("No siege.");
    return siege;
}

/** A count of the dawn lines the room tells in `made`: each call answers
 *  those held now that were not before, since a test world holds an event
 *  past its step. */
function countTold(made: Site) {
    let last = 0;
    return () => {
        const held = readHeldEvents(made.world, HomeStandsEvent).length;
        const fresh = Math.max(held - last, 0);
        last = held;
        return fresh;
    };
}

/** Steps the site `seconds` on, a tenth at a time, and counts the dawn
 *  lines the room told in those steps with `count`. */
function pass(made: Site, count: () => number, from: number, seconds: number) {
    let told = 0;
    for (let step = 0.1; step <= seconds + 1e-6; step += 0.1) {
        setUnixSeconds(made.world, from + step);
        made.step();
        told += count();
    }
    return { now: from + seconds, told };
}

/** A floor and a chest built, the night rung until the sweep takes both,
 *  `beforeReturn`, where given, run as the night ends, then steps until both return:
 *  the dawn lines told while gone, before the return, at it, and in the
 *  5 s after. */
async function runNight(made: Site, beforeReturn?: () => void) {
    const floor = await mustPlace(made, HomePiece.Floor, at(76, 0, 72));
    const chest = await mustPlace(made, HomePiece.Chest, at(73, 0, 71));
    const count = countTold(made);
    const siege = ring(made);
    let gone = { now: start, told: 0 };
    while (!floor.has(HomeGoneTrait) || !chest.has(HomeGoneTrait)) {
        const passed = pass(made, count, gone.now, 0.1);
        gone = { now: passed.now, told: gone.told + passed.told };
        if (gone.now > start + homeFadeAfterSeconds + homeFadeSeconds + 1)
            throw new Error("The sweep never took the home.");
    }
    beforeReturn?.();
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Held),
    );
    let now = gone.now;
    let early = 0;
    let told = 0;
    while (floor.has(HomeGoneTrait) || chest.has(HomeGoneTrait)) {
        const passed = pass(made, count, now, 0.1);
        now = passed.now;
        told += passed.told;
        if (floor.has(HomeGoneTrait) || chest.has(HomeGoneTrait))
            early += passed.told;
        if (now > gone.now + columnLeaveSeconds + 5)
            throw new Error("The home never returned.");
    }
    return {
        whileGone: gone.told,
        early,
        told,
        after: pass(made, count, now, 5).told,
    };
}

it("tells the home's members once, in the step its last piece returns after its night", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    expect(await runNight(made)).toEqual({
        whileGone: 0,
        early: 0,
        told: 1,
        after: 0,
    });
});

it("tells no member whose seat is held for a rejoin when the home returns", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    //  Its page drops with the night ending, and the hold keeps its seat.
    const told = await runNight(made, () =>
        dropPlayer(made.world, made.player, { holdSeconds: 600 }),
    );
    expect(told.told).toBe(0);
});

it("tells nothing for a night that took no piece", async ({
    createTestWorld,
}) => {
    const made = makeSite(createTestWorld, { level: 2 });
    const count = countTold(made);
    const siege = ring(made);
    const gone = pass(
        made,
        count,
        start,
        homeFadeAfterSeconds + homeFadeSeconds + 0.2,
    );
    runAuthoritativeSystemForTest(made, (step) =>
        endSiege(step, siege, SiegeStage.Held),
    );
    expect(pass(made, count, gone.now, columnLeaveSeconds + 1).told).toBe(0);
});
