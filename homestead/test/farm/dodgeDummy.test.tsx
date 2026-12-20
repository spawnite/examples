import { act } from "react";
import { expect } from "vitest";
import {
    DownedTrait,
    HealthTrait,
    readTrait,
    requireAuthority,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { readHeldEvents } from "@spawnite/engine/testing";
import {
    dummyWakeSeconds,
    HayknotAct,
    HayknotTrait,
    HayknotVariant,
    hayknotVariants,
} from "../../src/combat/hayknots";
import { hurtTiming } from "../../src/combat/swordplay";
import {
    DummyDodgedEvent,
    dummyRestSeconds,
    DummyTrainingTrait,
    isDummyTrained,
} from "../../src/farm/dummyTraining";
import { dodgeCues } from "../../src/farm/dodgeCue";
import {
    findGuideTarget,
    findRoad,
    GuideStep,
    readGuideStep,
} from "../../src/farm/guide";
import { FarmMap } from "../../src/farm/maps";
import {
    postRestSeconds,
    PostTrainingTrait,
} from "../../src/farm/postTraining";
import {
    openGladeAtDummy,
    readAct,
    readHealth,
    readHurts,
    readTells,
    readWords,
    standBefore,
    stepUntilAct,
    swingAtDummy,
    tick,
} from "./dummyYard";
import { it, openResumedFarm, readPosition, readRecord } from "./farmyard";

it("leads to the dummy once the post's string lands", async ({ scene }) => {
    const yard = await openGladeAtDummy(scene);

    expect(readGuideStep(yard.farm.world)).toBe(GuideStep.DodgeDummy);
}, 60_000);

it("rests until the post's string and its rest are done, then starts its lesson as the player walks into its reach", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene, { isPostLanded: false });
    const { farm } = yard;
    const world = farm.world;
    standBefore(yard, 1.4);
    stepSeconds(farm, 3);
    expect(readAct(yard)).toBe(HayknotAct.Idle);
    expect(readTells(yard)).toBe(0);

    setTrait(requireAuthority(world), world, PostTrainingTrait, {
        chainCuts: 3,
        isComboLanded: true,
        restSeconds: postRestSeconds,
    });
    standBefore(yard, 8);
    stepSeconds(farm, 0.5);
    expect(readTrait(yard.dummy, HayknotTrait)?.isResting).toBe(true);
    stepSeconds(farm, 3);
    expect(readTrait(yard.dummy, HayknotTrait)?.isResting).toBe(false);
    expect(readTells(yard)).toBe(0);

    standBefore(yard, 1.4);
    stepUntilAct(yard, HayknotAct.Tell);
    expect(readTells(yard)).toBe(1);
}, 60_000);

it("wakes for a beat before its first tell at a player already in its reach", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene, { isPostLanded: false });
    const { farm } = yard;
    standBefore(yard, 1.4);
    setTrait(requireAuthority(farm.world), farm.world, PostTrainingTrait, {
        chainCuts: 3,
        isComboLanded: true,
    });
    stepSeconds(farm, dummyWakeSeconds - 0.1);
    expect(readTrait(yard.dummy, HayknotTrait)?.isResting).toBe(false);
    expect(readTells(yard)).toBe(0);

    stepUntilAct(yard, HayknotAct.Tell);
    expect(readTells(yard)).toBe(1);
}, 60_000);

it("misses a player who steps out of its reach during the tell", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene);
    const health = readHealth(yard.character);
    standBefore(yard, 1.4);
    stepUntilAct(yard, HayknotAct.Tell);

    standBefore(yard, 3.5);
    stepUntilAct(yard, HayknotAct.Recover);

    expect(readTrait(yard.dummy, HayknotTrait)?.isStruck).toBe(false);
    expect(readHurts(yard.character)).toBe(0);
    expect(readHealth(yard.character)).toBe(health);
}, 60_000);

it("knocks back a player its swipe lands on and never takes their health, and a swipe that lands does not count, nor a hit after it", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene);
    const { farm, character, dummy } = yard;
    setTrait(requireAuthority(farm.world), character, HealthTrait, {
        current: 1,
    });
    standBefore(yard, 1.4);
    const before = readPosition(character).distanceTo(readPosition(dummy));

    stepUntilAct(yard, HayknotAct.Recover);
    stepSeconds(farm, 0.2);

    expect(readHurts(character)).toBe(1);
    expect(
        readPosition(character).distanceTo(readPosition(dummy)),
    ).toBeGreaterThan(before);
    expect(readHealth(character)).toBe(1);
    expect(character.has(DownedTrait)).toBe(false);
    expect(farm.world.get(DummyTrainingTrait)?.isDodgeLanded).toBe(false);

    standBefore(yard, 1.2);
    swingAtDummy(yard);
    expect(readTrait(dummy, HayknotTrait)?.hits).toBeGreaterThan(0);
    expect(farm.world.get(DummyTrainingTrait)?.isDodgeLanded).toBe(false);
}, 60_000);

it("knocks back a player its swipe lands on at the edge of its reach", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene);
    const { character, dummy } = yard;
    const edge = hayknotVariants[HayknotVariant.Dummy].reach - 0.05;
    standBefore(yard, edge);
    stepUntilAct(yard, HayknotAct.Recover);
    stepSeconds(yard.farm, 0.4);

    expect(readHurts(character)).toBe(1);
    expect(
        readPosition(character).distanceTo(readPosition(dummy)),
    ).toBeGreaterThan(edge + hurtTiming.pushDistance / 2);
}, 60_000);

it("takes a swipe with no push where the push's distance is 0", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene);
    const { character, dummy } = yard;
    const { pushDistance } = hurtTiming;
    hurtTiming.pushDistance = 0;
    try {
        standBefore(yard, 1.4);
        stepUntilAct(yard, HayknotAct.Recover);
        stepSeconds(yard.farm, 0.4);

        expect(readHurts(character)).toBe(1);
        const after = readPosition(character).clone().sub(readPosition(dummy));
        expect(Math.hypot(after.x, after.z)).toBeCloseTo(1.4, 2);
    } finally {
        hurtTiming.pushDistance = pushDistance;
    }
}, 60_000);

it("lands the dodge on a swipe the player stepped out of, with no strike, rewards it, rests, never falls, and moves the guide on after the break", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene);
    const { farm, dummy } = yard;
    standBefore(yard, 1.4);
    stepUntilAct(yard, HayknotAct.Tell);
    expect(isDummyTrained(farm.world)).toBe(false);

    standBefore(yard, 3.5);
    const isLanded = () => !!farm.world.get(DummyTrainingTrait)?.isDodgeLanded;
    for (let elapsed = 0; elapsed < 3 && !isLanded(); elapsed += tick)
        stepSeconds(farm, tick);
    expect(isLanded()).toBe(true);
    expect(readAct(yard)).toBe(HayknotAct.Recover);
    expect(
        readHeldEvents(farm.world, DummyDodgedEvent, { entity: dummy }),
    ).toHaveLength(1);

    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    expect(readTrait(dummy, HayknotTrait)?.hits).toBe(0);
    expect(dummy.has(DownedTrait)).toBe(false);
    expect(readTrait(dummy, HayknotTrait)?.isResting).toBe(true);
    expect(isDummyTrained(farm.world)).toBe(false);
    expect(readGuideStep(farm.world)).toBe(GuideStep.DodgeDummy);

    const tells = readTells(yard);
    stepSeconds(farm, dummyRestSeconds);
    await act(async () => undefined);
    expect(isDummyTrained(farm.world)).toBe(true);
    expect(readGuideStep(farm.world)).toBe(GuideStep.TravelFarm);
    stepSeconds(farm, 3);
    expect(readTells(yard)).toBe(tells);
}, 60_000);

it("resumes the dummy's step after a reload mid-lesson, and passes it on a reload in the break after the dodge", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene);
    stepSeconds(yard.farm, 0.5);
    const record = readRecord(yard.session);
    await yard.farm.unmount();

    const back = await openResumedFarm(scene, record);
    expect(readGuideStep(back.farm.world)).toBe(GuideStep.DodgeDummy);

    setTrait(
        requireAuthority(back.farm.world),
        back.farm.world,
        DummyTrainingTrait,
        { isDodgeLanded: true, restSeconds: dummyRestSeconds },
    );
    stepSeconds(back.farm, 0.5);
    expect(isDummyTrained(back.farm.world)).toBe(false);
    const dodged = readRecord(back.session);
    await back.farm.unmount();

    const again = await openResumedFarm(scene, dodged);
    expect(isDummyTrained(again.farm.world)).toBe(true);
    expect(readGuideStep(again.farm.world)).toBe(GuideStep.TravelFarm);
}, 60_000);

it("lands the dodge for a player who struck first, then stepped out of the swipe", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene);
    standBefore(yard, 1.2);
    swingAtDummy(yard);
    expect(readTrait(yard.dummy, HayknotTrait)?.hits).toBe(1);

    stepUntilAct(yard, HayknotAct.Tell);
    standBefore(yard, 3.5);
    stepUntilAct(yard, HayknotAct.Recover);
    stepSeconds(yard.farm, tick);
    expect(yard.farm.world.get(DummyTrainingTrait)?.isDodgeLanded).toBe(true);
}, 60_000);

it("swings at nobody and lands nothing for a player who never comes into its reach", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene);
    standBefore(yard, 3.5);
    stepSeconds(yard.farm, 4);
    expect(readTells(yard)).toBe(0);
    expect(yard.farm.world.get(DummyTrainingTrait)?.isDodgeLanded).toBe(false);
}, 60_000);

it("calls the player close, then away from the swing, then to the road once it misses", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene);
    standBefore(yard, 5);
    stepSeconds(yard.farm, tick);
    expect(readWords(yard)).toBe(dodgeCues.approach);

    standBefore(yard, 1.4);
    stepUntilAct(yard, HayknotAct.Tell);
    expect(readWords(yard)).toBe(dodgeCues.stepAway);

    standBefore(yard, 3.5);
    stepUntilAct(yard, HayknotAct.Recover);
    stepSeconds(yard.farm, tick);
    expect(readWords(yard)).toBe("Walk to the farm");
}, 60_000);

it("says to wait before the swing, and to step away sooner after one that hit the player, whatever the strikes", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene);
    setTrait(requireAuthority(yard.farm.world), yard.dummy, HayknotTrait, {
        pauseSeconds: 0.6,
    });
    standBefore(yard, 1.2);
    swingAtDummy(yard);
    expect(readTrait(yard.dummy, HayknotTrait)?.hits).toBe(1);
    expect(readWords(yard)).toBe(dodgeCues.wait);

    stepUntilAct(yard, HayknotAct.Lash);
    expect(readWords(yard)).toBe(dodgeCues.struck);
    stepUntilAct(yard, HayknotAct.Recover);
    standBefore(yard, 1.2);
    swingAtDummy(yard);
    expect(readAct(yard)).toBe(HayknotAct.Recover);
    expect(readWords(yard)).toBe(dodgeCues.struck);
}, 60_000);

it("leads to the road the moment the dodge lands, in words, until the player leaves", async ({
    scene,
}) => {
    const yard = await openGladeAtDummy(scene);
    const { world } = yard.farm;
    expect(findGuideTarget(world)).toBe(yard.dummy);

    setTrait(requireAuthority(world), world, DummyTrainingTrait, {
        isDodgeLanded: true,
        restSeconds: dummyRestSeconds,
    });
    expect(readGuideStep(world)).toBe(GuideStep.DodgeDummy);
    expect(findGuideTarget(world)).toBe(findRoad(world, FarmMap.Farm));
    expect(readWords(yard)).toBe("Walk to the farm");

    stepSeconds(yard.farm, dummyRestSeconds + 0.5);
    await act(async () => undefined);
    expect(readGuideStep(world)).toBe(GuideStep.TravelFarm);
    expect(findGuideTarget(world)).toBe(findRoad(world, FarmMap.Farm));
    expect(readWords(yard)).toBe("Walk to the farm");
}, 60_000);
