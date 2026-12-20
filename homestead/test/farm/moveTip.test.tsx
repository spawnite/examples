import { act } from "react";
import { expect } from "vitest";
import { holdInput } from "@spawnite/engine";
import {
    requireAuthority,
    setTrait,
    stepSeconds,
    writeCommand,
} from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import { farm as farmPlugin } from "../../src/farm/farm.plugin";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import {
    GuideMoment,
    isMomentDone,
    isMomentWaiting,
} from "../../src/farm/moments";
import { Glade } from "../../src/scenes/Glade";
import { it, loadFarmWorld, openResumedFarm, readRecord } from "./farmyard";

//  The move's tip on a new glade: due as the player wakes there, kept
//  past the first step, ended by the coach once the player has walked a
//  few, and never due again.

/** A new farm's glade, as a new player wakes on it. */
async function openNewGlade(scene: Scene) {
    const { world, session } = loadFarmWorld(null);
    setTrait(requireAuthority(world), world, FarmMapTrait, {
        map: FarmMap.Glade,
    });
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    const farm = await scene(Glade, world, { name: FarmMap.Glade });
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    return { farm, session, player };
}

it("keeps the move's tip past the first step", async ({ scene }) => {
    const { farm } = await openNewGlade(scene);
    const wasWaiting = isMomentWaiting(farm.world, GuideMoment.Run);
    holdInput(farm, characters.inputs.move, { x: 1, y: 0 });
    stepSeconds(farm, 0.3);
    holdInput(farm, characters.inputs.move, { x: 0, y: 0 });
    stepSeconds(farm, 0.3);

    expect(wasWaiting).toBe(true);
    expect(isMomentWaiting(farm.world, GuideMoment.Run)).toBe(true);
}, 60_000);

it("ends the move's tip at the coach's end, and not again on a reload", async ({
    scene,
}) => {
    const { farm, player, session } = await openNewGlade(scene);
    writeCommand(requireAuthority(farm.world), player, {
        command: farmPlugin.commands.endCue,
        payload: { moment: GuideMoment.Run },
    });
    stepSeconds(farm, 0.2);
    const record = readRecord(session);
    await farm.unmount();

    const back = await openResumedFarm(scene, record);
    stepSeconds(back.farm, 0.5);

    expect(isMomentDone(back.farm.world, GuideMoment.Run)).toBe(true);
    expect(isMomentWaiting(back.farm.world, GuideMoment.Run)).toBe(false);
}, 60_000);
