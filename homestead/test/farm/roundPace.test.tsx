// @vitest-environment node
import { expect } from "vitest";
import {
    requireAuthority,
    setTimeOfDay,
    setTrait,
    stepSeconds,
} from "@spawnite/engine/core";
import { FarmMap } from "../../src/farm/maps";
import { PlotTrait } from "../../src/farm/plot";
import {
    readFarmAwaySeconds,
    readKeptCrate,
    settleFarmNow,
} from "./cartAwayYard";
import { openHiredFarm, readHoursSeconds } from "./cartYard";
import {
    it,
    leaveEarlier,
    meadowPosition,
    onRoad,
    travel,
    writePatchOpen,
} from "./farmyard";

//  A time away lands each bake of Hazel's rounds about when waiting would,
//  and never sooner.

/** A bake's landing in live play: the seconds from 13:30, with her
 *  stations empty, and the loaves her crate holds from then. */
interface Landing {
    seconds: number;
    loaves: number;
}

/** Seconds a round from empty soil may land past live play's. */
const roundMarginSeconds = 5;

/** The hour every case starts at, her afternoon's work under way. */
const startHour = 13.5;

//  Measured in live play stepped 0.1 s at a time, to 0.1 s.
// ponytail: recorded rather than stepped here, since a minute and a half of
// test time goes to each farm's live rounds; midBakeReturn.test.tsx steps
// the same two first rounds live beside their return, so a live pace that
// moves fails there.
it.for([
    {
        name: "on the home plot",
        isMeadowOpen: false,
        firstRound: [{ seconds: 126.2, loaves: 7 }],
        later: [
            { seconds: 204.8, loaves: 14 },
            { seconds: 253.6, loaves: 15 },
            { seconds: 294.7, loaves: 22 },
        ],
    },
    {
        name: "on the home plot and the meadow",
        isMeadowOpen: true,
        firstRound: [
            { seconds: 128.4, loaves: 7 },
            { seconds: 209.6, loaves: 14 },
            { seconds: 258.3, loaves: 15 },
        ],
        later: [],
    },
] satisfies {
    name: string;
    isMeadowOpen: boolean;
    firstRound: Landing[];
    later: Landing[];
}[])(
    "lands each bake of Hazel's first round $name within 5 s of live play, and no bake sooner",
    { timeout: 120_000 },
    async ({ isMeadowOpen, firstRound, later }, { scene }) => {
        const yard = await openHiredFarm(scene);
        if (isMeadowOpen) await writePatchOpen(yard, meadowPosition);
        const authority = requireAuthority(yard.farm.world);
        //  Her scene opens with the home plot tilled.
        setTrait(authority, yard.plot, PlotTrait, {
            state: "stubble",
            planted: 0,
        });
        setTimeOfDay(authority, startHour);
        stepSeconds(yard.farm, 0.05);
        const there = await travel(
            scene,
            yard,
            onRoad(FarmMap.Farm, FarmMap.Village),
        );
        const { world } = there.farm;
        const hourSeconds = readHoursSeconds(there, 1);
        /** The loaves in her crate once the farm has been away `seconds`. */
        const settleAt = (seconds: number) => {
            setTimeOfDay(
                requireAuthority(world),
                startHour + seconds / hourSeconds,
            );
            leaveEarlier(
                there,
                FarmMap.Farm,
                seconds - readFarmAwaySeconds(there),
            );
            settleFarmNow(there);
            return readKeptCrate(there);
        };

        //  In order of time, since a settle never goes back.
        const checks = [
            ...[...firstRound, ...later].map(({ seconds }, index, all) => ({
                seconds: seconds - 0.1,
                most: all[index - 1]?.loaves ?? 0,
                least: 0,
            })),
            ...firstRound.map(({ seconds, loaves }) => ({
                seconds: seconds + roundMarginSeconds,
                most: Infinity,
                least: loaves,
            })),
        ].sort((left, right) => left.seconds - right.seconds);
        for (const { seconds, most, least } of checks) {
            const loaves = settleAt(seconds);
            expect(loaves, `at ${seconds} s`).toBeLessThanOrEqual(most);
            expect(loaves, `at ${seconds} s`).toBeGreaterThanOrEqual(least);
        }
        await there.farm.unmount();
    },
);
