// @vitest-environment node
import { act } from "react";
import { expect } from "vitest";
import {
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
} from "@spawnite/engine/core";
import { GuideStep, readGuideStep } from "../../src/farm/guide";
import { clearArea, FarmArea } from "../../src/farm/areas";
import { GuideMoment, readPlateMoment } from "../../src/farm/moments";
import { Farm } from "../../src/scenes/Farm";
import { it, openSavedFarm, type Farmyard } from "./farmyard";

/** Puts the farm's day at `hour`, settled. */
async function atHour({ farm }: Pick<Farmyard, "farm">, hour: number) {
    setTimeOfDay(requireAuthority(farm.world), hour);
    stepSeconds(farm, 0.1);
    await act(async () => undefined);
}

it("holds the plate on clearing the farm's areas through nightfall, and lets the farmhouse's bed take it once all four are clear", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Farm, {
        heldFrom: FarmArea.Lane,
    });
    const { world } = yard.farm;

    await atHour(yard, 21);
    expect(readGuideStep(world)).toBe(GuideStep.ClearLane);
    expect(readPlateMoment(world)).toBeNull();

    clearArea(requireAuthority(world), world, FarmArea.Lane);
    await atHour(yard, 21);
    expect(readGuideStep(world)).toBe(GuideStep.ClearYard);
    expect(readPlateMoment(world)).toBeNull();

    clearArea(requireAuthority(world), world, FarmArea.Yard);
    await atHour(yard, 21);
    expect(readGuideStep(world)).toBe(GuideStep.ClearStall);
    expect(readPlateMoment(world)).toBeNull();

    clearArea(requireAuthority(world), world, FarmArea.Stall);
    clearArea(requireAuthority(world), world, FarmArea.Meadow);
    await atHour(yard, 21);
    expect(readPlateMoment(world)).toBe(GuideMoment.Sleep);
}, 120_000);
