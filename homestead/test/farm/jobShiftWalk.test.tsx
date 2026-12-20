// @vitest-environment node
import { expect } from "vitest";
import { pauseDayClock, setTimeOfDay } from "@spawnite/engine";
import {
    requireAuthority,
    stepSeconds,
    stepUntil,
} from "@spawnite/engine/core";
import { OrderTrait } from "@spawnite/engine/orders";
import { brookPlaces, islaPlaces, jobDays } from "../../src/farm/days";
import { readStandingLand } from "../../src/farm/jobLand";
import { measureWalkSeconds, VillagerJob } from "../../src/farm/jobs";
import { readLeavingCursor } from "../../src/farm/keptRun";
import { FarmMap } from "../../src/farm/maps";
import { readWorkHours } from "../../src/farm/villagerJobs";
import { findWorkSecond, readDaySeconds } from "../../src/farm/workHours";
import {
    findExit,
    isAtScheduledStop,
    readShifts,
    readVillagerDay,
} from "../../src/kits/diorama-village";
import { it } from "./farmyard";
import { findFarmhand, openCornFields } from "./fieldsYard";
import { runInStep, villageMilliseconds } from "./jobLandYard";
import { openPreparedMiner } from "./minerYard";

/** Rowan's hours through skipped time from `fromHour`, beside his day's
 *  shifts with no walk, his walking speed and the day's length. */
async function readRowanHours(
    scene: Parameters<typeof openCornFields>[0],
    fromHour: number,
) {
    const yard = await openCornFields(scene);
    return runInStep(yard, (step) => {
        const land = readStandingLand(step.world);
        const villager = land.readVillager(VillagerJob.Fields);
        const schedule = jobDays[VillagerJob.Fields];
        const daySeconds = readDaySeconds(step.world);
        if (!villager?.key || !schedule || !daySeconds)
            throw new Error("no farmhand with a day on the village");
        return {
            hours: readWorkHours(land, { job: VillagerJob.Fields, fromHour }),
            raw: readShifts(schedule, brookPlaces.fields, {
                villager: villager.key,
                fromHour,
                seconds: daySeconds,
                dayLengthSeconds: daySeconds,
            }),
            speed: villager.speed,
            daySeconds,
        };
    });
}

it(
    "starts each of Rowan's shifts after his walk from the stop before it, as live play's villager walks there first",
    async ({ scene }) => {
        const { hours, raw, speed } = await readRowanHours(scene, 11);
        //  11:00 at his fields, the inn at noon, back after it.
        const [first, afterNoon] = hours?.dayShifts ?? [];
        const inn = brookPlaces.inn;
        const walk = measureWalkSeconds({
            speed,
            from: inn.door?.step ?? inn.at,
            to: brookPlaces.fields.at,
        });
        expect(walk).toBeGreaterThan(1);
        expect(first).toEqual(raw[0]);
        expect(afterNoon?.startSeconds).toBeCloseTo(
            (raw[1]?.startSeconds ?? NaN) + walk,
            6,
        );
        expect(afterNoon?.endSeconds).toBe(raw[1]?.endSeconds);
    },
    villageMilliseconds,
);

it(
    "keeps the rest of Rowan's walk from the inn ahead of his shift each day, where the span starts as he walks",
    async ({ scene }) => {
        const before = await readRowanHours(scene, 11);
        const afterNoon = before.raw[1]?.startSeconds ?? NaN;
        const inn = brookPlaces.inn;
        const walk = measureWalkSeconds({
            speed: before.speed,
            from: inn.door?.step ?? inn.at,
            to: brookPlaces.fields.at,
        });
        //  The span starts as he sets out from the inn, or 2 s into the
        //  walk, so his shift ahead opens once the rest of it is walked, on
        //  the span's first day and on every day after.
        expect(walk).toBeGreaterThan(3);
        for (const walked of [0, 2]) {
            const fromHour =
                11 + ((afterNoon + walked) * 24) / before.daySeconds;
            const { hours } = await readRowanHours(scene, fromHour);
            expect(hours?.dayShifts[0]?.startSeconds).toBeCloseTo(
                walk - walked,
                3,
            );
            expect(findWorkSecond(hours, before.daySeconds)).toBeCloseTo(
                before.daySeconds + walk - walked,
                3,
            );
        }
    },
    villageMilliseconds * 2,
);

it(
    "counts Rowan's walk back to his fields once as the player leaves him at the inn before his shift",
    async ({ scene }) => {
        const yard = await openCornFields(scene);
        const rowan = findFarmhand(yard) ?? expect.unreachable("no farmhand");
        const authority = requireAuthority(yard.farm.world);
        //  He walks to the inn at noon and waits there, his order done.
        setTimeOfDay(authority, 12.5);
        pauseDayClock(authority);
        stepUntil(
            yard.farm,
            () =>
                !rowan.has(OrderTrait) &&
                readVillagerDay(rowan)?.place === brookPlaces.inn.name &&
                isAtScheduledStop(rowan, brookPlaces.inn),
            { maxSeconds: 120 },
        );
        const fromHour = 12.95;
        setTimeOfDay(authority, fromHour);
        stepSeconds(yard.farm, 0.1);
        const { shiftSeconds, labourFromSeconds, walk } = runInStep(
            yard,
            (step) => {
                const land = readStandingLand(step.world);
                const hours = readWorkHours(land, {
                    job: VillagerJob.Fields,
                    fromHour,
                });
                const inn = brookPlaces.inn;
                return {
                    shiftSeconds: findWorkSecond(hours, 0),
                    labourFromSeconds:
                        readLeavingCursor(step.world, VillagerJob.Fields)
                            ?.labourFromSeconds ?? NaN,
                    walk: measureWalkSeconds({
                        speed:
                            land.readVillager(VillagerJob.Fields)?.speed ?? 0,
                        from: inn.door?.step ?? inn.at,
                        to: brookPlaces.fields.at,
                    }),
                };
            },
        );
        //  His shift's start counts the walk from the inn already, so his
        //  first labour follows it by his round's first step alone, well
        //  short of a second walk.
        expect(shiftSeconds).toBeGreaterThan(walk);
        expect(labourFromSeconds).toBeGreaterThanOrEqual(shiftSeconds);
        expect(labourFromSeconds).toBeLessThan(shiftSeconds + walk / 2);
    },
    villageMilliseconds,
);

it(
    "starts Isla's morning shift after her walk from the road's end in the workings, where she comes in from her harbour home",
    async ({ scene }) => {
        const yard = await openPreparedMiner(scene);
        const fromHour = 4;
        const { hours, raw, speed } = runInStep(yard, (step) => {
            const land = readStandingLand(step.world);
            const villager = land.readVillager(VillagerJob.Mine);
            const schedule = jobDays[VillagerJob.Mine];
            const daySeconds = readDaySeconds(step.world);
            if (!villager?.key || !schedule || !daySeconds)
                throw new Error("no miner with a day in the workings");
            return {
                hours: readWorkHours(land, { job: VillagerJob.Mine, fromHour }),
                raw: readShifts(schedule, islaPlaces.workings, {
                    villager: villager.key,
                    fromHour,
                    seconds: daySeconds,
                    dayLengthSeconds: daySeconds,
                }),
                speed: villager.speed,
            };
        });
        const exit =
            findExit(FarmMap.MineInside, FarmMap.Harbour) ??
            expect.unreachable("no road from the workings to the harbour");
        const walk = measureWalkSeconds({
            speed,
            from: exit.step,
            to: islaPlaces.workings.at,
        });
        expect(walk).toBeGreaterThan(1);
        expect(hours?.dayShifts[0]?.startSeconds).toBeCloseTo(
            (raw[0]?.startSeconds ?? NaN) + walk,
            6,
        );
    },
    villageMilliseconds,
);
