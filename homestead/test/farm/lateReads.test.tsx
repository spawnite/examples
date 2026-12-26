// @vitest-environment node
import { afterEach, beforeEach, expect, vi } from "vitest";
import {
    isDevelopmentWorld,
    requireAuthority,
    stepSeconds,
    type World,
} from "@spawnite/engine/core";
import { ForgedTrait, ForgeTool } from "../../src/farm/forged";
import { GuideStep, GuideTrait } from "../../src/farm/guide";
import { FarmMap } from "../../src/farm/maps";
import { guideMoments, MomentsTrait } from "../../src/farm/momentState";
import { Farm } from "../../src/scenes/Farm";
import { Glade } from "../../src/scenes/Glade";
import { it, openNewGlade, openSavedFarm } from "./farmyard";
import { setTrait } from "../writes";

//  A system that stops reading its events for more than a second, as on
//  another map, is named late at its next read, once a page.

const warn = vi.spyOn(console, "warn");
beforeEach(() => {
    warn.mockClear();
});
afterEach(() => {
    vi.clearAllMocks();
});

const readLateReads = () =>
    warn.mock.calls
        .map(([message]) => String(message))
        .filter((message) => message.includes("after its last read of it"));

/** Throws where `world` runs as a deployed one, which names no late read. */
const requireDevelopment = (world: World) => {
    expect(isDevelopmentWorld(world)).toBe(true);
};

it("reads the glade's events on time after a stay on the farm", async ({
    scene,
}) => {
    const { farm: glade } = await openNewGlade(scene);
    const { world } = glade;
    requireDevelopment(world);
    stepSeconds(glade, 0.5);
    await glade.unmount();
    const farm = await scene(Farm, world, { name: FarmMap.Farm });
    stepSeconds(farm, 2);
    await farm.unmount();
    const back = await scene(Glade, world, { name: FarmMap.Glade });
    stepSeconds(back, 0.5);
    expect(readLateReads()).toEqual([]);
}, 60_000);

it("reads the farm's events on time as the watering lesson, the wide can and the lessons' replay come round again", async ({
    scene,
}) => {
    const { farm } = await openSavedFarm(scene, null);
    const { world } = farm;
    const authority = requireAuthority(world);
    requireDevelopment(world);
    const setRules = (areOn: boolean) => {
        setTrait(authority, world, GuideTrait, {
            step: areOn ? GuideStep.Water : GuideStep.BestOrder,
        });
        setTrait(authority, world, ForgedTrait, {
            tools: areOn ? [ForgeTool.WateringCan] : [],
        });
        setTrait(authority, world, MomentsTrait, {
            due: [],
            done: [...guideMoments],
            replay: areOn ? [] : null,
        });
    };
    setRules(true);
    stepSeconds(farm, 0.1);
    setRules(false);
    stepSeconds(farm, 2);
    setRules(true);
    stepSeconds(farm, 0.1);
    expect(readLateReads()).toEqual([]);
}, 60_000);
