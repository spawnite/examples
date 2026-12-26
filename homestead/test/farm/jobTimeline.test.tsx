// @vitest-environment node
import { describe, expect } from "vitest";
import { readGameSeconds, readTickRate } from "@spawnite/engine/core";
import { VillagerJob } from "../../src/farm/jobs";
import { bakery } from "../../src/farm/workshops";
import { WorkshopTrait } from "../../src/kits/diorama-village";
import { findWorkshop, it } from "./farmyard";
import {
    compareJobTimeline,
    formatJobTimelines,
    JobStart,
    openJobStart,
    recordLive,
} from "./jobTimeline";
import { LandingOrder, listSettleSeconds, pairLandings } from "./landings";

//  The timeline that holds a villager's time away to live play, and the
//  report of it. jobTimeline.extended.test.tsx runs a whole comparison. To
//  print the report, name the starts, any of `JobStart`:
//
//    JOB_TIMELINE=bag,plot npx vitest run test/farm/jobTimeline.test.tsx
//
//  JOB_TIMELINE_MEADOW=1 opens the farm's meadow plot, JOB_TIMELINE_HOUR
//  sets the hour it starts at, JOB_TIMELINE_SECONDS how long it runs, and
//  JOB_TIMELINE_RETURNS=45,100 comes back at those seconds and plays on.

const {
    JOB_TIMELINE: startNames,
    JOB_TIMELINE_MEADOW: meadow,
    JOB_TIMELINE_HOUR: hourText = "13.5",
    JOB_TIMELINE_SECONDS: secondsText = "300",
    JOB_TIMELINE_RETURNS: returnsText,
} = process.env;

/** The number `text` holds, for the variable `name`. */
function readNumber(name: string, text: string) {
    const value = Number(text);
    if (text.trim() === "" || !Number.isFinite(value))
        throw new Error(`${name} takes a number, not "${text}"`);
    return value;
}

/** The start named `name`. */
function readStart(name: string) {
    const names = Object.values(JobStart);
    const start = names.find((each) => each === name.trim());
    if (!start)
        throw new Error(
            `JOB_TIMELINE has no start "${name}": ${names.join(", ")}`,
        );
    return start;
}

describe.skipIf(!startNames)("the report", () => {
    it.for((startNames ?? "").split(",").filter(Boolean))(
        "prints %s",
        { timeout: 1_800_000 },
        async (name, { scene }) => {
            const timelines = await compareJobTimeline(scene, {
                start: readStart(name),
                hour: readNumber("JOB_TIMELINE_HOUR", hourText),
                isMeadowOpen: meadow === "1",
                seconds: readNumber("JOB_TIMELINE_SECONDS", secondsText),
                returnsAtSeconds: returnsText
                    ?.split(",")
                    .map((text) => readNumber("JOB_TIMELINE_RETURNS", text)),
            });
            console.log(`== ${name}\n${formatJobTimelines(timelines)}`);
        },
    );
});

/** A landing of `units` read at every tick, 0.1 s apart here. */
const landing = (units: number, seconds: number) => ({
    units,
    afterSeconds: seconds - 0.1,
    seconds,
});

describe.skipIf(!!startNames)("the timeline", () => {
    it.for([
        {
            name: "later",
            live: [landing(7, 13.8)],
            other: [{ units: 7, afterSeconds: 19.5, seconds: 20 }],
            order: LandingOrder.NotSooner,
        },
        {
            name: "sooner, held at the last second live play lacked it",
            live: [landing(7, 19.9)],
            other: [{ units: 7, afterSeconds: 19.5, seconds: 19.8 }],
            order: LandingOrder.Sooner,
        },
        {
            name: "at the same tick",
            live: [landing(7, 19.9)],
            other: [landing(7, 19.9)],
            order: LandingOrder.NotSooner,
        },
        {
            name: "on a coarse read that spans live play's landing",
            live: [landing(7, 19.9)],
            other: [{ units: 7, afterSeconds: 19.5, seconds: 20 }],
            order: LandingOrder.Unsure,
        },
        {
            name: "held at a return after live play's",
            live: [landing(7, 13.8)],
            other: [{ units: 7, afterSeconds: 21, seconds: 21 }],
            order: LandingOrder.NotSooner,
        },
        {
            name: "held at a return before live play's",
            live: [landing(7, 13.8)],
            other: [{ units: 7, afterSeconds: 8, seconds: 8 }],
            order: LandingOrder.Sooner,
        },
        {
            name: "never in live play",
            live: [],
            other: [landing(7, 20)],
            order: LandingOrder.Sooner,
        },
        {
            name: "never but in live play",
            live: [landing(7, 13.8)],
            other: [],
            order: LandingOrder.NotSooner,
        },
    ])("orders a landing $name", ({ live, other, order }) => {
        expect(pairLandings(live, other)).toEqual([
            {
                units: 7,
                live: live[0] ?? null,
                other: other[0] ?? null,
                order,
            },
        ]);
    });

    it("pairs a small batch with the later full one that lands it", () => {
        const live = [landing(14, 204.8), landing(15, 245.8)];
        const other = [landing(14, 213), landing(21, 297)];
        expect(
            pairLandings(live, other).map((pair) => [
                pair.units,
                pair.live?.seconds,
                pair.other?.seconds,
            ]),
        ).toEqual([
            [14, 204.8, 213],
            [15, 245.8, 297],
            [21, undefined, 297],
        ]);
    });

    it("settles to the span's end and just before each live landing", () => {
        expect(
            listSettleSeconds({
                from: 0.6,
                until: 2.25,
                every: 0.5,
                live: [
                    { units: 7, afterSeconds: 0.4, seconds: 0.5 },
                    { units: 8, afterSeconds: 1.5, seconds: 1.6 },
                    { units: 9, afterSeconds: 1.8, seconds: 1.9 },
                ],
            }),
        ).toEqual([1, 1.5, 1.8, 2, 2.25]);
    });

    it.for([10, 21, Number.NaN])(
        "refuses a return at %s s of a span of 10 s",
        async (returnAt, { scene }) => {
            await expect(
                compareJobTimeline(scene, {
                    start: JobStart.Baking,
                    hour: 13.5,
                    seconds: 10,
                    returnsAtSeconds: [returnAt],
                }),
            ).rejects.toThrow(`a return at ${returnAt} s does not fit`);
        },
    );

    it("reads Hazel's bake ready at the second its wait ends", async ({
        scene,
    }) => {
        const yard = await openJobStart(scene, {
            start: JobStart.Baking,
            hour: 13.5,
        });
        const { world } = yard.farm;
        const startedAtSeconds = readGameSeconds(world);
        const waitStart = findWorkshop(yard, bakery.name).get(
            WorkshopTrait,
        )?.waitStartAtSeconds;
        if (waitStart == null) throw new Error("the oven bakes nothing");
        const bakedAt = waitStart + bakery.seconds - startedAtSeconds;

        const { changes, landings } = recordLive(yard, {
            job: VillagerJob.Farm,
            held: 0,
            startedAtSeconds,
            until: 1.2,
        });

        const oven = changes.filter(({ stations }) => stations.bakery);
        expect(oven.map(({ stations }) => stations.bakery)).toEqual([
            "working 8",
            "ready 8",
        ]);
        //  The first tick at or past the bake's end, to a rounding error.
        const late = (oven[1]?.seconds ?? 0) - bakedAt;
        expect(late).toBeGreaterThan(-1e-6);
        expect(late).toBeLessThan(1 / readTickRate(world) - 1e-6);
        expect(landings).toEqual([]);
        await yard.farm.unmount();
    });
});
