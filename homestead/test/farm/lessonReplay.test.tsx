// @vitest-environment node
import { act } from "react";
import { expect } from "vitest";
import {
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    writeCommand,
} from "@spawnite/engine/core";
import {
    sleepBeats,
    SleepPhase,
    SleepTrait,
} from "../../src/kits/diorama-village";
import { farm as farmPlugin } from "../../src/farm/farm.plugin";
import { GuideStep, GuideTrait } from "../../src/farm/guide";
import {
    findMarkingMoment,
    GuideMoment,
    guideMoments,
    isMomentDone,
    MomentsTrait,
    readPlateMoment,
    readShownMoments,
    tourMoments,
    WelcomeChoice,
} from "../../src/farm/moments";
import { ArrivalReportTrait } from "../../src/farm/arrival";
import { FarmItem } from "../../src/farm/items";
import { VillagerJob } from "../../src/farm/jobs";
import { FarmMap } from "../../src/farm/maps";
import { createEmptyNightRun } from "../../src/farm/tally";
import { farmhouseDoorStand } from "../../src/farm/sleep";
import { FarmCalendarTrait, FarmWeather } from "../../src/farm/weather";
import { mill } from "../../src/farm/workshops";
import {
    it,
    openSavedFarm,
    press,
    give,
    readRecord,
    standAt,
    standWorkshopBuilt,
    type Farmyard,
} from "./farmyard";
import { setTrait } from "../writes";

//  The welcome card's two choices and "Replay lessons", as the objective
//  page's "What a returning player sees" and "Replay lessons" set them.

type Yard = Awaited<ReturnType<typeof openSavedFarm>>;

/** Steps a beat, so the lessons answer what changed. */
async function settle({ farm }: Pick<Farmyard, "farm">) {
    stepSeconds(farm, 0.1);
    await act(async () => undefined);
}

/** A farm past every chain step with every lesson finished, as a
 *  veteran's, the welcome due where `isWelcomeDue` says. */
async function openVeteran(
    scene: Parameters<typeof openSavedFarm>[0],
    { isWelcomeDue = false } = {},
) {
    const yard = await openSavedFarm(scene, null);
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, GuideTrait, {
        step: GuideStep.BestOrder,
    });
    setTrait(requireAuthority(world), world, MomentsTrait, {
        due: [],
        done: [...guideMoments],
        crop: null,
        isWelcomeDue,
    });
    await settle(yard);
    return yard;
}

/** Sends `command` as the player's page does. */
async function send(yard: Yard, command: Parameters<typeof writeCommand>[2]) {
    writeCommand(requireAuthority(yard.farm.world), yard.player, command);
    await settle(yard);
}

const close = (yard: Yard, moment: GuideMoment) =>
    send(yard, { command: farmPlugin.commands.endCue, payload: { moment } });
const replay = (yard: Yard, isReplaying: boolean) =>
    send(yard, {
        command: farmPlugin.commands.replayLessons,
        payload: { isReplaying },
    });
const chooseWelcome = (yard: Yard, choice: WelcomeChoice) =>
    send(yard, {
        command: farmPlugin.commands.endWelcome,
        payload: { choice },
    });
const readPlate = (yard: Yard) => readPlateMoment(yard.farm.world);
const readLessons = (yard: Yard) =>
    yard.farm.world.get(MomentsTrait) ?? expect.unreachable("no lessons");

it("shows the plate's, the bag's and the book's cues in turn on Show me around, then the chain's own step", async ({
    scene,
}) => {
    const yard = await openVeteran(scene, { isWelcomeDue: true });
    //  A good in the bag, so the bag's cue has a button to point at.
    give(yard, { [FarmItem.Stone]: 1 });
    expect(readPlate(yard)).toBeNull();

    await chooseWelcome(yard, WelcomeChoice.Tour);
    expect(readLessons(yard).isWelcomeDue).toBe(false);
    //  A bakery customer's cue waiting for the first time stands behind
    //  the tour.
    setTrait(requireAuthority(yard.farm.world), yard.farm.world, MomentsTrait, {
        due: [...readLessons(yard).due, GuideMoment.Customers],
        done: readLessons(yard).done.filter(
            (moment) => moment !== GuideMoment.Customers,
        ),
    });
    await settle(yard);
    let tour: Yard = yard;
    for (const moment of [
        GuideMoment.Plate,
        GuideMoment.Bag,
        GuideMoment.Book,
    ]) {
        expect(readPlate(tour)).toBe(moment);
        await close(tour, moment);
        //  The tour's place survives a reload between its cues.
        if (moment === GuideMoment.Plate)
            tour = await openSavedFarm(scene, readRecord(tour.session));
    }
    expect(readPlate(tour)).toBe(GuideMoment.Customers);
    await close(tour, GuideMoment.Customers);

    expect(readPlate(tour)).toBeNull();
    expect(readLessons(tour)).toMatchObject({
        replay: null,
        done: expect.arrayContaining([...guideMoments]),
    });
    //  A second choice finds no welcome.
    await chooseWelcome(tour, WelcomeChoice.Tour);
    expect(readPlate(tour)).toBeNull();
}, 60_000);

it("marks the three cues taught on Skip, keeps every other lesson as it was, and keeps the welcome down through a reload", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, MomentsTrait, {
        due: [],
        done: [GuideMoment.Sleep],
        isWelcomeDue: true,
    });
    await settle(yard);

    await chooseWelcome(yard, WelcomeChoice.Skip);
    for (const moment of tourMoments)
        expect(isMomentDone(world, moment), moment).toBe(true);
    expect(isMomentDone(world, GuideMoment.Rain)).toBe(false);
    expect(readLessons(yard)).toMatchObject({
        isWelcomeDue: false,
        replay: null,
    });

    const next = await openSavedFarm(scene, readRecord(yard.session));
    expect(next.farm.world.get(MomentsTrait)).toMatchObject({
        isWelcomeDue: false,
        done: expect.arrayContaining([GuideMoment.Plate]),
    });
}, 60_000);

it("shows a finished lesson again in a replay, clearing nothing, and ends it on the row's second press", async ({
    scene,
}) => {
    const yard = await openVeteran(scene);
    expect(readPlate(yard)).toBeNull();

    await replay(yard, true);
    //  Each lesson shows in the plate's order, the first closed joining
    //  the replay's list.
    const first = readPlate(yard) ?? expect.unreachable("no lesson shows");
    await close(yard, first);
    expect(readLessons(yard).replay).toEqual([first]);
    expect(readPlate(yard)).not.toBeNull();
    expect(readPlate(yard)).not.toBe(first);
    //  The finished list stays whole.
    expect(readLessons(yard).done).toEqual(
        expect.arrayContaining([...guideMoments]),
    );

    await replay(yard, false);
    expect(readLessons(yard)).toMatchObject({ replay: null });
    expect(readPlate(yard)).toBeNull();
    expect(readLessons(yard).due).toEqual([]);
}, 60_000);

it("ends a replay once its last lesson ends at its event, a lesson whose thing stands at its close", async ({
    scene,
}) => {
    const yard = await openVeteran(scene);
    const { world } = yard.farm;
    await replay(yard, true);
    //  Every lesson but the farmhouse's bed and the snow has shown.
    setTrait(requireAuthority(world), world, MomentsTrait, {
        replay: guideMoments.filter(
            (moment) =>
                moment !== GuideMoment.Sleep && moment !== GuideMoment.Snow,
        ),
    });
    setTrait(requireAuthority(world), world, GuideTrait, {
        step: GuideStep.Done,
    });
    setTimeOfDay(requireAuthority(world), 21);
    await settle(yard);
    expect(findMarkingMoment(world)?.moment).toBe(GuideMoment.Sleep);
    //  It carries a close in a replay, though it is no cue.
    expect(readPlate(yard)).toBe(GuideMoment.Sleep);

    await standAt(yard, farmhouseDoorStand);
    press(
        yard,
        findMarkingMoment(world)?.target ?? expect.unreachable("no door"),
    );
    stepSeconds(
        yard.farm,
        sleepBeats.fallSeconds +
            sleepBeats.darkSeconds +
            sleepBeats.riseSeconds +
            0.2,
    );
    await settle(yard);
    expect(readLessons(yard).replay).not.toContain(GuideMoment.Snow);
    expect(readLessons(yard).replay).toContain(GuideMoment.Sleep);
    setTrait(requireAuthority(world), world, SleepTrait, {
        phase: SleepPhase.Awake,
    });

    //  The snow leaves nothing standing, so its close alone ends it.
    setTrait(requireAuthority(world), world, FarmCalendarTrait, {
        spell: { weather: FarmWeather.Snow, fromHour: 7, toHour: 11 },
    });
    setTimeOfDay(requireAuthority(world), 8);
    setTrait(requireAuthority(world), world, MomentsTrait, {
        due: [GuideMoment.Snow],
    });
    await settle(yard);
    expect(readPlate(yard)).toBe(GuideMoment.Snow);
    await close(yard, GuideMoment.Snow);
    expect(readLessons(yard)).toMatchObject({ replay: null, due: [] });
}, 60_000);

it("keeps a replayed lesson whose thing already stands until its close", async ({
    scene,
}) => {
    const yard = await openVeteran(scene);
    const { world } = yard.farm;
    standWorkshopBuilt(yard, mill.name);
    await replay(yard, true);
    setTrait(requireAuthority(world), world, MomentsTrait, {
        replay: guideMoments.filter((moment) => moment !== GuideMoment.Book),
    });
    //  The book's done test reads the standing mill, which proves nothing
    //  in a replay, so the cue stays.
    stepSeconds(yard.farm, 2);
    await settle(yard);
    expect(readPlate(yard)).toBe(GuideMoment.Book);

    await close(yard, GuideMoment.Book);
    expect(readLessons(yard)).toMatchObject({ replay: null, due: [] });
}, 60_000);

it("shows the tour's cues first and in turn on a farm before its first sale, over a lesson already waiting", async ({
    scene,
}) => {
    //  A new farm at its first step, its welcome due as a save from before
    //  the chapters would load, with the farmhouse's bed lesson waiting.
    const yard = await openSavedFarm(scene, null);
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, MomentsTrait, {
        isWelcomeDue: true,
    });
    setTimeOfDay(requireAuthority(world), 21);
    give(yard, { [FarmItem.Stone]: 1 });
    await settle(yard);
    expect(findMarkingMoment(world)?.moment).toBe(GuideMoment.Sleep);

    await chooseWelcome(yard, WelcomeChoice.Tour);
    for (const moment of tourMoments) {
        expect(readPlate(yard)).toBe(moment);
        await close(yard, moment);
    }
    expect(readLessons(yard).replay).toBeNull();
    expect(readPlate(yard)).toBe(GuideMoment.Sleep);
}, 60_000);

it("never ends a lesson met for the first time at a close in a replay, though it shows on the plate", async ({
    scene,
}) => {
    //  The farmhouse's bed lesson, met for the first time at the first
    //  evening, while a replay has passed every other lesson.
    const yard = await openSavedFarm(scene, null);
    const { world } = yard.farm;
    await replay(yard, true);
    setTrait(requireAuthority(world), world, MomentsTrait, {
        due: [],
        done: guideMoments.filter((moment) => moment !== GuideMoment.Sleep),
        replay: guideMoments.filter((moment) => moment !== GuideMoment.Sleep),
    });
    setTimeOfDay(requireAuthority(world), 21);
    await settle(yard);
    expect(readPlate(yard)).toBe(GuideMoment.Sleep);

    await close(yard, GuideMoment.Sleep);
    expect(isMomentDone(world, GuideMoment.Sleep)).toBe(false);
    expect(readPlate(yard)).toBe(GuideMoment.Sleep);
}, 60_000);

it("counts no lesson shown that ended unseen behind another, and shows it after", async ({
    scene,
}) => {
    //  A farm before its first sale, so the bag's cue is new to it, with a
    //  good in the bag for the cue to point at.
    const yard = await openSavedFarm(scene, null);
    give(yard, { [FarmItem.Stone]: 1 });
    await replay(yard, true);
    expect(readPlate(yard)).toBe(GuideMoment.Plate);
    expect(readLessons(yard).due).toContain(GuideMoment.Bag);

    //  Wood held ends the bag's cue while the plate's shows.
    give(yard, { [FarmItem.Wood]: 1 });
    await settle(yard);
    expect(isMomentDone(yard.farm.world, GuideMoment.Bag)).toBe(true);
    expect(readLessons(yard).replay).not.toContain(GuideMoment.Bag);

    await close(yard, GuideMoment.Plate);
    expect(readPlate(yard)).toBe(GuideMoment.Bag);
}, 60_000);

it("takes a replay's own cues down when it stops before they are closed", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    await replay(yard, true);
    expect(readPlate(yard)).toBe(GuideMoment.Plate);

    await replay(yard, false);
    expect(readPlate(yard)).toBeNull();
    expect(readLessons(yard).due).not.toContain(GuideMoment.Plate);
    const next = await openSavedFarm(scene, readRecord(yard.session));
    expect(readPlateMoment(next.farm.world)).toBeNull();
}, 60_000);

it("gives a replayed lesson with only a villager's line a card with its close, so the replay can end", async ({
    scene,
}) => {
    const yard = await openVeteran(scene);
    const { world } = yard.farm;
    await replay(yard, true);
    setTrait(requireAuthority(world), world, MomentsTrait, {
        replay: guideMoments.filter((moment) => moment !== GuideMoment.Rain),
    });
    setTrait(requireAuthority(world), world, FarmCalendarTrait, {
        spell: { weather: FarmWeather.Rain, fromHour: 9, toHour: 13 },
    });
    setTimeOfDay(requireAuthority(world), 10);
    await settle(yard);
    expect(readPlate(yard)).toBe(GuideMoment.Rain);

    await close(yard, GuideMoment.Rain);
    expect(readLessons(yard).replay).toBeNull();
}, 60_000);

it("counts no lesson shown that ended in the step its cue in front was closed", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    await replay(yard, true);
    expect(readPlate(yard)).toBe(GuideMoment.Plate);

    //  The plate's close and wood held land in one step.
    writeCommand(requireAuthority(yard.farm.world), yard.player, {
        command: farmPlugin.commands.endCue,
        payload: { moment: GuideMoment.Plate },
    });
    give(yard, { [FarmItem.Wood]: 1 });
    await settle(yard);
    expect(readLessons(yard).replay).not.toContain(GuideMoment.Bag);
    expect(readPlate(yard)).toBe(GuideMoment.Bag);
}, 60_000);

it("counts the arrival's lesson shown on its own card in a replay, while a tour cue holds the plate", async ({
    scene,
}) => {
    const yard = await openVeteran(scene);
    const { world } = yard.farm;
    await replay(yard, true);
    expect(readPlate(yard)).toBe(GuideMoment.Plate);
    const run = createEmptyNightRun();
    run.stacked[VillagerJob.Farm] = { [FarmItem.Bread]: 3 };
    setTrait(requireAuthority(world), world, ArrivalReportTrait, {
        map: FarmMap.Village,
        run,
    });
    await settle(yard);
    await settle(yard);

    setTrait(requireAuthority(world), world, ArrivalReportTrait, {
        map: null,
    });
    await settle(yard);
    expect(readLessons(yard).replay).toContain(GuideMoment.Arrival);
}, 60_000);

it("counts a replayed rain line heard from the keeper behind a tour cue, and ends it as the rain stops", async ({
    scene,
}) => {
    const yard = await openVeteran(scene);
    const { world } = yard.farm;
    await replay(yard, true);
    setTrait(requireAuthority(world), world, MomentsTrait, {
        replay: guideMoments.filter(
            (moment) =>
                moment !== GuideMoment.Rain && moment !== GuideMoment.Plate,
        ),
    });
    setTrait(requireAuthority(world), world, FarmCalendarTrait, {
        spell: { weather: FarmWeather.Rain, fromHour: 9, toHour: 13 },
    });
    setTimeOfDay(requireAuthority(world), 10);
    await settle(yard);
    await settle(yard);
    expect(readPlate(yard)).toBe(GuideMoment.Plate);

    setTrait(requireAuthority(world), world, FarmCalendarTrait, {
        spell: null,
    });
    await settle(yard);
    expect(readLessons(yard).replay).toContain(GuideMoment.Rain);
}, 60_000);

it("leaves the arrival's lesson to its card in a replay, not the plate too", async ({
    scene,
}) => {
    const yard = await openVeteran(scene);
    const { world } = yard.farm;
    await replay(yard, true);
    setTrait(requireAuthority(world), world, MomentsTrait, {
        replay: guideMoments.filter((moment) => moment !== GuideMoment.Arrival),
    });
    const run = createEmptyNightRun();
    run.stacked[VillagerJob.Farm] = { [FarmItem.Bread]: 3 };
    setTrait(requireAuthority(world), world, ArrivalReportTrait, {
        map: FarmMap.Village,
        run,
    });
    await settle(yard);
    expect(readPlate(yard)).toBeNull();
}, 60_000);

it("counts no lesson seen while a pressed Route step holds the plate and the marker", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    await replay(yard, true);
    expect(readShownMoments(yard.farm.world)?.plate).toBe(GuideMoment.Plate);

    await send(yard, {
        command: farmPlugin.commands.trackStep,
        payload: { step: GuideStep.BuildMill },
    });
    expect(readShownMoments(yard.farm.world)).toMatchObject({
        plate: null,
        marking: null,
    });

    await send(yard, {
        command: farmPlugin.commands.trackStep,
        payload: { step: GuideStep.BuildMill },
    });
    expect(readShownMoments(yard.farm.world)?.plate).toBe(GuideMoment.Plate);
}, 60_000);
