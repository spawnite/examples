import { act } from "react";
import { expect } from "vitest";
import {
    findCharacter,
    InteractTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import {
    GatherableKind,
    GatherableMachine,
} from "../../src/kits/diorama-village";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { AxePulledTrait } from "../../src/farm/gladeGoals";
import { Glade } from "../../src/scenes/Glade";
import {
    it,
    loadFarmWorld,
    press,
    readSwingStand,
    requireGatherable,
    standAt,
} from "./farmyard";

/** A new farm's glade, the axe still in its stump, with its character. */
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
    const character =
        findCharacter(farm.world, player) ??
        expect.unreachable("no character on the glade");
    return { farm, character };
}

it("lets no press swing at a glade oak, nor show its prompt, until the axe is pulled", async ({
    scene,
}) => {
    const yard = await openNewGlade(scene);
    const oak = requireGatherable(yard, GatherableKind.Tree);
    await standAt(yard, readSwingStand(oak));

    expect(oak.has(InteractTrait)).toBe(false);
    press(yard, oak);
    expect(GatherableMachine.read(oak)).toMatchObject({
        value: "whole",
        context: { hits: 0 },
    });

    setTrait(
        requireAuthority(yard.farm.world),
        yard.farm.world,
        AxePulledTrait,
        {
            isPulled: true,
        },
    );
    stepSeconds(yard.farm, 0.1);
    await act(async () => undefined);

    expect(oak.has(InteractTrait)).toBe(true);
    press(yard, oak);
    expect(GatherableMachine.read(oak).context.hits).toBe(1);
}, 60_000);
