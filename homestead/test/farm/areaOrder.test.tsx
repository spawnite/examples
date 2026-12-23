// @vitest-environment node
import { act } from "react";
import { expect } from "vitest";
import { characters } from "@spawnite/engine/characters";
import {
    measureLength,
    requireAuthority,
    stepSeconds,
    type Position,
} from "@spawnite/engine/core";
import { holdInput } from "@spawnite/engine";
import { isEnemyGroupCleared } from "../../src/combat/enemyGroups";
import { clearArea, FarmArea } from "../../src/farm/areas";
import {
    findGuideTarget,
    GuideStep,
    readGuideStep,
} from "../../src/farm/guide";
import { findGoalRoute } from "../../src/kits/diorama-village/goalRoute";
import { isFarmHeld, PlotMachine } from "../../src/farm/plot";
import { type SavedLand } from "../../src/farm/save";
import { bakeryLandVersion } from "../../src/farm/saves/migrations";
import { Farm } from "../../src/scenes/Farm";
import {
    findLandOwner,
    findMeadow,
    findPatchSign,
    give,
    giveHoe,
    meadowPosition,
    it,
    openResumedFarm,
    openSavedFarm,
    pressFromPath,
    readCoins,
    readPosition,
    readRecord,
    standAt,
    writePatchOpen,
    type Farmyard,
} from "./farmyard";

//  The farm's four areas stand open from the start and are cleared in any
//  order, the guide asking for each still held before any farming, and
//  the farming opening once all four are clear.

/** Clears `area` and lets the guide move on. */
async function clear({ farm }: Pick<Farmyard, "farm">, area: FarmArea) {
    clearArea(requireAuthority(farm.world), farm.world, area);
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
}

it("asks for the lane, the yard, the stall and the meadow before any farming, skipping one already cleared", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Farm, {
        heldFrom: FarmArea.Lane,
    });
    const { world } = yard.farm;
    expect(readGuideStep(world)).toBe(GuideStep.ClearLane);

    await clear(yard, FarmArea.Meadow);
    expect(readGuideStep(world)).toBe(GuideStep.ClearLane);
    await clear(yard, FarmArea.Lane);
    expect(readGuideStep(world)).toBe(GuideStep.ClearYard);
    await clear(yard, FarmArea.Yard);
    expect(readGuideStep(world)).toBe(GuideStep.ClearStall);
    await clear(yard, FarmArea.Stall);
    expect(readGuideStep(world)).toBe(GuideStep.TakeHoe);
}, 120_000);

it("keeps the home plot and the stall shut until all four areas are clear and the hoe is taken", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Farm, {
        heldFrom: FarmArea.Meadow,
    });
    const { world } = yard.farm;
    expect(isFarmHeld(world)).toBe(true);

    await clear(yard, FarmArea.Meadow);
    expect(isFarmHeld(world)).toBe(true);
    giveHoe(yard);
    expect(isFarmHeld(world)).toBe(false);
}, 120_000);

it("hides the meadow's sign and keeps its plot shut until all four areas are clear", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null, Farm, {
        heldFrom: FarmArea.Meadow,
    });
    const { world } = yard.farm;
    expect(() => findPatchSign(yard, meadowPosition)).toThrow();

    await writePatchOpen(yard, meadowPosition);
    const { plot } = findMeadow(yard);
    expect(isFarmHeld(world)).toBe(true);
    await pressFromPath(yard, plot);
    stepSeconds(yard.farm, 0.5);
    expect(PlotMachine.read(plot).value).toBe("fallow");
}, 120_000);

it.for([
    {
        guide: GuideStep.Sow,
        heldFrom: FarmArea.Stall,
        at: GuideStep.ClearStall,
    },
    {
        guide: GuideStep.Sell,
        heldFrom: FarmArea.Meadow,
        at: GuideStep.ClearMeadow,
    },
])(
    "loads a farm saved at $guide under the old order, its later areas held, at $at",
    { timeout: 120_000 },
    async ({ guide, heldFrom, at }, { scene }) => {
        const first = await openSavedFarm(scene, null, Farm, { heldFrom });
        const record = readRecord(first.session);
        await first.farm.unmount();
        const owner = findLandOwner(record) ?? expect.unreachable("no land");
        owner.state = { ...(owner.state as SavedLand), guide };
        owner.version = bakeryLandVersion;

        const next = await openSavedFarm(scene, record, Farm, { heldFrom });

        expect(readGuideStep(next.farm.world)).toBe(at);
        expect(isEnemyGroupCleared(next.farm.world, FarmArea.Meadow)).toBe(
            false,
        );
    },
);

/** In the south meadow east of the stall, past where the stall's fence
 *  stood, clear of every enemy's wake. */
const pastStallFence: Position = [21, 1.5, 14];

/** Walks the character by the stick along the guide's route until it
 *  stands within `near` metres of the guide's target, and answers the
 *  metres left. */
function walkToGuideTarget(
    { farm, character }: Pick<Farmyard, "farm" | "character">,
    near: number,
) {
    const target =
        findGuideTarget(farm.world) ?? expect.unreachable("no guide target");
    const readGoal = (): Position => {
        const { x, y, z } = readPosition(target);
        return [x, y, z];
    };
    const readLeft = () => {
        const at = readPosition(character);
        const [x, , z] = readGoal();
        return measureLength(x - at.x, z - at.z);
    };
    for (let step = 0; step < 400 && readLeft() > near; step += 1) {
        const feet = readPosition(character);
        const route = findGoalRoute(farm.world, { feet, goal: readGoal() });
        expect(route?.partial, "a route to the guide's target").toBe(false);
        const [x, , z] = route?.corners?.[1] ?? readGoal();
        const length = measureLength(x - feet.x, z - feet.z) || 1;
        holdInput(farm, characters.inputs.move, {
            x: (x - feet.x) / length,
            y: -(z - feet.z) / length,
        });
        stepSeconds(farm, 0.1);
    }
    holdInput(farm, characters.inputs.move, { x: 0, y: 0 });
    stepSeconds(farm, 0.1);
    return readLeft();
}

it("walks a farmer saved at harvest in the south meadow under the old order to the stall's fight, the save's progress kept", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null, Farm, {
        heldFrom: FarmArea.Stall,
    });
    give(first, {}, 40);
    await standAt(first, pastStallFence);
    const record = readRecord(first.session);
    await first.farm.unmount();
    const owner = findLandOwner(record) ?? expect.unreachable("no land");
    owner.state = { ...(owner.state as SavedLand), guide: GuideStep.Harvest };
    owner.version = bakeryLandVersion;

    const next = await openResumedFarm(scene, record);
    const { world } = next.farm;
    const at = readPosition(next.character);
    expect(
        measureLength(at.x - pastStallFence[0], at.z - pastStallFence[2]),
    ).toBeLessThan(0.5);
    expect(readGuideStep(world)).toBe(GuideStep.ClearStall);

    expect(walkToGuideTarget(next, 3)).toBeLessThan(3);
    expect(readCoins(next)).toBe(40);
    expect(isEnemyGroupCleared(world, FarmArea.Yard)).toBe(true);
    expect(isEnemyGroupCleared(world, FarmArea.Stall)).toBe(false);
}, 120_000);
