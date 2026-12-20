// @vitest-environment node
import { expect, onTestFinished, vi } from "vitest";
import { stepSeconds } from "@spawnite/engine/core";
import { WelcomeBackTrait } from "../../src/farm/closedTime";
import { readLand } from "./landYard";
import { Village } from "../../src/scenes/Village";
import { closeSaveFor, it, openSavedFarm, readRecord } from "./farmyard";

const hourSeconds = 60 * 60;

//  The load's own seconds run on the wall clock too, so the two closings
//  stand well either side of the minute.
it.for([
    { seconds: 40, isCounted: false },
    { seconds: 120, isCounted: true },
])(
    "counts closed time through a load only past its minute: $seconds s",
    { timeout: 120_000 },
    async ({ seconds, isCounted }, { scene }) => {
        const opened = await openSavedFarm(scene, null, Village);
        const record = readRecord(opened.session);
        await opened.farm.unmount();
        closeSaveFor(record, seconds);

        const back = await openSavedFarm(scene, record, Village);
        const worked = back.farm.world.get(WelcomeBackTrait)?.movedSeconds;
        await back.farm.unmount();

        if (isCounted) expect(worked).toBeGreaterThanOrEqual(seconds);
        else expect(worked).toBe(0);
    },
);

it("stamps a save after a clock set back no earlier than the save it loaded, so the time closed counts once", async ({
    scene,
}) => {
    const opened = await openSavedFarm(scene, null);
    const record = readRecord(opened.session);
    await opened.farm.unmount();
    closeSaveFor(record, -hourSeconds);
    const ahead = readLand(record).savedAtSeconds ?? 0;

    const back = await openSavedFarm(scene, record);
    stepSeconds(back.farm, 6);
    const again = readLand(readRecord(back.session));
    await back.farm.unmount();

    expect(again.savedAtSeconds).toBeGreaterThanOrEqual(ahead);
}, 120_000);

//  A clock set back after a later save of the same
//  session stamped the save before it, and a corrected clock paid that
//  time again at the next load.
it("stamps a save no earlier than the session's own time played since the load, whatever the device's clock reads", async ({
    scene,
}) => {
    const opened = await openSavedFarm(scene, null);
    const record = readRecord(opened.session);
    await opened.farm.unmount();
    closeSaveFor(record, 30 * 60);
    const loadedAt = Date.now() / 1000;

    const back = await openSavedFarm(scene, record);
    stepSeconds(back.farm, 10);
    const now = vi
        .spyOn(Date, "now")
        .mockReturnValue((loadedAt - 25 * 60) * 1000);
    onTestFinished(() => now.mockRestore());
    const again = readLand(readRecord(back.session));
    await back.farm.unmount();

    expect(again.savedAtSeconds).toBeGreaterThanOrEqual(loadedAt + 10);
}, 120_000);

//  A page suspended for minutes saved at the later
//  wall clock, and a clock set back after it stamped an earlier save.
it("stamps a save after a clock set back no earlier than a save the wall clock ran ahead of the game for", async ({
    scene,
}) => {
    const opened = await openSavedFarm(scene, null);
    const record = readRecord(opened.session);
    await opened.farm.unmount();
    closeSaveFor(record, 30 * 60);
    const loadedAt = Date.now() / 1000;

    const back = await openSavedFarm(scene, record);
    stepSeconds(back.farm, 1);
    const now = vi.spyOn(Date, "now");
    onTestFinished(() => now.mockRestore());
    //  Five minutes suspended, a save, then the clock set back four of
    //  them and a save before any step, as a timer's or a hidden page's.
    now.mockReturnValue((loadedAt + 5 * 60) * 1000);
    const later = readLand(readRecord(back.session)).savedAtSeconds ?? 0;
    now.mockReturnValue((loadedAt + 60) * 1000);
    const again = readLand(readRecord(back.session)).savedAtSeconds ?? 0;
    //  Ten seconds played with the clock still behind: any span shows
    //  the stamp runs on from the later save and not from the clock.
    stepSeconds(back.farm, 10);
    const played = readLand(readRecord(back.session)).savedAtSeconds ?? 0;
    await back.farm.unmount();

    expect(later).toBeGreaterThanOrEqual(loadedAt + 5 * 60);
    expect(again).toBeGreaterThanOrEqual(later);
    expect(played).toBeGreaterThanOrEqual(later + 10);
}, 120_000);

//  A session that loaded no save had no floor.
it("stamps a save after a clock set back no earlier than the session's last, on a farm that loaded no save", async ({
    scene,
}) => {
    const opened = await openSavedFarm(scene, null);
    const startedAt = Date.now() / 1000;
    const now = vi.spyOn(Date, "now");
    onTestFinished(() => now.mockRestore());
    now.mockReturnValue((startedAt + 5 * 60) * 1000);
    const later = readLand(readRecord(opened.session)).savedAtSeconds ?? 0;
    now.mockReturnValue((startedAt + 60) * 1000);
    const again = readLand(readRecord(opened.session));
    await opened.farm.unmount();

    expect(again.savedAtSeconds).toBeGreaterThanOrEqual(later);
}, 120_000);

//  A page's read before it leaves for a room holds the step and reads the
//  record until two reads agree, a few seconds apart: a stamp that ran on
//  with the wall clock never agreed, so "Visit the town" said the farm did
//  not save, every time.
it("reads the same record again a few seconds on while no step runs, as a page's read before it leaves", async ({
    scene,
}) => {
    const opened = await openSavedFarm(scene, null);
    stepSeconds(opened.farm, 1);
    const startedAt = Date.now() / 1000;
    const now = vi.spyOn(Date, "now");
    onTestFinished(() => now.mockRestore());
    now.mockReturnValue(startedAt * 1000);
    const first = readRecord(opened.session);
    now.mockReturnValue((startedAt + 5) * 1000);
    const second = readRecord(opened.session);
    await opened.farm.unmount();

    expect(second).toEqual(first);
}, 120_000);

it("stamps the wall clock again once a pause outlasts a page's read before it leaves, so a quick reload counts no closed time", async ({
    scene,
}) => {
    const opened = await openSavedFarm(scene, null);
    stepSeconds(opened.farm, 1);
    const startedAt = Date.now() / 1000;
    const now = vi.spyOn(Date, "now");
    onTestFinished(() => now.mockRestore());
    now.mockReturnValue(startedAt * 1000);
    readRecord(opened.session);
    //  The Escape menu holds the step 55 s, then the page closes.
    now.mockReturnValue((startedAt + 55) * 1000);
    const closing = readLand(readRecord(opened.session)).savedAtSeconds ?? 0;
    await opened.farm.unmount();

    expect(closing).toBeGreaterThanOrEqual(startedAt + 55);
}, 120_000);
