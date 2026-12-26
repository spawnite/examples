// @vitest-environment node
import { expect } from "vitest";
import type { Scene } from "@spawnite/engine/testing";
import { FarmMap } from "../../src/farm/maps";
import { readKeptCrate, settleFarmNow } from "./cartAwayYard";
import { it, onRoad, travel, type Farmyard } from "./farmyard";
import { JobStart, openJobStart, passAway } from "./jobTimeline";

//  A time away lands each bake of Hazel's rounds about when waiting would,
//  and never sooner.

/** A bake's landing in live play: the seconds from 13:30, and the loaves
 *  her crate holds from then. */
interface Landing {
    seconds: number;
    loaves: number;
}

/** A bake held only to land no sooner than live play's, and to land. */
interface LateLanding extends Landing {
    /** The run's own landing, read each 0.5 s, and a second. None where the
     *  run counts no such bake: a small one of the flour left over. */
    landsBySeconds?: number;
    /** The loaves the run's crate holds by then, where it lands a small bake
     *  later than live play does: `loaves` otherwise. */
    awayLoaves?: number;
}

/** Seconds a round from empty soil may land past live play's. */
const roundMarginSeconds = 5;

/** Seconds a bake of work under way at the leaving, and the round after
 *  it, may land past live play's. */
const underWayMarginSeconds = 15;

/** The hour every case starts at, her afternoon's work under way. */
const startHour = 13.5;

/** What `expectLandingsNear` takes: her farm as she leaves it at 13:30, the
 *  landings held within `marginSeconds` of live play's, and the ones after
 *  them, held to land no sooner and by the run's own second. */
interface LandingsOptions {
    yard: Farmyard;
    near: readonly Landing[];
    later: readonly LateLanding[];
    marginSeconds: number;
}

/** Leaves her farm and settles it at each landing of live play's: none in
 *  her crate before its second, each of `near` there within the margin,
 *  and each of `later` there by its own. */
async function expectLandingsNear(
    scene: Scene,
    { yard, near, later, marginSeconds }: LandingsOptions,
) {
    const there = await travel(
        scene,
        yard,
        onRoad(FarmMap.Farm, FarmMap.Village),
    );
    /** The loaves in her crate once the farm has been away `seconds`. */
    const settleAt = (seconds: number) => {
        passAway(there, {
            map: FarmMap.Farm,
            awaySeconds: seconds,
            leftHour: startHour,
        });
        settleFarmNow(there);
        return readKeptCrate(there);
    };

    //  In order of time, since a settle never goes back.
    const checks = [
        ...[...near, ...later].map(({ seconds }, index, all) => ({
            seconds: seconds - 0.1,
            most: all[index - 1]?.loaves ?? 0,
            least: 0,
        })),
        ...near.map(({ seconds, loaves }) => ({
            seconds: seconds + marginSeconds,
            most: Infinity,
            least: loaves,
        })),
        ...later.flatMap(({ landsBySeconds, loaves, awayLoaves = loaves }) =>
            landsBySeconds === undefined
                ? []
                : [
                      {
                          seconds: landsBySeconds,
                          most: Infinity,
                          least: awayLoaves,
                      },
                  ],
        ),
    ].sort((left, right) => left.seconds - right.seconds);
    for (const { seconds, most, least } of checks) {
        const loaves = settleAt(seconds);
        expect(loaves, `at ${seconds} s`).toBeLessThanOrEqual(most);
        expect(loaves, `at ${seconds} s`).toBeGreaterThanOrEqual(least);
    }
    await there.farm.unmount();
}

//  Measured in live play stepped 0.1 s at a time, to 0.1 s, as
//  jobTimeline.test.tsx prints it.
// ponytail: measured references, recorded rather than stepped here, since a
// minute and a half of test time goes to each farm's live rounds. A change
// in live pace means measuring them again.
it.for([
    {
        name: "on the home plot",
        isMeadowOpen: false,
        firstRound: [{ seconds: 126.2, loaves: 7 }],
        later: [
            { seconds: 204.8, loaves: 14, landsBySeconds: 214.5 },
            { seconds: 245.8, loaves: 15 },
            //  Her third full bake: the run has yet to land the small one.
            {
                seconds: 286.8,
                loaves: 22,
                awayLoaves: 21,
                landsBySeconds: 298,
            },
        ],
    },
    {
        name: "on the home plot and the meadow",
        isMeadowOpen: true,
        firstRound: [
            { seconds: 128.4, loaves: 7 },
            { seconds: 209.6, loaves: 14 },
            { seconds: 250.5, loaves: 15 },
        ],
        later: [],
    },
] satisfies {
    name: string;
    isMeadowOpen: boolean;
    firstRound: Landing[];
    later: LateLanding[];
}[])(
    "lands Hazel's first round $name within 5 s of live play, and no bake sooner",
    { timeout: 120_000 },
    async ({ isMeadowOpen, firstRound, later }, { scene }) => {
        await expectLandingsNear(scene, {
            yard: await openJobStart(scene, {
                start: JobStart.Soil,
                hour: startHour,
                isMeadowOpen,
            }),
            near: firstRound,
            later,
            marginSeconds: roundMarginSeconds,
        });
    },
);

//  Measured as the rounds above are.
it.for([
    {
        name: "flour in her bag",
        start: JobStart.Bag,
        isMeadowOpen: true,
        near: [
            { seconds: 56.8, loaves: 7 },
            { seconds: 142.8, loaves: 14 },
        ],
        later: [{ seconds: 224.3, loaves: 21, landsBySeconds: 236 }],
    },
    {
        name: "flour at the mill",
        start: JobStart.Mill,
        isMeadowOpen: true,
        near: [
            { seconds: 92.3, loaves: 7 },
            { seconds: 179.1, loaves: 14 },
        ],
        later: [],
    },
    //  Live play's second bake came at 161.6 s here: her meadow stood ripe
    //  0.3 s before her grind was done, so she cut it first. A grind done
    //  first lands it about 45 s later, so the run waits for that.
    {
        name: "wheat in her bag",
        start: JobStart.Wheat,
        isMeadowOpen: true,
        near: [{ seconds: 118, loaves: 1 }],
        later: [{ seconds: 161.6, loaves: 8, landsBySeconds: 216.5 }],
    },
    {
        name: "a ripe plot",
        start: JobStart.Plot,
        isMeadowOpen: false,
        near: [
            { seconds: 117.8, loaves: 7 },
            { seconds: 196.7, loaves: 14 },
        ],
        later: [],
    },
    {
        name: "a bake in her oven",
        start: JobStart.Baking,
        isMeadowOpen: false,
        near: [
            { seconds: 13.8, loaves: 7 },
            { seconds: 130.4, loaves: 14 },
        ],
        later: [{ seconds: 209.9, loaves: 21, landsBySeconds: 229 }],
    },
] satisfies {
    name: string;
    start: JobStart;
    isMeadowOpen: boolean;
    near: Landing[];
    later: LateLanding[];
}[])(
    "lands Hazel's bakes within 15 s of live play from $name, and no bake sooner",
    { timeout: 120_000 },
    async ({ start, isMeadowOpen, near, later }, { scene }) => {
        await expectLandingsNear(scene, {
            yard: await openJobStart(scene, {
                start,
                hour: startHour,
                isMeadowOpen,
            }),
            near,
            later,
            marginSeconds: underWayMarginSeconds,
        });
    },
);
