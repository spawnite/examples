// @vitest-environment node
import { act } from "react";
import { expect, onTestFinished, vi } from "vitest";
import {
    addOrSetTrait,
    readGameSeconds,
    readWorldTick,
    readUnixSeconds,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
} from "@spawnite/engine/core";
import { setUnixSeconds, type Scene } from "@spawnite/engine/testing";
import {
    closedRules,
    formatAwayTime,
    WelcomeBackTrait,
} from "../../src/farm/closedTime";
import { jobHours } from "../../src/farm/days";
import { stillHereSeconds } from "../../src/farm/lastHere";
import { setDoorGoing } from "../../src/farm/townDoorStore";
import { TownDoorTrait } from "../../src/farm/townDoorTrait";
import { Village } from "../../src/scenes/Village";
import { fieldsPace } from "./fieldsYard";
import { readLand } from "./landYard";
import {
    closeSaveFor,
    it,
    loadFarmWorld,
    openSavedFarm,
    readRecord,
    type Farmyard,
} from "./farmyard";

const minuteSeconds = 60;
const hourSeconds = 60 * minuteSeconds;

/** Moves the clock on by `seconds` with no step, as it runs on under a
 *  menu that holds the farm, or back where they are negative. */
const moveClock = ({ farm }: Pick<Farmyard, "farm">, seconds: number) =>
    setUnixSeconds(farm.world, readUnixSeconds(farm.world) + seconds);

/** The moment the land keeps in the record `session` holds now. */
const readSavedAt = ({ session }: Awaited<ReturnType<typeof openSavedFarm>>) =>
    readLand(readRecord(session)).savedAtSeconds ?? 0;

/** A farm loaded half an hour after its save, and the moment it loaded. */
async function openReturned(scene: Scene) {
    const opened = await openSavedFarm(scene, null);
    const record = readRecord(opened.session);
    await opened.farm.unmount();
    closeSaveFor(record, 30 * minuteSeconds);
    const loadedAt =
        (readLand(record).savedAtSeconds ?? 0) + 30 * minuteSeconds;
    return { back: await openSavedFarm(scene, record), loadedAt };
}

it("tells a farm closed two hours by the engine's clock that its player was away 2 h", async ({
    scene,
}) => {
    const opened = await fieldsPace.open(scene);
    setTimeOfDay(requireAuthority(opened.farm.world), jobHours.start);
    const record = readRecord(opened.session);
    await opened.farm.unmount();
    closeSaveFor(record, 2 * hourSeconds);

    const back = await openSavedFarm(scene, record, Village);
    stepSeconds(back.farm, 0.5);
    const card = back.farm.world.get(WelcomeBackTrait);
    await back.farm.unmount();

    expect(card?.isShown).toBe(true);
    expect(card?.closedSeconds).toBeCloseTo(2 * hourSeconds, 0);
    expect(formatAwayTime(card?.closedSeconds ?? 0)).toBe("2 h");
}, 120_000);

it.for([
    { seconds: closedRules.leastSeconds - 1, isCounted: false },
    { seconds: closedRules.leastSeconds + 1, isCounted: true },
])(
    "counts closed time through a load only past its minute: $seconds s",
    { timeout: 120_000 },
    async ({ seconds, isCounted }, { scene }) => {
        const opened = await openSavedFarm(scene, null, Village);
        const record = readRecord(opened.session);
        await opened.farm.unmount();
        closeSaveFor(record, seconds);

        const { world } = loadFarmWorld(record);
        const closed = world.get(WelcomeBackTrait)?.closedSeconds;
        world.destroy();

        expect(closed).toBeCloseTo(isCounted ? seconds : 0, 3);
    },
);

it("keeps the save's moment through a load on a clock set back, so the time closed counts once", async ({
    scene,
}) => {
    const opened = await openSavedFarm(scene, null);
    const record = readRecord(opened.session);
    await opened.farm.unmount();
    closeSaveFor(record, -hourSeconds);
    const ahead = readLand(record).savedAtSeconds ?? 0;

    const back = await openSavedFarm(scene, record);
    stepSeconds(back.farm, 6);
    const again = readSavedAt(back);
    await back.farm.unmount();

    expect(again).toBeGreaterThanOrEqual(ahead + 5);
}, 120_000);

it("keeps no moment before the load and the play since, whatever the clock reads", async ({
    scene,
}) => {
    const { back, loadedAt } = await openReturned(scene);
    stepSeconds(back.farm, 10);
    moveClock(back, -25 * minuteSeconds);
    stepSeconds(back.farm, 5);
    const again = readSavedAt(back);
    await back.farm.unmount();

    expect(again).toBeGreaterThanOrEqual(loadedAt + 14);
}, 120_000);

//  A page suspended for minutes marks the later clock, and a clock set back
//  after it stands behind that mark.
it.for([
    { from: "a farm that loaded a save", isReturned: true },
    { from: "a farm that loaded none", isReturned: false },
])(
    "runs on from its latest mark by the play since, once the clock is set back: $from",
    { timeout: 120_000 },
    async ({ isReturned }, { scene }) => {
        const yard = isReturned
            ? (await openReturned(scene)).back
            : await openSavedFarm(scene, null);
        const startedAt = readUnixSeconds(yard.farm.world);
        moveClock(yard, 5 * minuteSeconds);
        stepSeconds(yard.farm, 0.1);
        const later = readSavedAt(yard);
        moveClock(yard, -4 * minuteSeconds);
        const again = readSavedAt(yard);
        stepSeconds(yard.farm, 10);
        const played = readSavedAt(yard);
        await yard.farm.unmount();

        expect(later).toBeGreaterThanOrEqual(startedAt + 5 * minuteSeconds);
        expect(again).toBe(later);
        expect(played).toBeGreaterThanOrEqual(later + 9);
    },
);

//  A page that leaves for a room reads its record until two reads agree,
//  and the platform takes the door's load only from the record it stored.
it("reads the same record again as the clock runs on and no step does", async ({
    scene,
}) => {
    const opened = await openSavedFarm(scene, null);
    stepSeconds(opened.farm, 1);
    const first = readRecord(opened.session);
    moveClock(opened, 5 * minuteSeconds);
    const second = readRecord(opened.session);
    await opened.farm.unmount();

    expect(second).toEqual(first);
}, 120_000);

/** Runs `seconds` on the clock and on the page's timers with no step, as
 *  under a menu that holds the farm. */
function holdFarm(yard: Pick<Farmyard, "farm">, seconds: number) {
    for (let held = 0; held < seconds; held += stillHereSeconds) {
        moveClock(yard, stillHereSeconds);
        act(() => void vi.advanceTimersByTime(stillHereSeconds * 1000));
    }
}

/** A saved farm whose page timers the test runs. */
async function openHeld(scene: Scene) {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => void vi.useRealTimers());
    const opened = await openSavedFarm(scene, null);
    onTestFinished(() => opened.farm.unmount());
    stepSeconds(opened.farm, 1);
    return opened;
}

it("counts no time a menu held the farm, and moves nothing else there", async ({
    scene,
}) => {
    const opened = await openHeld(scene);
    const { world } = opened.farm;
    const openedAt = readUnixSeconds(world);
    const before = readLand(readRecord(opened.session));
    const [gameSeconds, tick] = [readGameSeconds(world), readWorldTick(world)];
    const held = 30 * minuteSeconds;
    holdFarm(opened, held);
    const record = readRecord(opened.session);
    const after = readLand(record);

    expect(after.savedAtSeconds).toBeGreaterThanOrEqual(openedAt + held);
    //  No creature strikes and no batch bakes under the menu.
    expect(readGameSeconds(world)).toBe(gameSeconds);
    expect(readWorldTick(world)).toBe(tick);
    expect({ ...after, savedAtSeconds: 0 }).toEqual({
        ...before,
        savedAtSeconds: 0,
    });

    //  Closed right before the page's next mark.
    closeSaveFor(record, stillHereSeconds);
    const back = loadFarmWorld(record).world;
    const closed = back.get(WelcomeBackTrait)?.closedSeconds;
    back.destroy();
    expect(closed).toBe(0);
}, 120_000);

const doorSent = (isUnsent: boolean) => (yard: Farmyard) =>
    addOrSetTrait(
        requireAuthority(yard.farm.world),
        yard.player,
        TownDoorTrait,
        {
            id: "door-held",
            asks: 1,
            unanswered: 1,
            isSettling: isUnsent,
            isUnsent,
        },
    );

it.for<[when: string, hold: (yard: Farmyard) => void]>([
    [
        "in a hidden tab",
        () => {
            vi.stubGlobal("document", { visibilityState: "hidden" });
            onTestFinished(() => void vi.unstubAllGlobals());
        },
    ],
    [
        "from Go to the door's answer",
        () => {
            setDoorGoing(true);
            onTestFinished(() => setDoorGoing(false));
        },
    ],
    ["while the platform settles a load", doorSent(false)],
    ["while a load that never left comes back", doorSent(true)],
])(
    "marks no moment on a held farm %s",
    { timeout: 120_000 },
    async ([, hold], { scene }) => {
        const opened = await openHeld(scene);
        hold(opened);
        const before = readRecord(opened.session);
        holdFarm(opened, 5 * minuteSeconds);

        expect(readRecord(opened.session)).toEqual(before);
    },
);
