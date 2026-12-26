// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { edgeWind, rainLoop } from "@spawnite/assets/sounds";
import {
    readGameSeconds,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
} from "@spawnite/engine/core";
import {
    WorldProvider,
    type AmbienceZoneProps,
    type SoundProps,
} from "@spawnite/engine";
import { drainEvents } from "@spawnite/engine/testing";
import { useEffect } from "react";
import { expect, vi } from "vitest";
import { DayHalf, sleepBeats } from "../../src/kits/diorama-village";
import {
    farmBeds,
    farmMusic,
    farmMusicFades,
    FarmSounds,
    musicDuck,
} from "../../src/farm/FarmSounds";
import { barnRules } from "../../src/farm/barn";
import { GuideTrait, villageCheer } from "../../src/farm/guide";
import { FarmItem } from "../../src/farm/items";
import { FarmMap, FarmMapTrait, mapShownHours } from "../../src/farm/maps";
import { StallTrait } from "../../src/farm/plot";
import { SleepDoorTrait, farmhouseDoorStand } from "../../src/farm/sleep";
import { FarmCalendarTrait, FarmWeather } from "../../src/farm/weather";
import { counterSidePosition } from "../../src/scenes/Farm";
import {
    findNearest,
    give,
    it,
    openFarm,
    press,
    standAt,
    type Farmyard,
} from "./farmyard";
import { untilCommitted } from "../runInAct";
import { setTrait } from "../writes";

//  The farm's music and beds as its views mount them, on the farm's own
//  clock, weather, sales and finish. The engine's Sound and AmbienceZone,
//  which ramp, crossfade and follow the menu's volume sliders, are pinned
//  by the engine's own tests (packages/engine/test/components/Sound.test.tsx
//  and AmbienceZone.test.tsx), so the mocks read what the farm hands them.

/** Each track mounted now, by its file, with the props it last took. */
const tracks = new Map<string, SoundProps>();
const zones: AmbienceZoneProps[] = [];
/** How many times each track's or bed's file has started. */
const starts = new Map<string, number>();
const countStart = (url: string) => starts.set(url, (starts.get(url) ?? 0) + 1);
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Sound: (props: SoundProps) => {
        tracks.set(props.url, props);
        useEffect(() => {
            countStart(props.url);
            return () => void tracks.delete(props.url);
        }, [props.url]);
        return null;
    },
    AmbienceZone: (props: AmbienceZoneProps) => {
        zones.push(props);
        useEffect(() => void countStart(props.url), [props.url]);
        return null;
    },
}));

const day = farmMusic[DayHalf.Day];
const night = farmMusic[DayHalf.Night];

/** The farm with its sounds mounted at `hour`, as a page that loads it
 *  then mounts them, and what they last asked for. */
async function listen(scene: Parameters<typeof openFarm>[0], hour = 12) {
    tracks.clear();
    zones.length = 0;
    const yard = await openFarm(scene);
    setTimeOfDay(requireAuthority(yard.farm.world), hour);
    stepSeconds(yard.farm, 0.1);
    await untilCommitted(yard.farm);
    const view = await create(
        <WorldProvider world={yard.farm.world}>
            <FarmSounds />
        </WorldProvider>,
    );
    const heard = () => ({
        day: tracks.get(day.url),
        night: tracks.get(night.url),
        zone: zones.at(-1),
    });
    return { yard, view, heard };
}

/** Steps the farm `seconds`, drawing the views again. */
async function step({ farm }: Farmyard, seconds: number) {
    await untilCommitted(farm);
    await act(async () => {
        stepSeconds(farm, seconds);
        //  As a page's frame hands its views the events of its steps.
        drainEvents(farm.world);
    });
}

/** Puts the farm's day at `hour` and steps it a moment. */
async function stepAt(yard: Farmyard, hour: number) {
    setTimeOfDay(requireAuthority(yard.farm.world), hour);
    await step(yard, 0.1);
}

/** The hour half through the dusk's crossing. */
const midDusk = 18 + farmMusicFades.crossingHours / 2;

it("plays the day's track and birds by day, and crosses to the night's track and crickets over the dusk", async ({
    scene,
}) => {
    const { yard, view, heard } = await listen(scene);
    expect(heard().day).toMatchObject({
        loop: true,
        bus: "music",
        volume: day.volume,
    });
    expect(heard().night).toBeUndefined();
    expect(heard().zone).toMatchObject({
        url: farmBeds[DayHalf.Day].url,
        global: true,
    });

    await stepAt(yard, midDusk);
    expect(heard().day?.volume).toBeCloseTo(day.volume * Math.SQRT1_2, 2);
    expect(heard().night?.volume).toBeCloseTo(night.volume * Math.SQRT1_2, 2);
    expect(heard().zone?.url).toBe(farmBeds[DayHalf.Night].url);
    await stepAt(yard, 18 + farmMusicFades.crossingHours + 0.05);
    expect(heard().day).toBeUndefined();
    expect(heard().night?.volume).toBeCloseTo(night.volume);
    await act(() => view.unmount());
}, 60_000);

it("mounts at a saved mid-dusk hour where the crossing stands, each track rising over the short fade", async ({
    scene,
}) => {
    //  A load half through the dusk's crossing: both tracks at equal power,
    //  each starting over the short entry fade, not the crossing's minute.
    const { view, heard } = await listen(scene, midDusk);
    expect(heard().day?.volume).toBeCloseTo(day.volume * Math.SQRT1_2, 2);
    expect(heard().night?.volume).toBeCloseTo(night.volume * Math.SQRT1_2, 2);
    for (const track of [heard().day, heard().night])
        expect(track?.fadeInSeconds).toBe(farmMusicFades.musicFadeSeconds);
    expect(farmMusicFades.musicFadeSeconds).toBeLessThan(2);
    await act(() => view.unmount());
}, 60_000);

it("mounts at noon with the day's track alone at its level", async ({
    scene,
}) => {
    const { view, heard } = await listen(scene, 12);
    expect(heard().day?.volume).toBe(day.volume);
    expect(heard().night).toBeUndefined();
    await act(() => view.unmount());
}, 60_000);

it("lays the rain on the ground only while it rains, by day and by night", async ({
    scene,
}) => {
    const { yard, view, heard } = await listen(scene);
    const rainFrom = async (hour: number) => {
        await stepAt(yard, hour);
        const { world } = yard.farm;
        setTrait(requireAuthority(world), world, FarmCalendarTrait, {
            spell: {
                weather: FarmWeather.Rain,
                fromHour: hour,
                toHour: hour + 2,
            },
        });
        await step(yard, 0.1);
    };
    await rainFrom(10);
    expect(heard().zone?.url).toBe(rainLoop);
    expect(heard().day?.volume).toBe(day.volume);
    await stepAt(yard, 12.5);
    expect(heard().zone?.url).toBe(farmBeds[DayHalf.Day].url);
    await rainFrom(20);
    expect(heard().zone?.url).toBe(rainLoop);
    await stepAt(yard, 22.5);
    expect(heard().zone?.url).toBe(farmBeds[DayHalf.Night].url);
    await act(() => view.unmount());
}, 60_000);

it("lays a wind with no birds over the farm only while it snows", async ({
    scene,
}) => {
    const { yard, view, heard } = await listen(scene);
    await stepAt(yard, 10);
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, FarmCalendarTrait, {
        spell: { weather: FarmWeather.Snow, fromHour: 10, toHour: 12 },
    });
    await step(yard, 0.1);
    expect(heard().zone?.url).toBe(edgeWind);
    expect(heard().day?.volume).toBe(day.volume);
    await stepAt(yard, 12.5);
    expect(heard().zone?.url).toBe(farmBeds[DayHalf.Day].url);
    await act(() => view.unmount());
}, 60_000);

it("ducks the music under a sale's coins, then raises it again", async ({
    scene,
}) => {
    const { yard, view, heard } = await listen(scene);
    give(yard, { [FarmItem.Wheat]: 6 });
    await standAt(yard, counterSidePosition);

    press(yard, findNearest(yard, StallTrait));
    await step(yard, 0.05);

    expect(heard().day).toMatchObject({
        volume: day.volume * musicDuck.level,
        volumeSeconds: musicDuck.glideSeconds,
    });
    await step(yard, musicDuck.saleSeconds + 0.1);
    expect(heard().day?.volume).toBe(day.volume);
    await act(() => view.unmount());
}, 60_000);

it("ducks the music through the road's cheer", async ({ scene }) => {
    const { yard, view, heard } = await listen(scene);
    const { world } = yard.farm;
    setTrait(requireAuthority(world), world, GuideTrait, {
        cheerTo: FarmMap.Village,
        cheerStartsAtSeconds: readGameSeconds(world),
    });
    await step(yard, 0.1);
    expect(heard().day?.volume).toBe(day.volume * musicDuck.level);
    await step(yard, villageCheer.momentSeconds);
    expect(heard().day?.volume).toBe(day.volume);
    await act(() => view.unmount());
}, 60_000);

it("lets the music fall as a sleep falls dark, and wakes at the dawn's place", async ({
    scene,
}) => {
    const { yard, view, heard } = await listen(scene);
    await standAt(yard, farmhouseDoorStand);
    await stepAt(yard, 21);
    const [door] = yard.farm.world.query(SleepDoorTrait);
    if (!door) throw new Error("no farmhouse door on the farm");

    press(yard, door);
    await step(yard, 0.05);

    expect(heard().night).toBeUndefined();
    expect(heard().zone?.url).toBe(farmBeds[DayHalf.Night].url);
    await step(yard, sleepBeats.fallSeconds + sleepBeats.darkSeconds + 0.1);
    //  The wake at 6:30 stands part way through the dawn's crossing.
    const share = 0.5 / farmMusicFades.crossingHours;
    expect(heard().day?.volume).toBeCloseTo(
        day.volume * Math.sin((share * Math.PI) / 2),
        1,
    );
    expect(heard().night?.volume).toBeCloseTo(
        night.volume * Math.cos((share * Math.PI) / 2),
        1,
    );
    expect(heard().day?.fadeInSeconds).toBe(farmMusicFades.musicFadeSeconds);
    await act(() => view.unmount());
}, 60_000);

it("plays the hour of the map it is mounted for, and starts the next map's track once as the road switches scenes", async ({
    scene,
}) => {
    expect(mapShownHours[FarmMap.Glade]).toBeLessThan(barnRules.duskHour);
    tracks.clear();
    zones.length = 0;
    starts.clear();
    const yard = await openFarm(scene);
    const { world } = yard.farm;
    setTimeOfDay(requireAuthority(world), 22);
    stepSeconds(yard.farm, 0.1);
    //  Each map's scene mounts its own sounds, so a road's switch mounts
    //  the next map's anew.
    const soundsOf = (map: FarmMap) => (
        <WorldProvider key={map} world={world}>
            <FarmSounds hour={mapShownHours[map]} />
        </WorldProvider>
    );
    await untilCommitted(yard.farm);
    const view = await create(soundsOf(FarmMap.Glade));
    const nightBed = farmBeds[DayHalf.Night].url;
    expect(tracks.get(day.url)?.volume).toBe(day.volume);
    expect(tracks.get(night.url)).toBeUndefined();
    expect(zones.at(-1)?.url).toBe(farmBeds[DayHalf.Day].url);

    //  The road names the next map a moment before the page switches.
    await act(async () => {
        setTrait(requireAuthority(world), world, FarmMapTrait, {
            map: FarmMap.Farm,
        });
    });
    expect(starts.get(night.url)).toBeUndefined();
    expect(starts.get(nightBed)).toBeUndefined();

    await act(async () => view.update(soundsOf(FarmMap.Farm)));
    expect(tracks.get(day.url)).toBeUndefined();
    expect(tracks.get(night.url)).toMatchObject({
        volume: night.volume,
        fadeInSeconds: farmMusicFades.musicFadeSeconds,
    });
    expect(starts.get(night.url)).toBe(1);
    expect(starts.get(nightBed)).toBe(1);
    await act(() => view.unmount());
}, 60_000);

it("plays its music on the music bus and its beds on the effects bus, so each follows its slider in the menu", async ({
    scene,
}) => {
    const { view, heard } = await listen(scene);
    expect(heard().day?.bus).toBe("music");
    //  A bed left on its default bus follows the effects slider.
    const { zone } = heard();
    expect(zone).toBeDefined();
    expect(zone?.bus ?? "effects").toBe("effects");
    await act(() => view.unmount());
}, 60_000);
