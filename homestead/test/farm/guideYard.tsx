import { act } from "react";
import { expect } from "vitest";
import {
    readGameSeconds,
    requireAuthority,
    stepSeconds,
    type Entity,
} from "@spawnite/engine/core";
import {
    GatheringTrait,
    isAtGathering,
    RequestBoardTrait,
    WorkTrait,
} from "../../src/kits/diorama-village";
import {
    findGuideTarget,
    GuideStep,
    GuideTrait,
    isCelebrating,
    readGuideStep,
} from "../../src/farm/guide";
import { FarmItem } from "../../src/farm/items";
import { FarmMap } from "../../src/farm/maps";
import { greetingSeconds, greeters } from "../../src/farm/greeters";
import { jobRules } from "../../src/farm/farmJob";
import { JobTrait, VillagerJobTrait } from "../../src/farm/jobs";
import { PlotTrait, type PlotState } from "../../src/farm/plot";
import { bakery, isWorkshopBuilt, mill } from "../../src/farm/workshops";
import {
    findBoard,
    give,
    standWorkshopBuilt,
    standAt,
    type Farmyard,
} from "./farmyard";
import { addTrait, setTrait } from "../writes";

export const readStep = ({ farm }: Farmyard) => readGuideStep(farm.world);

export const readTarget = ({ farm }: Farmyard) => findGuideTarget(farm.world);

/** Puts a build's wood and stone in the bag, so the build waits on coins
 *  alone and a lesson may take the marker. */
export const holdBuildGoods = (yard: Farmyard) =>
    give(yard, { [FarmItem.Wood]: 40, [FarmItem.Stone]: 40 });

/** Puts a build's wood, stone and coins in hand, so the guide marks its
 *  site rather than where they come from. */
export const holdBuildCosts = (yard: Farmyard) => {
    holdBuildGoods(yard);
    give(yard, {}, 1_000);
};

/** Steps the farm a beat, so the guide answers what changed. */
export async function settle({ farm }: Pick<Farmyard, "farm">) {
    stepSeconds(farm, 0.1);
    await act(async () => undefined);
}

/** Writes `plot` into `state`, a growing stage's wait begun now, so a
 *  crop in the ground still takes a watering, and steps the farm a beat
 *  so the plot's machine answers. */
export function writePlot({ farm }: Farmyard, plot: Entity, state: PlotState) {
    const { world } = farm;
    setTrait(requireAuthority(world), plot, PlotTrait, {
        state,
        waitStartAtSeconds: isPlantedState(state)
            ? readGameSeconds(world)
            : null,
    });
    stepSeconds(farm, 0.05);
}

const isPlantedState = (state: PlotState) =>
    state === "seeded" || state === "sprouts" || state === "growing";

/** Pins `requests` in the board's slots, in order, an empty slot waiting
 *  from now for its next. */
export async function pinBoard(yard: Farmyard, requests: (string | null)[]) {
    const { world } = yard.farm;
    setTrait(requireAuthority(world), findBoard(yard), RequestBoardTrait, {
        slots: requests.map((request) => ({
            request,
            waitStartAtSeconds: request ? null : readGameSeconds(world),
        })),
    });
    await settle(yard);
}

/** Stands the guide at `step`, as a farm that reached it leaves it. */
export async function standGuideAt(
    yard: Pick<Farmyard, "farm">,
    step: GuideStep,
) {
    setTrait(requireAuthority(yard.farm.world), yard.farm.world, GuideTrait, {
        step,
    });
    await settle(yard);
}

/** The guide's target, which a step that marks one must have. */
export const requireTarget = (yard: Farmyard) =>
    readTarget(yard) ?? expect.unreachable("the guide marks nothing");

/** Hands the farm to Hazel: the mill and the bakery built, the board at
 *  the move-in mark, and the job on her once she stands. */
export async function handOver(yard: Farmyard) {
    const authority = requireAuthority(yard.farm.world);
    const { world } = yard.farm;
    if (!isWorkshopBuilt(world, mill.name)) standWorkshopBuilt(yard, mill.name);
    if (!isWorkshopBuilt(world, bakery.name))
        standWorkshopBuilt(yard, bakery.name);
    setTrait(authority, findBoard(yard), RequestBoardTrait, {
        reputation: jobRules.reputationMark,
    });
    stepSeconds(yard.farm, 0.5);
    await standGuideAt(yard, GuideStep.Hire);
    const [hand] = yard.farm.world.query(VillagerJobTrait);
    if (!hand) throw new Error("no hand moved in");
    addTrait(authority, hand, JobTrait);
}

/** Stands the character beside the village's greeter, a step south of
 *  them, toward the camera. */
export async function standAtElder(yard: Farmyard) {
    const [x, y, z] = greeters[FarmMap.Village].position;
    await standAt(yard, [x, y + 0.5, z + 1.2]);
}

/** Steps the farm through the greeter's line. */
export async function hearGreeting(yard: Farmyard) {
    stepSeconds(yard.farm, greetingSeconds + 0.2);
    await settle(yard);
}

/** Hands the farm over and steps a tick at a time through the cheer,
 *  giving the game seconds after its start each worker first ended its
 *  walk at its gathering's spot, keyed by its work's place, and the
 *  moment's end. */
export async function stepThroughMoment(yard: Farmyard) {
    const { world } = yard.farm;
    await handOver(yard);
    const arrivals = new Map<string, number>();
    let startedAt: number | null = null;
    for (let tick = 0; tick < 60 * 60; tick += 1) {
        stepSeconds(yard.farm, 1 / 60);
        const now = readGameSeconds(world);
        const isOn = isCelebrating(world);
        if (isOn) startedAt ??= now;
        else if (startedAt !== null)
            return { arrivals, endsAt: now - startedAt };
        for (const worker of world.query(GatheringTrait)) {
            const place = worker.get(WorkTrait)?.place ?? "";
            if (startedAt !== null && !arrivals.has(place))
                if (isAtGathering(worker)) arrivals.set(place, now - startedAt);
        }
    }
    throw new Error("the moment never ended");
}
