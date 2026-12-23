// @vitest-environment node
import { expect, onTestFinished } from "vitest";
import {
    findTimeOfDay,
    requireAuthority,
    setTrait,
    stepSeconds,
    stepUntil,
} from "@spawnite/engine/core";
import { addPlayer, type Scene } from "@spawnite/engine/testing";
import { HillHouse } from "../../src/farm/hill";
import { FarmMap } from "../../src/farm/maps";
import { SavedLandTrait } from "../../src/farm/save";
import { readKeptMap } from "../../src/farm/keptLand";
import { WelcomeBackTrait } from "../../src/farm/closedTime";
import { readLand } from "./landYard";
import {
    closeSaveFor,
    it,
    loadFarmWorld,
    mapScenes,
    onRoad,
    openSavedHarbour,
    readCoins,
    readRecord,
    readResumedMap,
    walkRoad,
} from "./farmyard";
import { openStockedHarbour } from "./harbourYard";

/** A load of `record` as a page opens it, the save loaded, its player
 *  joined and their saved wallet attached, then the saved map's scene
 *  mounted, stepped tick by tick until the load has paid every map: the
 *  coins the save held, whether the settle stood due at the mount, and
 *  the record saved the step it ended. */
async function openToLoadPaid(scene: Scene, record: unknown) {
    const { world, session } = loadFarmWorld(record);
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, requireAuthority(world));
    const savedCoins = readCoins({ player });
    const farm = await scene(mapScenes[readResumedMap(world, player)], world);
    const wasDue = world.get(SavedLandTrait)?.isLoadSettling ?? false;
    stepUntil(farm, () => !world.get(SavedLandTrait)?.isLoadSettling, {
        maxSeconds: 5,
    });
    return { farm, player, savedCoins, wasDue, paid: readRecord(session) };
}

//  A save between the load and its jobs' run kept
//  the moved clock and no time for the jobs to run.
it("writes the record a load brought back while its jobs are still given back, then the land as it stands", async ({
    scene,
}) => {
    const opened = await openStockedHarbour(scene, HillHouse.Stallkeeper);
    const record = readRecord(opened.session);
    await opened.farm.unmount();
    closeSaveFor(record, 30 * 60);
    const aged = readLand(record).savedAtSeconds;

    const { world, session } = loadFarmWorld(record);
    onTestFinished(() => world.destroy());
    const early = readLand(readRecord(session));
    expect(early.savedAtSeconds).toBe(aged);
    expect(early.day).toBe(readLand(record).day);

    const back = await openSavedHarbour(scene, record);
    stepSeconds(back.farm, 6);
    const settled = readLand(readRecord(back.session));
    expect(settled.savedAtSeconds).toBeGreaterThan(aged ?? 0);
    await back.farm.unmount();
}, 600_000);

//  A road's crossing holds the hour for the next
//  scene, which read as the load still settling and wrote the record the
//  load brought back over the stock its run had sold.
it("writes the land as it stands through a wait on the land after the load's run paid, though seconds after the load", async ({
    scene,
}) => {
    const opened = await openStockedHarbour(scene, HillHouse.Stallkeeper);
    const record = readRecord(opened.session);
    await opened.farm.unmount();
    closeSaveFor(record, 30 * 60);
    const aged = readLand(record).savedAtSeconds ?? 0;

    const back = await openSavedHarbour(scene, record);
    stepSeconds(back.farm, 1);
    expect(back.farm.world.get(WelcomeBackTrait)?.coins).toBeGreaterThan(0);
    //  As a road's crossing holds the hour for the scene it leads to.
    setTrait(
        requireAuthority(back.farm.world),
        back.farm.world,
        SavedLandTrait,
        { hour: findTimeOfDay(back.farm.world) ?? 9 },
    );
    const crossing = readLand(readRecord(back.session));
    await back.farm.unmount();

    expect(crossing.savedAtSeconds).toBeGreaterThan(aged);
}, 600_000);

it("reloads a record saved the step the load paid every map without paying the same time again", async ({
    scene,
}) => {
    const opened = await openStockedHarbour(scene, HillHouse.Stallkeeper);
    const village = await walkRoad(
        scene,
        opened,
        onRoad(FarmMap.Harbour, FarmMap.Village),
    );
    const record = readRecord(opened.session);
    await village.farm.unmount();
    closeSaveFor(record, 30 * 60);

    const back = await openToLoadPaid(scene, record);
    const coins = readCoins(back);
    const { world } = back.farm;
    await back.farm.unmount();
    expect(back.wasDue).toBe(true);
    expect(coins).toBeGreaterThan(back.savedCoins);
    expect(readKeptMap(world, FarmMap.Harbour)?.report.coins).toBeGreaterThan(
        0,
    );

    const again = await openToLoadPaid(scene, back.paid);
    const reloaded = again.farm.world;
    expect(readCoins(again)).toBe(coins);
    expect(readKeptMap(reloaded, FarmMap.Harbour)?.report.coins).toBe(
        readLand(back.paid).maps[FarmMap.Harbour]?.report.coins,
    );
    await again.farm.unmount();
}, 300_000);
