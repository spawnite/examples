// @vitest-environment node
//  The HUD's plate after a write between steps, read from the page,
//  is in routeTrackPlate.test.tsx, which renders the plate.
import { act } from "react";
import { expect, vi } from "vitest";
import {
    readTickIndex,
    readWorldTick,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import {
    findPricedWaypoint,
    GuideStep,
    GuideTrait,
} from "../../src/farm/guide";
import { findMarkingMoment, guideMoments } from "../../src/farm/moments";
import { GuideMoment, MomentsTrait } from "../../src/farm/momentState";
import { Village } from "../../src/scenes/Village";
import { it, openSavedFarm, type Farmyard } from "./farmyard";

//  The inn's lesson leads to its priced door, so each search that reaches
//  it asks for the door's waypoint once, which counts the searches.
vi.mock("../../src/farm/guide", async (importOriginal) => {
    const guide = await importOriginal<typeof import("../../src/farm/guide")>();
    return { ...guide, findPricedWaypoint: vi.fn(guide.findPricedWaypoint) };
});

type Scene = Parameters<typeof openSavedFarm>[0];

/** The village at bedtime, a player saving for its first house, with
 *  the inn's lesson alone left to show and a wallet short of its night,
 *  so its marker leads to the coins. */
async function openInnLesson(scene: Scene) {
    const yard = await openSavedFarm(scene, null, Village);
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, MomentsTrait, {
        due: [],
        done: guideMoments.filter((moment) => moment !== GuideMoment.Inn),
        crop: null,
    });
    setTrait(authority, world, GuideTrait, { step: GuideStep.RepairFarmhand });
    setTimeOfDay(authority, 21);
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);
    return yard;
}

/** The steps of one frame at 60 frames a second that runs two. */
const frameSeconds = 2 / 60;

/** Steps `frames` frames, each a batch of steps, the page's tasks let
 *  run between them. */
async function stepFrames({ farm }: Pick<Farmyard, "farm">, frames: number) {
    for (let frame = 0; frame < frames; frame++) {
        stepSeconds(farm, frameSeconds);
        await act(async () => undefined);
    }
}

const readTicks = ({ farm }: Pick<Farmyard, "farm">) =>
    readTickIndex(readWorldTick(farm.world));

it("searches for the guide's marker once a step for the whole HUD, over frames that yield between them", async ({
    scene,
}) => {
    const yard = await openInnLesson(scene);
    expect(findMarkingMoment(yard.farm.world)).toMatchObject({
        moment: GuideMoment.Inn,
        need: "coins",
    });
    const searches = vi.mocked(findPricedWaypoint);
    searches.mockClear();
    const before = readTicks(yard);
    await stepFrames(yard, 30);
    const steps = readTicks(yard) - before;

    expect(steps).toBeGreaterThanOrEqual(60);
    //  One search for the HUD at each step's end, and the lessons' own
    //  in each step, since the inn counts as marked only once the marker
    //  stands on its door, not on the coins that lead there.
    expect(searches.mock.calls.length).toBeLessThanOrEqual(2 * steps);
}, 60_000);
