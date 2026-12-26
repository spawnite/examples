// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { expect, onTestFinished, vi } from "vitest";
import { WorldProvider, type MountedScene } from "@spawnite/engine";
import {
    findTimeOfDay,
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import { isNightHour } from "../../src/farm/barn";
import { FarmMap, FarmMapTrait, mapShownHours } from "../../src/farm/maps";
import { ShownHour } from "../../src/farm/ShownHour";
import { wakeHour } from "../../src/farm/sleep";
import { Glade } from "../../src/scenes/Glade";
import { it, loadFarmWorld, openFarm } from "./farmyard";
import { untilCommitted } from "../runInAct";

//  The hours the page's sun and sky were stood at, as the engine's own
//  `setLightingHour` takes them; null hands them back to the clock. A
//  headless scene draws no views, so each test mounts the map's shown
//  hour on the scene's world, as the page's FarmScene does.
const lit = vi.hoisted(() => ({ hours: [] as (number | null)[] }));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        setLightingHour: (
            ...call: Parameters<typeof engine.setLightingHour>
        ) => {
            lit.hours.push(call[1]);
            engine.setLightingHour(...call);
        },
    };
});

/** The hour the page's sun and sky stand at, or null where they follow
 *  the clock. */
const readLitHour = () => lit.hours.at(-1) ?? null;

/** Mounts `map`'s shown hour on `farm`'s world, as the page's scene does,
 *  and unmounts it when the test ends. */
async function mountShownHour(farm: MountedScene, map: FarmMap) {
    lit.hours.length = 0;
    await untilCommitted(farm);
    const view = await create(
        <WorldProvider world={farm.world}>
            <ShownHour hour={mapShownHours[map]} />
        </WorldProvider>,
    );
    onTestFinished(() => view.unmount());
    return view;
}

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
    await mountShownHour(farm, FarmMap.Glade);
    return farm;
}

/** The hour the glade shows in place of the farm's clock. */
const readGladeHour = () =>
    mapShownHours[FarmMap.Glade] ??
    expect.unreachable("the glade shows no hour of its own");

it("shows the glade at its fixed morning hour whatever the farm's clock reads", async ({
    scene,
}) => {
    const farm = await openNewGlade(scene);
    const gladeHour = readGladeHour();
    expect(isNightHour(gladeHour)).toBe(false);
    //  No step between the write and the read, since a step stands the
    //  glade's clock back at the wake hour.
    //  Each hour mounts the glade's light anew, as a glade opened then.
    for (const hour of [22, 3, 12]) {
        setTimeOfDay(requireAuthority(farm.world), hour);
        const view = await mountShownHour(farm, FarmMap.Glade);
        expect(findTimeOfDay(farm.world)).toBeCloseTo(hour, 1);
        expect(readLitHour()).toBe(gladeHour);
        await view.unmount();
    }
}, 60_000);

it("stands the farm's clock still at the wake hour while the player stands on the glade", async ({
    scene,
}) => {
    const farm = await openNewGlade(scene);
    setTimeOfDay(requireAuthority(farm.world), 10);
    //  The farm's day is 20 minutes, so half a clock hour is 25 s.
    stepSeconds(farm, 25);
    await act(async () => undefined);
    expect(findTimeOfDay(farm.world)).toBeCloseTo(wakeHour, 1);
    expect(readLitHour()).toBe(readGladeHour());
}, 60_000);

it("leaves the farm's sun and sky on its clock, the farm showing no hour of its own", async ({
    scene,
}) => {
    const { farm } = await openFarm(scene);
    await mountShownHour(farm, FarmMap.Farm);
    expect(mapShownHours[FarmMap.Farm]).toBeUndefined();
    expect(lit.hours).toEqual([]);
}, 60_000);

it("shows night on a map with a fixed night hour while the farm's clock reads noon", async ({
    scene,
}) => {
    //  No map shows night yet: the farm stands in for the second map.
    mapShownHours[FarmMap.Farm] = 1;
    onTestFinished(() => void delete mapShownHours[FarmMap.Farm]);
    const { farm } = await openFarm(scene);
    setTimeOfDay(requireAuthority(farm.world), 12);
    const view = await mountShownHour(farm, FarmMap.Farm);
    expect(isNightHour(readLitHour() ?? 12)).toBe(true);
    expect(findTimeOfDay(farm.world)).toBeCloseTo(12, 1);
    await view.unmount();
    expect(readLitHour()).toBeNull();
}, 60_000);
