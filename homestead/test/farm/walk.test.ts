// @vitest-environment node
import { expect } from "vitest";
import { readMoveSpeed, stepSeconds } from "@spawnite/engine/core";
import { holdKey, releaseKey } from "@spawnite/engine/testing/page";
import { farmerSpeeds, walkKey } from "../../src/farm/farmer";
import { it, openFarm } from "./farmyard";

//  The farmer runs with no key held, and one press of the walk's key
//  walks him until the next.

//  The farm mounted takes up to ten seconds on a cold worker.
const timeout = 30_000;

/** One tap of `code` on the page, then a second's steps. */
function tap(farm: Parameters<typeof holdKey>[0], code: typeof walkKey) {
    holdKey(farm, code);
    releaseKey(farm, code);
    stepSeconds(farm, 1);
}

it(
    "runs the farmer with no key held, and walks him from one press of the walk's key to the next",
    { timeout },
    async ({ scene }) => {
        const { farm, character } = await openFarm(scene);
        stepSeconds(farm, 0.2);
        const running = readMoveSpeed(character);
        tap(farm, walkKey);
        const walking = readMoveSpeed(character);
        tap(farm, walkKey);

        expect(running).toBeCloseTo(farmerSpeeds.run);
        expect(walking).toBeCloseTo(farmerSpeeds.walk);
        expect(readMoveSpeed(character)).toBeCloseTo(farmerSpeeds.run);
    },
);
