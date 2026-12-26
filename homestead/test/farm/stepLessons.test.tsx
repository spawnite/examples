// @vitest-environment node
import { expect } from "vitest";
import { requireAuthority } from "@spawnite/engine/core";
import {
    findPlayersCharacter,
    GuideStep,
    guideSteps,
    isStepGoalMet,
    stepLessons,
} from "../../src/farm/guide";
import {
    GuideMoment,
    guideMoments,
    MomentsTrait,
} from "../../src/farm/moments";
import { it, openSavedFarm } from "./farmyard";
import { setTrait } from "../writes";

//  The lessons' rule holds every lesson back from a goal the player can
//  act on, but for the one a step ends on. A step whose goal read any
//  other lesson's end could wait on a lesson that never shows.
it("ends no chain step on a lesson but the one its step names", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    const { world } = yard.farm;
    const character = findPlayersCharacter(world);
    if (!character) throw new Error("The farm opened with no character.");
    const read = { world, character, coins: 0 };
    const isMetWith = (step: GuideStep, done: GuideMoment[]) => {
        setTrait(requireAuthority(world), world, MomentsTrait, { done });
        return isStepGoalMet(step, read);
    };
    for (const step of guideSteps) {
        const own = stepLessons[step];
        const others = guideMoments.filter((moment) => moment !== own);
        expect(isMetWith(step, others), step).toBe(isMetWith(step, []));
        if (own)
            expect(isMetWith(step, [own]), step).not.toBe(isMetWith(step, []));
    }
}, 60_000);
