// @vitest-environment node
import {
    core,
    createQuery,
    DayClockTrait,
    findEntity,
    Landscape,
    readField,
    readUnixSeconds,
    sendCommand,
    stepSeconds,
} from "@spawnite/engine";
import {
    addPlayer,
    setCreatorClaim,
    setUnixSeconds,
    test,
} from "@spawnite/engine/testing";
import { expect } from "vitest";
import { game } from "../../src/game";
import {
    createNightClockProps,
    cycleSeconds,
    dawnSeconds,
    daySeconds,
    duskSeconds,
    NightPhase,
    nightPhases,
    nightSeconds,
    readCycleClock,
    readNightClock,
} from "../../src/night/clock";

//  The night's clock on the wall clock: a Landscape that names no hour
//  opens where the wall stands in the cycle and follows the wall when it
//  jumps, as a room's Unix clock does after a suspend; one opened on a
//  fixed phase keeps it.

const it = test.extend("plugins", () => game.plugins);

/** A wall moment 100 s into a cycle's night. */
const nightAt =
    1_800_000_000 -
    (1_800_000_000 % cycleSeconds) +
    cycleSeconds -
    nightSeconds +
    100;
/** Seconds the wall jumps: from the night into the next cycle's day. */
const jumpSeconds = nightSeconds;

function WallValley() {
    return <Landscape map="meadow" />;
}

function FixedValley() {
    return <Landscape map="meadow" {...createNightClockProps(dawnSeconds)} />;
}

it("opens a Landscape with no hour of its own on the wall clock's phase, and follows the wall when it jumps", async ({
    createTestWorld,
    scene,
}) => {
    const made = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(made.world, nightAt);
    const valley = await scene(WallValley, made.world);
    stepSeconds(valley, 0.1);
    expect(readNightClock(valley.world)?.phase).toBe(
        readCycleClock(nightAt).phase,
    );
    const jumped = nightAt + 0.1 + jumpSeconds;
    setUnixSeconds(valley.world, jumped);
    stepSeconds(valley, 0.1);
    expect(readCycleClock(jumped).phase).not.toBe(
        readCycleClock(nightAt).phase,
    );
    expect(readNightClock(valley.world)?.phase).toBe(
        readCycleClock(jumped).phase,
    );
});

it("keeps a fixed opening whatever the wall clock says", async ({
    createTestWorld,
    scene,
}) => {
    const made = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(made.world, nightAt);
    const valley = await scene(FixedValley, made.world);
    stepSeconds(valley, 0.1);
    setUnixSeconds(valley.world, nightAt + jumpSeconds);
    stepSeconds(valley, 0.1);
    const clock = readNightClock(valley.world);
    expect(clock?.cycleSecond).toBeCloseTo(dawnSeconds + 0.2, 1);
});

it("leaves a creator's held hour where the Time of day card set it: the wall's rule takes the clock back only once the hold goes", async ({
    createTestWorld,
    scene,
}) => {
    const made = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(made.world, nightAt);
    const valley = await scene(WallValley, made.world);
    setCreatorClaim(
        valley.world,
        addPlayer(valley.world, { name: "Ada" }),
        true,
    );
    stepSeconds(valley, 0.1);
    const duskStart = dawnSeconds + daySeconds;

    //  Dusk, running, as the card's Dusk then Running would send.
    const holding = sendCommand(valley.world, core.commands.holdTimeOfDay, {
        hour: nightPhases.dusk,
        running: true,
    });
    stepSeconds(valley, 5);
    expect(await holding).toMatchObject({ status: "accepted" });

    const held = readNightClock(valley.world);
    expect(held?.phase).toBe(NightPhase.Dusk);
    expect(held?.cycleSecond).toBeCloseTo(duskStart + 5, 0);

    const releasing = sendCommand(
        valley.world,
        core.commands.releaseTimeOfDay,
        {},
    );
    stepSeconds(valley, 0.1);
    expect(await releasing).toMatchObject({ status: "accepted" });
    expect(readNightClock(valley.world)?.phase).toBe(
        readCycleClock(nightAt).phase,
    );
});

const clocks = createQuery(DayClockTrait);

it("takes the clock onto the wall once a hold that stood from the first step goes, at the cycle's day length", async ({
    createTestWorld,
    scene,
}) => {
    const made = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(made.world, nightAt);
    const valley = await scene(WallValley, made.world);
    setCreatorClaim(
        valley.world,
        addPlayer(valley.world, { name: "Ada" }),
        true,
    );

    //  Held at dusk before the night's rule first runs, as a tool's
    //  --phase at the start holds it.
    const holding = sendCommand(valley.world, core.commands.holdTimeOfDay, {
        hour: nightPhases.dusk,
        running: false,
    });
    stepSeconds(valley, 0.1);
    expect(await holding).toMatchObject({ status: "accepted" });
    expect(readNightClock(valley.world)?.phase).toBe(NightPhase.Dusk);

    const releasing = sendCommand(
        valley.world,
        core.commands.releaseTimeOfDay,
        {},
    );
    stepSeconds(valley, 0.1);
    expect(await releasing).toMatchObject({ status: "accepted" });
    const clock = findEntity(valley.world, clocks);
    expect(clock && readField(clock, DayClockTrait, "dayLengthSeconds")).toBe(
        cycleSeconds,
    );
    //  Ten seconds on, the clock still stands on the wall's second.
    stepSeconds(valley, 10);
    const second = readNightClock(valley.world)?.cycleSecond ?? 0;
    expect(second).toBeCloseTo(readCycleClock(nightAt + 10.2).cycleSecond, 0);
});

it("keeps the night on the wall through a room's slowdown at 0.75: each phase arrives as the wall reaches it, none missed", async ({
    createTestWorld,
    scene,
}) => {
    //  Three seconds of the wall before the night's dusk, then nine.
    const duskAt = nightAt - 100 - duskSeconds;
    const made = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(made.world, duskAt - 3);
    const valley = await scene(WallValley, made.world);
    stepSeconds(valley, 0.1);
    setUnixSeconds(valley.world, readUnixSeconds(valley.world), {
        speed: 0.75,
    });
    const phases: NightPhase[] = [];
    let farthest = 0;
    //  45 ticks of the slowed room's to each second of the wall.
    for (let tick = 0; tick < 9 * 45; tick++) {
        stepSeconds(valley, 1 / 60);
        const clock = readNightClock(valley.world);
        if (!clock) throw new Error("The valley keeps no clock.");
        if (phases.at(-1) !== clock.phase) phases.push(clock.phase);
        const wall = readCycleClock(readUnixSeconds(valley.world));
        const off = Math.abs(clock.cycleSecond - wall.cycleSecond);
        farthest = Math.max(farthest, Math.min(off, cycleSeconds - off));
    }
    expect(phases).toEqual([NightPhase.Day, NightPhase.Dusk]);
    //  The game moves its day clock back to the wall past a second, as it
    //  does after a suspend: the drift never builds past it.
    expect(farthest).toBeLessThanOrEqual(1 + 1 / 45);
    expect(readUnixSeconds(valley.world)).toBeCloseTo(duskAt + 6.1, 1);
});
