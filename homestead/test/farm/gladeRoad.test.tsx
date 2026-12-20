// @vitest-environment node
import { act } from "react";
import { expect } from "vitest";
import {
    findCharacter,
    requireAuthority,
    setTrait,
    stepSeconds,
    writeCommand,
} from "@spawnite/engine/core";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import { SwordCraftedTrait } from "../../src/farm/benchWeapons";
import { combatSwitches } from "../../src/farm/combat";
import { DummyTrainingTrait } from "../../src/farm/dummyTraining";
import { PostTrainingTrait } from "../../src/farm/postTraining";
import { farm as farmPlugin } from "../../src/farm/farm.plugin";
import { findGuideWaypoint, isTrackLeading } from "../../src/farm/guide";
import { FarmItem } from "../../src/farm/items";
import {
    FarmMap,
    FarmMapTrait,
    RoadGateTrait,
    RoadTrait,
} from "../../src/farm/maps";
import { Glade } from "../../src/scenes/Glade";
import { gladePlaces } from "../../src/maps/gladePlaces";
import {
    it,
    loadFarmWorld,
    onRoad,
    openResumedFarm,
    readRecord,
    standAt,
} from "./farmyard";

/** Where the character stands on the glade's road north. */
const gladeRoad = onRoad(FarmMap.Glade, FarmMap.Farm);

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
    const character =
        findCharacter(world, player) ??
        expect.unreachable("no character on the glade");
    return { farm, character, player, session };
}

type Glade = Awaited<ReturnType<typeof openNewGlade>>;

/** Makes the sword at the bench, as its craft does. */
const craftSword = ({ farm }: Pick<Glade, "farm">) =>
    setTrait(requireAuthority(farm.world), farm.world, SwordCraftedTrait, {
        crafts: 1,
    });

/** Lands the post's string and the dummy's dodge, as their cuts do. */
function trainPost({ farm }: Pick<Glade, "farm">) {
    const authority = requireAuthority(farm.world);
    setTrait(authority, farm.world, PostTrainingTrait, {
        chainCuts: 3,
        isComboLanded: true,
    });
    setTrait(authority, farm.world, DummyTrainingTrait, {
        isDodgeLanded: true,
    });
}

/** The map the road named for the page to switch to, if any. */
const readRequested = ({ farm }: Pick<Glade, "farm">) =>
    farm.world.get(FarmMapTrait)?.requested ?? null;

const readGates = ({ farm }: Pick<Glade, "farm">) =>
    [...farm.world.query(RoadGateTrait)].length;

it("keeps the road north shut behind its gate until the sword is made and the post's lesson is done", async ({
    scene,
}) => {
    const glade = await openNewGlade(scene);
    expect(readGates(glade)).toBe(1);

    await standAt(glade, gladeRoad);
    expect(readRequested(glade)).toBeNull();

    await standAt(glade, gladePlaces.roadArrival);
    craftSword(glade);
    await standAt(glade, gladeRoad);
    expect(readRequested(glade)).toBeNull();
    expect(readGates(glade)).toBe(1);
}, 120_000);

it("opens the road as the lesson ends while the player stands on it, and takes them at their next step onto it", async ({
    scene,
}) => {
    const glade = await openNewGlade(scene);
    craftSword(glade);
    await standAt(glade, gladeRoad);

    trainPost(glade);
    stepSeconds(glade.farm, 0.3);
    await act(async () => undefined);
    expect(readGates(glade)).toBe(0);
    expect(readRequested(glade)).toBeNull();

    await standAt(glade, gladePlaces.roadArrival);
    await standAt(glade, gladeRoad);
    expect(readRequested(glade)).toBe(FarmMap.Farm);
}, 120_000);

it("leads a tracked good whose sources lie past the shut gate nowhere, so the lesson keeps the marker, and down the road once it opens", async ({
    scene,
}) => {
    const glade = await openNewGlade(scene);
    const { farm, player } = glade;
    const lesson = findGuideWaypoint(farm.world)?.entity;
    writeCommand(requireAuthority(farm.world), player, {
        command: farmPlugin.commands.trackGood,
        payload: { item: FarmItem.Stone, until: 0 },
    });
    stepSeconds(farm, 0.1);
    await act(async () => undefined);

    expect(isTrackLeading(farm.world)).toBe(false);
    expect(findGuideWaypoint(farm.world)?.entity).toBe(lesson);

    craftSword(glade);
    trainPost(glade);
    stepSeconds(farm, 0.3);
    await act(async () => undefined);
    expect(isTrackLeading(farm.world)).toBe(true);
    expect(findGuideWaypoint(farm.world)?.entity.has(RoadTrait)).toBe(true);
}, 120_000);

it("keeps the road shut on a reload before the lesson ends, and open on one after", async ({
    scene,
}) => {
    const before = await openNewGlade(scene);
    craftSword(before);
    stepSeconds(before.farm, 0.3);
    const unfinished = readRecord(before.session);
    trainPost(before);
    stepSeconds(before.farm, 0.3);
    const finished = readRecord(before.session);
    await before.farm.unmount();

    const shut = await openResumedFarm(scene, unfinished);
    expect(shut.map).toBe(FarmMap.Glade);
    expect(readGates(shut)).toBe(1);
    await standAt(shut, gladeRoad);
    expect(readRequested(shut)).toBeNull();
    await shut.farm.unmount();

    const open = await openResumedFarm(scene, finished);
    expect(readGates(open)).toBe(0);
    await standAt(open, gladeRoad);
    expect(readRequested(open)).toBe(FarmMap.Farm);
}, 120_000);

it("opens the road on the sword alone while the training post is switched off", async ({
    scene,
}) => {
    const isOn = combatSwitches.trainingPost;
    combatSwitches.trainingPost = false;
    try {
        const glade = await openNewGlade(scene);
        craftSword(glade);
        stepSeconds(glade.farm, 0.3);
        await act(async () => undefined);
        expect(readGates(glade)).toBe(0);
        await standAt(glade, gladeRoad);
        expect(readRequested(glade)).toBe(FarmMap.Farm);
    } finally {
        combatSwitches.trainingPost = isOn;
    }
}, 120_000);
