// @vitest-environment node
import { act } from "react";
import { expect } from "vitest";
import {
    findCharacter,
    requireAuthority,
    setTrait,
    stepSeconds,
    teleport,
} from "@spawnite/engine/core";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import { TransformTrait, type Position } from "@spawnite/engine";
import { Vector3 } from "three";
import { SwordCraftedTrait } from "../../src/farm/benchWeapons";
import { DummyTrainingTrait } from "../../src/farm/dummyTraining";
import { findGoalRoute } from "../../src/kits/diorama-village/goalRoute";
import { FarmMap, FarmMapTrait, requireRoad } from "../../src/farm/maps";
import { PostTrainingTrait } from "../../src/farm/postTraining";
import { placeGate } from "../../src/farm/RoadGate";
import { gladePlaces } from "../../src/maps/gladePlaces";
import { Glade } from "../../src/scenes/Glade";
import { it, loadFarmWorld } from "./farmyard";

/** A new farm's glade, as a new player wakes on it, its gate shut. */
async function openNewGlade(scene: Scene) {
    const { world, session } = loadFarmWorld(null);
    setTrait(requireAuthority(world), world, FarmMapTrait, {
        map: FarmMap.Glade,
    });
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    const glade = await scene(Glade, world, { name: FarmMap.Glade });
    stepSeconds(glade, 0.5);
    await act(async () => undefined);
    const character =
        findCharacter(world, player) ??
        expect.unreachable("no character on the glade");
    return { glade, world, character };
}

const [startX, startY, startZ] = gladePlaces.start.position;
const wake = new Vector3(startX, startY, startZ);

const [stumpX, stumpY, stumpZ] = gladePlaces.axeStump;

//  The stump stands in its own hole in the navmesh, so each route ends at
//  the floor beside it, on the side the character comes from: from the
//  wake to its middle, from the west to a point east of its middle, and
//  from the wake to a marker raised over it.
const stumpGoals: { name: string; feet: Vector3; goal: Position }[] = [
    { name: "its middle", feet: wake, goal: [stumpX, stumpY, stumpZ] },
    {
        name: "its middle, from the path east of the wake",
        feet: new Vector3(startX + 1, startY, startZ),
        goal: [stumpX, stumpY, stumpZ],
    },
    {
        name: "east of its middle",
        feet: new Vector3(-3, startY, stumpZ),
        goal: [stumpX + 0.35, stumpY, stumpZ],
    },
    {
        name: "near its east edge",
        feet: new Vector3(-3, startY, stumpZ),
        goal: [stumpX + 0.63, stumpY, stumpZ],
    },
    { name: "a raised marker", feet: wake, goal: [stumpX, stumpY + 1, stumpZ] },
];

it("leads the arrow to the axe's stump on the side facing the character", async ({
    scene,
}) => {
    const { world } = await openNewGlade(scene);
    for (const { name, feet, goal } of stumpGoals) {
        const route = findGoalRoute(world, { feet, goal });
        const end = route?.corners?.at(-1) ?? expect.unreachable(name);
        //  How far the end stands from the goal toward the feet: past the
        //  stump's near face, never beside or behind it.
        const toFeetX = feet.x - goal[0];
        const toFeetZ = feet.z - goal[2];
        const facing =
            ((end.x - goal[0]) * toFeetX + (end.z - goal[2]) * toFeetZ) /
            Math.hypot(toFeetX, toFeetZ);
        expect(Math.hypot(end.x - goal[0], end.z - goal[2]), name).toBeLessThan(
            2,
        );
        expect(facing, name).toBeGreaterThan(0.3);
    }
}, 60_000);

it("ends the arrow's route to the glade's road at its shut gate, and leads up the road once it opens", async ({
    scene,
}) => {
    const { glade, world } = await openNewGlade(scene);
    const road = requireRoad(FarmMap.Glade, FarmMap.Farm).position;
    const gate = placeGate(FarmMap.Glade, FarmMap.Farm).middle;
    //  Just south of the gate, east of the path, where the woods begin.
    const below = new Vector3(gate[0] + 3, startY, gate[2] + 3);
    for (const from of [wake, below]) {
        const shut = findGoalRoute(world, { feet: from, goal: road });
        const label = `from ${from.toArray().join()}`;
        expect(shut?.partial, label).toBe(true);
        for (const corner of shut?.corners ?? [])
            expect(corner.z, label).toBeGreaterThan(gate[2]);
    }

    setTrait(requireAuthority(world), world, SwordCraftedTrait, {
        crafts: 1,
    });
    setTrait(requireAuthority(world), world, PostTrainingTrait, {
        chainCuts: 3,
        isComboLanded: true,
    });
    setTrait(requireAuthority(world), world, DummyTrainingTrait, {
        isDodgeLanded: true,
    });
    stepSeconds(glade, 1);
    await act(async () => undefined);
    const open = findGoalRoute(world, { feet: wake, goal: road });
    expect(open?.partial).toBe(false);
    expect(open?.corners?.at(-1)?.z).toBeCloseTo(road[2], 1);
}, 60_000);

it("stands a character found past the shut gate, as a save from before the gate reached the woods restores one, back on the glade's side", async ({
    scene,
}) => {
    const { glade, world, character } = await openNewGlade(scene);
    const gate = placeGate(FarmMap.Glade, FarmMap.Farm).middle;
    //  North of the gate, east of its posts, where version 32 let a walk
    //  round them end.
    teleport(requireAuthority(world), character, {
        position: { x: gate[0] + 3.7, y: startY + 0.5, z: gate[2] - 1.2 },
        keepVelocity: false,
    });
    stepSeconds(glade, 0.5);
    await act(async () => undefined);
    const at =
        character.get(TransformTrait)?.position ??
        expect.unreachable("no character");
    expect(at.z).toBeGreaterThan(gate[2]);
    const route = findGoalRoute(world, {
        feet: at,
        goal: gladePlaces.axeStump,
    });
    expect(route?.partial).toBe(false);
}, 60_000);
