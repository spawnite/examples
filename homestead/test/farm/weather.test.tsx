// @vitest-environment node
import { expect } from "vitest";
import {
    findTimeOfDay,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
    stepUntil,
} from "@spawnite/engine/core";
import {
    rainWeather,
    readWeather,
    setWeather,
    snowWeather,
} from "@spawnite/engine/weather";
import { sleepBeats } from "../../src/kits/diorama-village";
import { FarmCrop, farmCrops } from "../../src/farm/crops";
import {
    plotCropStages,
    PlotMachine,
    PlotTrait,
    WateredTrait,
    wateringRules,
} from "../../src/farm/plot";
import {
    SleepDoorTrait,
    farmhouseDoorStand,
    reportSeconds,
} from "../../src/farm/sleep";
import {
    drawSpell,
    FarmCalendarTrait,
    FarmSeason,
    FarmWeather,
    readSeason,
    weatherRules,
} from "../../src/farm/weather";
import {
    it,
    openSavedFarm,
    press,
    readRecord,
    sow,
    standAt,
    type Farmyard,
} from "./farmyard";

const readCalendar = ({ farm }: Farmyard) =>
    farm.world.get(FarmCalendarTrait) ??
    expect.unreachable("the farm keeps no calendar");

const readHour = ({ farm }: Farmyard) =>
    findTimeOfDay(farm.world) ?? expect.unreachable("the farm has no clock");

/** Puts the farm's day at `hour` and steps it a moment. */
function stepAt(yard: Farmyard, hour: number) {
    setTimeOfDay(requireAuthority(yard.farm.world), hour);
    stepSeconds(yard.farm, 0.1);
}

/** Steps the farm through a night to the next morning. */
function passNight(yard: Farmyard) {
    stepAt(yard, 21);
    stepAt(yard, 6.5);
}

/** A press at the farmhouse door, stepped through the fade down, the
 *  report and the fade up. */
function sleep(yard: Farmyard) {
    const [door] = yard.farm.world.query(SleepDoorTrait);
    if (!door) throw new Error("no farmhouse door on the farm");
    press(yard, door);
    stepSeconds(
        yard.farm,
        sleepBeats.fallSeconds +
            sleepBeats.darkSeconds +
            reportSeconds +
            sleepBeats.riseSeconds +
            0.2,
    );
}

/** Today's spell of `weather` on the farm from `hour` for four hours. */
function spellNow(yard: Farmyard, weather: FarmWeather, hour = 9) {
    stepAt(yard, hour);
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, FarmCalendarTrait, {
        spell: { weather, fromHour: hour, toHour: hour + 4 },
    });
    stepSeconds(yard.farm, 0.1);
}

/** Rains on the farm from now, the ground already wet. */
function rainSettled(yard: Farmyard) {
    spellNow(yard, FarmWeather.Rain);
    setWeather(requireAuthority(yard.farm.world), rainWeather, {
        blendSeconds: 0,
        settled: true,
    });
    stepSeconds(yard.farm, 0.1);
}

it("counts a farm day at each dawn", async ({ scene }) => {
    const yard = await openSavedFarm(scene, null);
    expect(readCalendar(yard).day).toBe(0);

    passNight(yard);
    expect(readCalendar(yard).day).toBe(1);
    stepAt(yard, 15);
    expect(readCalendar(yard).day).toBe(1);
    passNight(yard);
    expect(readCalendar(yard).day).toBe(2);
}, 60_000);

it("counts one day for a night slept, and none for a sleep after the dawn", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    await standAt(yard, farmhouseDoorStand);

    stepAt(yard, 21);
    sleep(yard);
    expect(readCalendar(yard).day).toBe(1);

    stepAt(yard, 5.95);
    stepSeconds(yard.farm, 4);
    expect(readHour(yard)).toBeGreaterThan(6);
    expect(readCalendar(yard).day).toBe(2);
    sleep(yard);
    expect(readHour(yard)).toBeGreaterThanOrEqual(6.5);
    expect(readCalendar(yard).day).toBe(2);
}, 60_000);

it("opens clear and rains on the farm's second morning", async ({ scene }) => {
    const yard = await openSavedFarm(scene, null);
    expect(readWeather(yard.farm.world).name).toBe("clear");

    passNight(yard);
    expect(readCalendar(yard).spell).toBeNull();
    passNight(yard);
    const spell = readCalendar(yard).spell;
    expect(spell?.weather).toBe(FarmWeather.Rain);
    stepAt(yard, (spell?.fromHour ?? 0) + 0.5);
    expect(readWeather(yard.farm.world).name).toBe("rain");
    stepAt(yard, (spell?.toHour ?? 0) + 0.5);
    expect(readWeather(yard.farm.world).name).toBe("clear");
}, 60_000);

it("turns the seasons by the farm's day", () => {
    const { seasonDays } = weatherRules;
    expect(readSeason(1)).toBe(FarmSeason.Spring);
    expect(readSeason(seasonDays)).toBe(FarmSeason.Summer);
    expect(readSeason(seasonDays * 3)).toBe(FarmSeason.Winter);
    expect(readSeason(seasonDays * 4)).toBe(FarmSeason.Spring);
});

it("keeps the first days clear, rains on the second morning, and draws the rest by the season's odds", () => {
    const { seasonDays, firstRainDay } = weatherRules;
    const wet = () => 0;
    const dry = () => 0.99;
    expect(drawSpell(0, wet)).toBeNull();
    expect(drawSpell(1, wet)).toBeNull();
    expect(drawSpell(firstRainDay, dry)?.weather).toBe(FarmWeather.Rain);
    expect(drawSpell(5, wet)?.weather).toBe(FarmWeather.Rain);
    expect(drawSpell(5, dry)).toBeNull();
    expect(drawSpell(5, () => 0.5)).toBeNull();
    expect(drawSpell(seasonDays * 3 + 1, wet)?.weather).toBe(FarmWeather.Snow);
    const spell = drawSpell(5, () => 0.01);
    expect(spell?.fromHour).toBeGreaterThanOrEqual(
        weatherRules.spellStartHours[0],
    );
    expect(spell?.toHour).toBeLessThanOrEqual(weatherRules.lastHour);
});

it("waters no stage before the rain has wet the ground", async ({ scene }) => {
    const yard = await openSavedFarm(scene, null);
    await sow(yard);

    spellNow(yard, FarmWeather.Rain);
    stepSeconds(yard.farm, 1);

    expect(readWeather(yard.farm.world).ground.wetness).toBeLessThan(0.5);
    expect(yard.plot.get(WateredTrait)).toBeUndefined();
}, 60_000);

it("waters each stage a sowing in the rain grows through, once, as it begins", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    rainSettled(yard);
    const { plot } = yard;
    await sow(yard);
    const { growSeconds } = farmCrops[FarmCrop.Wheat];

    for (const state of ["seeded", "sprouts", "growing"] as const) {
        const stage = plotCropStages[state] as keyof typeof growSeconds;
        const share = growSeconds[stage] * wateringRules.share;
        stepUntil(yard.farm, () => plot.get(WateredTrait)?.state === state, {
            maxSeconds: 10,
        });
        const waited = PlotMachine.read(plot).waitedSeconds ?? NaN;
        expect(PlotMachine.read(plot).value).toBe(state);
        //  The share, and no more than a step or two of the stage's own.
        expect(waited).toBeGreaterThanOrEqual(share);
        expect(waited).toBeLessThan(share + 0.15);
        stepSeconds(yard.farm, 0.4);
        expect(PlotMachine.read(plot).waitedSeconds).toBeCloseTo(
            waited + 0.4,
            1,
        );
    }
}, 60_000);

it("darkens a tilled plot in the rain with no wait to take, and leaves a wild one", async ({
    scene,
}) => {
    const yard = await openSavedFarm(scene, null);
    rainSettled(yard);
    stepSeconds(yard.farm, 1.1);

    expect(PlotMachine.read(yard.plot).value).toBe("tilled");
    expect(yard.plot.get(WateredTrait)?.state).toBeNull();
    const wild = yard.farm.world
        .query(PlotTrait)
        .filter((plot) => plot.has(PlotMachine.is.wild));
    expect(wild.length).toBeGreaterThan(0);
    for (const plot of wild) expect(plot.has(WateredTrait)).toBe(false);
}, 60_000);

it("opens a reload in the day's rain, settled and wet, with its whole spell", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    passNight(first);
    spellNow(first, FarmWeather.Rain, 10);
    const spell = readCalendar(first).spell;

    const next = await openSavedFarm(scene, readRecord(first.session));

    const reading = readWeather(next.farm.world);
    expect(readCalendar(next).day).toBe(1);
    expect(readCalendar(next).spell).toEqual(spell);
    expect(reading.name).toBe(rainWeather.name);
    expect(reading.factors.rainShare).toBe(1);
    expect(reading.ground.wetness).toBe(1);
}, 60_000);

it("opens a reload in the day's snow with the snow lying", async ({
    scene,
}) => {
    const first = await openSavedFarm(scene, null);
    spellNow(first, FarmWeather.Snow, 8);

    const next = await openSavedFarm(scene, readRecord(first.session));

    const reading = readWeather(next.farm.world);
    expect(reading.name).toBe(snowWeather.name);
    expect(reading.factors.snowShare).toBe(1);
    expect(reading.ground.snowCover).toBe(1);
}, 60_000);
