import { act } from "react";
import { expect } from "vitest";
import {
    ColliderTrait,
    findCharacter,
    findTimeOfDay,
    requireAuthority,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { readTrait } from "@spawnite/engine";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import { FarmMap, FarmMapTrait } from "../../src/farm/maps";
import { farmerCapsule } from "../../src/farm/farmer";
import { seasonPlans, SeasonPiece } from "../../src/christmas/placements";
import { measurePieceBody } from "../../src/christmas/SeasonDecor";
import { gladePlaces } from "../../src/maps/gladePlaces";
import { holdSeason } from "../seasonHold";
import { AxePulledTrait, FelledOaksTrait } from "../../src/farm/gladeGoals";
import { isSwordCrafted, SwordCraftedTrait } from "../../src/farm/benchWeapons";
import { WeaponName, WeaponTrait } from "../../src/combat/weapons";
import { SkillName } from "../../src/combat/skillHits";
import {
    PostTrainingTrait,
    readPostTraining,
} from "../../src/farm/postTraining";
import { Glade } from "../../src/scenes/Glade";
import { wakeHour } from "../../src/farm/sleep";
import { FarmCalendarTrait } from "../../src/farm/weather";
import {
    closeSaveFor,
    findSavedLand,
    it,
    loadFarmWorld,
    openResumedFarm,
    readPosition,
    readRecord,
    standAt,
} from "./farmyard";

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

it("brings the glade back on a reload: the axe pulled, the oaks felled so far and the sword made and held", async ({
    scene,
}) => {
    const { farm, session } = await openNewGlade(scene);
    const authority = requireAuthority(farm.world);
    setTrait(authority, farm.world, AxePulledTrait, { isPulled: true });
    setTrait(authority, farm.world, FelledOaksTrait, { count: 2 });
    setTrait(authority, farm.world, SwordCraftedTrait, { crafts: 1 });
    stepSeconds(farm, 0.5);
    const record = readRecord(session);
    await farm.unmount();

    const back = await openResumedFarm(scene, record);
    expect(back.map).toBe(FarmMap.Glade);
    const { world } = back.farm;
    expect(world.get(AxePulledTrait)?.isPulled).toBe(true);
    expect(world.get(FelledOaksTrait)?.count).toBe(2);
    expect(isSwordCrafted(world)).toBe(true);
    const character =
        findCharacter(world, back.player) ??
        expect.unreachable("no character on the glade");
    expect(readTrait(character, WeaponTrait)?.held).toBe(WeaponName.Sword);
}, 60_000);

it("keeps a new glade's axe in its stump and its count at none on a reload", async ({
    scene,
}) => {
    const { farm, session } = await openNewGlade(scene);
    const record = readRecord(session);
    await farm.unmount();

    const back = await openResumedFarm(scene, record);
    const { world } = back.farm;
    expect(world.get(AxePulledTrait)?.isPulled).toBe(false);
    expect(world.get(FelledOaksTrait)?.count).toBe(0);
    expect(isSwordCrafted(world)).toBe(false);
    expect(readPostTraining(world).chainCuts).toBe(0);
}, 60_000);

it("brings the training post's progress back on a reload: the chain's cuts so far and the skills that struck it", async ({
    scene,
}) => {
    const { farm, session } = await openNewGlade(scene);
    setTrait(requireAuthority(farm.world), farm.world, PostTrainingTrait, {
        chainCuts: 4,
        isSpinLanded: true,
    });
    stepSeconds(farm, 0.5);
    const record = readRecord(session);
    await farm.unmount();

    const back = await openResumedFarm(scene, record);
    expect(readPostTraining(back.farm.world)).toEqual({
        chainCuts: 4,
        isComboLanded: false,
        skills: [SkillName.Spin],
    });
}, 60_000);

it("moves a new glade on by no time the game stood closed: the farm still opens on its first morning", async ({
    scene,
}) => {
    const { farm, session } = await openNewGlade(scene);
    const record = readRecord(session);
    await farm.unmount();
    closeSaveFor(record, 2400);

    const back = await openResumedFarm(scene, record);
    const { world } = back.farm;
    expect(back.map).toBe(FarmMap.Glade);
    expect(world.get(FarmCalendarTrait)?.day).toBe(0);
    expect(findTimeOfDay(world)).toBeCloseTo(wakeHour, 2);
}, 60_000);

it("opens a glade saved late at the wake hour on its saved day, with no dawn between", async ({
    scene,
}) => {
    const { farm, session } = await openNewGlade(scene);
    const record = readRecord(session);
    await farm.unmount();
    const land = findSavedLand(record) ?? expect.unreachable("no land");
    land.hour = 22;

    const back = await openResumedFarm(scene, record);
    stepSeconds(back.farm, 1);
    const { world } = back.farm;
    expect(world.get(FarmCalendarTrait)?.day).toBe(0);
    expect(findTimeOfDay(world)).toBeCloseTo(wakeHour, 2);
}, 60_000);

it("stands a player saved out of the season where the glade's presents stand in it clear of them on a reload in the season", async ({
    scene,
}) => {
    const presents =
        seasonPlans[FarmMap.Glade]?.pieces.find(
            ({ piece }) => piece === SeasonPiece.Presents,
        ) ?? expect.unreachable("no presents on the glade");
    const { radius, behind } = measurePieceBody(presents);
    const middle = {
        x: presents.at[0] + Math.sin(presents.yawRadians) * behind,
        z: presents.at[1] + Math.cos(presents.yawRadians) * behind,
    };
    const { farm, session, player } = await openNewGlade(scene);
    const before =
        findCharacter(farm.world, player) ??
        expect.unreachable("no character on the glade");
    await standAt({ farm, character: before }, [middle.x, 1.5, middle.z]);
    const saved = readPosition(before);
    expect(Math.hypot(saved.x - middle.x, saved.z - middle.z)).toBeLessThan(
        radius,
    );
    const record = readRecord(session);
    await farm.unmount();

    holdSeason(true);
    const back = await openResumedFarm(scene, record);
    //  The heap's body stands in the world the restore read. A core trait is
    //  no query term, so every entity is read.
    const heap = back.farm.world.query().filter((entity) => {
        if (!readTrait(entity, ColliderTrait)) return false;
        const { x, z } = readPosition(entity);
        return Math.hypot(x - presents.at[0], z - presents.at[1]) < 0.01;
    });
    expect(heap).toHaveLength(1);
    //  The saved spot is blocked, so the character stands at the glade's
    //  start, as a player who first opens it does.
    const at = readPosition(back.character);
    expect(Math.hypot(at.x - middle.x, at.z - middle.z)).toBeGreaterThan(
        radius + farmerCapsule.radius,
    );
    const [startX, , startZ] = gladePlaces.start.position;
    expect(at.x).toBeCloseTo(startX, 1);
    expect(at.z).toBeCloseTo(startZ, 1);
}, 90_000);
