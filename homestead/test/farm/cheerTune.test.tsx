// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { finish } from "@spawnite/assets/sounds";
import { WorldProvider, type SoundInstance } from "@spawnite/engine";
import {
    readGameSeconds,
    requireAuthority,
    stepSeconds,
} from "@spawnite/engine/core";
import { expect, vi } from "vitest";
import { GuideTrait } from "../../src/farm/guide";
import { FarmMap } from "../../src/farm/maps";
import { RoadCheer } from "../../src/farm/RoadCheer";
import { VillageCheer } from "../../src/farm/VillageCheer";
import { Village } from "../../src/scenes/Village";
import {
    farmRoadPosition,
    it,
    onRoad,
    openFarm,
    openMap,
    openResumedFarm,
    openRoad,
    openSavedFarm,
    readRecord,
    villageRoadPosition,
    walkRoad,
    type Farmyard,
} from "./farmyard";
import { untilCommitted } from "../runInAct";
import { setTrait } from "../writes";

//  A road's cheer asks the page's mixer for its tune once, wherever the
//  player walks while it plays: a crossing mid-tune unmounts the views
//  that started it and stops nothing, and the next map's views join the
//  cheer with no second tune. The mock counts the asks and the stops; a
//  covered crossing's silence is left to its own proof. The scene fixture draws no views, so each map's cheers
//  are drawn here on its world, as FarmSounds.test.tsx draws the sounds.

/** Each tune the cheers ask the page's mixer for, with the instance
 *  that would stop it. */
const plays = vi.hoisted(
    () => [] as { url: unknown; stop: ReturnType<typeof vi.fn> }[],
);

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    playSound: (url: unknown): SoundInstance => {
        const stop = vi.fn();
        plays.push({ url, stop });
        return { stop, isPlaying: () => true };
    },
}));

//  The farm's sign's lamp needs a Game's light pool, which this draw has
//  none of; the sign is no part of the tune.
vi.mock("../../src/kits/diorama-village", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../src/kits/diorama-village")
    >()),
    VillageSign: () => null,
}));

/** The tunes played so far, with whether anything stopped each. */
const readTunes = () =>
    plays
        .filter(({ url }) => url === finish)
        .map(({ stop }) => ({ wasStopped: stop.mock.calls.length > 0 }));

/** Draws the cheers' views on `yard`'s map, as its scene's guide draws
 *  them, until the returned call unmounts them, as a crossing does. */
async function drawCheers({ farm }: Pick<Farmyard, "farm">) {
    await untilCommitted(farm);
    const view = await create(
        <WorldProvider world={farm.world}>
            <VillageCheer />
            <RoadCheer from={FarmMap.Village} to={FarmMap.Harbour} />
        </WorldProvider>,
    );
    return () => act(() => view.unmount());
}

/** Steps `yard`'s map `seconds`, drawing the views again. */
async function step({ farm }: Pick<Farmyard, "farm">, seconds: number) {
    await act(async () => stepSeconds(farm, seconds));
}

/** Starts `to`'s cheer `leadSeconds` from now, as its road's rule does. */
function startCheer(
    { farm }: Pick<Farmyard, "farm">,
    to: FarmMap,
    leadSeconds = 0.5,
) {
    const { world } = farm;
    const startsAt = readGameSeconds(world) + leadSeconds;
    setTrait(requireAuthority(world), world, GuideTrait, {
        cheerTo: to,
        cheerStartsAtSeconds: startsAt,
        gatheredAtSeconds: startsAt,
    });
}

it("asks once for the village's tune and stops nothing as the farmer crosses to the village and back mid-tune", async ({
    scene,
}) => {
    plays.length = 0;
    const yard = await openFarm(scene);
    openRoad(yard);
    let undraw = await drawCheers(yard);
    startCheer(yard, FarmMap.Village);
    await step(yard, 0.6);
    expect(readTunes()).toEqual([{ wasStopped: false }]);
    await undraw();
    const village = await walkRoad(scene, yard, farmRoadPosition);
    undraw = await drawCheers(village);
    await step(village, 0.2);
    await undraw();
    const farm = await walkRoad(scene, village, villageRoadPosition);
    undraw = await drawCheers(farm);
    await step(farm, 0.2);
    await undraw();
    expect(readTunes()).toEqual([{ wasStopped: false }]);
}, 120_000);

it("asks once for the harbour road's tune and stops nothing as the farmer crosses to the harbour mid-tune", async ({
    scene,
}) => {
    plays.length = 0;
    const yard = await openFarm(scene, Village);
    openMap(yard, FarmMap.Harbour);
    let undraw = await drawCheers(yard);
    startCheer(yard, FarmMap.Harbour);
    await step(yard, 0.6);
    expect(readTunes()).toEqual([{ wasStopped: false }]);
    await undraw();
    const harbour = await walkRoad(
        scene,
        yard,
        onRoad(FarmMap.Village, FarmMap.Harbour),
    );
    undraw = await drawCheers(harbour);
    await step(harbour, 0.2);
    await undraw();
    expect(readTunes()).toEqual([{ wasStopped: false }]);
}, 120_000);

it("plays the harbour road's tune on the harbour when the crossing comes before its start", async ({
    scene,
}) => {
    plays.length = 0;
    const yard = await openFarm(scene, Village);
    openMap(yard, FarmMap.Harbour);
    //  Past the crossing's own steps, so the harbour's views stand first.
    startCheer(yard, FarmMap.Harbour, 2);
    const harbour = await walkRoad(
        scene,
        yard,
        onRoad(FarmMap.Village, FarmMap.Harbour),
    );
    const undraw = await drawCheers(harbour);
    expect(readTunes()).toEqual([]);
    await step(harbour, 2);
    await undraw();
    expect(readTunes()).toEqual([{ wasStopped: false }]);
}, 120_000);

it("asks for no second tune as the road's step changes the map under the views that started it", async ({
    scene,
}) => {
    plays.length = 0;
    const yard = await openFarm(scene, Village);
    openMap(yard, FarmMap.Harbour);
    const undraw = await drawCheers(yard);
    startCheer(yard, FarmMap.Harbour);
    await step(yard, 0.6);
    //  The village's views stand through the road's step, which names the
    //  harbour before they unmount, as a page's switch does.
    const harbour = await walkRoad(
        scene,
        yard,
        onRoad(FarmMap.Village, FarmMap.Harbour),
    );
    await undraw();
    const redraw = await drawCheers(harbour);
    await step(harbour, 0.2);
    await redraw();
    expect(readTunes()).toEqual([{ wasStopped: false }]);
}, 120_000);

it("plays the village's tune on the village when the farmer crosses before it starts", async ({
    scene,
}) => {
    plays.length = 0;
    const yard = await openFarm(scene);
    openRoad(yard);
    //  Past the crossing's own steps, so the village's views stand first.
    startCheer(yard, FarmMap.Village, 2);
    const village = await walkRoad(scene, yard, farmRoadPosition);
    const undraw = await drawCheers(village);
    expect(readTunes()).toEqual([]);
    await step(village, 2);
    await undraw();
    expect(readTunes()).toEqual([{ wasStopped: false }]);
}, 120_000);

it("plays no tune again on a load of a save made mid-cheer", async ({
    scene,
}) => {
    plays.length = 0;
    const yard = await openSavedFarm(scene, null, Village);
    openMap(yard, FarmMap.Harbour);
    const undraw = await drawCheers(yard);
    startCheer(yard, FarmMap.Harbour);
    await step(yard, 0.6);
    expect(readTunes()).toHaveLength(1);
    const record = readRecord(yard.session);
    await undraw();
    await yard.farm.unmount();
    const loaded = await openResumedFarm(scene, record);
    const redraw = await drawCheers(loaded);
    await step(loaded, 3);
    await redraw();
    expect(readTunes()).toHaveLength(1);
}, 120_000);
