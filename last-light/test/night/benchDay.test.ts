// @vitest-environment node
import {
    measureLength,
    requireAuthority,
    writeCommand,
} from "@spawnite/engine/core";
import { addPlayer } from "@spawnite/engine/testing";
import { afterAll, assert, expect, it, onTestFinished, vi } from "vitest";
import { steepestRise } from "../../src/lantern/claims";
import { topLightRadius } from "../../src/lantern/lantern";
import { bot, nightBench } from "../../src/night/bench";
import { DayPlacement, readDayDestination } from "../../src/night/benchDay";
import * as hunter from "../../src/night/hunter";
import { arenaPastRim } from "../../src/night/table";
import { spawnTestLantern } from "../group/fixtures";
import { makeDayTurn } from "./benchDayFixtures";
import { openNight } from "./scene";

const previousMap = vi.hoisted(() => {
    const map = process.env.SCENE_GAME_MAP;
    process.env.SCENE_GAME_MAP = "valley";
    return map;
});

afterAll(() => {
    if (previousMap === undefined) delete process.env.SCENE_GAME_MAP;
    else process.env.SCENE_GAME_MAP = previousMap;
});

function spyOnStartLine() {
    const log = vi.spyOn(console, "info").mockImplementation(() => undefined);
    onTestFinished(() => {
        log.mockRestore();
    });
    return log;
}

it("uses the least crowded draw when none has walkable ground", () => {
    const readSlopeAt = vi.fn((_at: { x: number; z: number }) => 0);
    const ground = vi.spyOn(hunter, "findBenchGround").mockReturnValue({
        isUnderWaterAt: () => false,
        readHeightAt: () => 7,
        readSlopeAt,
    });
    onTestFinished(() => {
        ground.mockRestore();
    });
    const options = {
        day: { first: 1, count: 1 },
        number: 1,
        startCommand: nightBench.commands.dayStart.name,
    };
    const clear = readDayDestination(makeDayTurn(), options);
    assert.isDefined(clear);
    const turn = makeDayTurn();
    spawnTestLantern(turn.world, { position: [clear[0], 0, clear[2]] });
    const ward = topLightRadius + arenaPastRim;
    const clearance = (x: number, z: number) =>
        measureLength(x - clear[0], z - clear[2]);
    readSlopeAt
        .mockClear()
        .mockImplementation(
            ({ x, z }) =>
                steepestRise + (clearance(x, z) <= ward ? 0.01 : 0.02),
        );
    const point = readDayDestination(turn, options);
    assert.isDefined(point);
    const clearances = readSlopeAt.mock.calls.map(([at]) =>
        clearance(at.x, at.z),
    );
    expect(clearances).toHaveLength(256);
    expect(point[1]).toBe(7);
    expect(clearance(point[0], point[2])).toBe(Math.max(...clearances));
    expect(turn.send).toHaveBeenCalledExactlyOnceWith(options.startCommand, {
        placement: DayPlacement.Fallback,
    });
});

it("counts first placements after the workers report them", async () => {
    const day = { first: 2, count: 2 };
    vi.stubEnv("BENCH_DAY", "2");
    vi.stubEnv("MAX_PLAYERS", "3");
    onTestFinished(() => {
        vi.unstubAllEnvs();
    });
    const log = spyOnStartLine();
    const night = await openNight({
        second: 0,
        lanterns: [],
        plugins: [nightBench({ day })],
    });
    night.step(0.05);
    const startLines = () =>
        log.mock.calls.filter(([line]) =>
            String(line).startsWith("BENCH_DAY start:"),
        );
    expect(startLines()).toEqual([]);

    const authority = requireAuthority(night.world);
    const addBot = (world: typeof night.world, number: number) =>
        addPlayer(world, { name: `Bot ${number}`, account: `bot-${number}` });
    const leader = addBot(night.world, 1);
    spawnTestLantern(night.world, { planter: "bot-1" });
    const worker2 = addBot(night.world, 2);
    const worker3 = addBot(night.world, 3);
    const send = (player: typeof worker2, placement: DayPlacement) =>
        writeCommand(authority, player, {
            command: nightBench.commands.dayStart,
            payload: { placement },
        });
    const ground = vi.spyOn(hunter, "findBenchGround");
    onTestFinished(() => {
        ground.mockRestore();
    });
    let draws = 0;
    ground.mockReturnValue({
        isUnderWaterAt: () => false,
        readHeightAt: () => 0,
        readSlopeAt: () => (++draws <= 64 ? Infinity : 0),
    });
    const turn2 = makeDayTurn();
    const turn3 = makeDayTurn();
    const bot2 = { ...turn2, player: addBot(turn2.world, 2) };
    const bot3 = { ...turn3, player: addBot(turn3.world, 3) };
    assert.isDefined(bot.destination?.(bot2));
    expect(bot2.send).toHaveBeenCalledExactlyOnceWith(
        nightBench.commands.dayStart.name,
        { placement: DayPlacement.Widened },
    );
    send(leader, DayPlacement.Fallback);
    send(worker2, DayPlacement.Widened);
    send(worker2, DayPlacement.Fallback);
    night.step(0.05);
    expect(startLines()).toEqual([]);
    ground.mockReturnValue({
        isUnderWaterAt: () => false,
        readHeightAt: () => 0,
        readSlopeAt: () => Infinity,
    });
    assert.isDefined(bot.destination?.(bot3));
    expect(bot3.send).toHaveBeenCalledExactlyOnceWith(
        nightBench.commands.dayStart.name,
        { placement: DayPlacement.Fallback },
    );
    send(worker3, DayPlacement.Fallback);
    night.step(0.05);
    send(worker3, DayPlacement.Sector);
    const last = bot.destination?.({ ...bot3, moveSeconds: 180 });
    assert.isDefined(last);
    expect(bot3.send).toHaveBeenCalledTimes(1);
    night.step(0.05);
    expect(startLines()).toEqual([
        ["BENCH_DAY start: workers=2 widened=1 fallback=1"],
    ]);
});
