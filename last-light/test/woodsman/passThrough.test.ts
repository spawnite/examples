// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { keeperCrouchDirections } from "../../src/woodsman/forestAvatars";
import {
    gaitCases,
    measurePassThrough,
    type PassThroughRead,
} from "./passThrough";
import {
    findMissingReads,
    findRatchetFaults,
    findUnlistedNoticeable,
    formatReads,
    writeBaseline,
} from "./passThroughBaseline";

//  How far the keeper's arms and his held gun pass into his body, his pack
//  and his lantern over every gait and carry, read off the drawn meshes:
//  each gait's loop at the keys' 30 frames a second and his two idles at
//  5, the idles' whole loops and 60 a second in
//  `passThrough.extended.test.ts`. It reports every row and fails on a
//  read that moves 0.5 cm off `passThrough.baseline.json`, and on a pass
//  a player would notice that the baseline names no issue for.
//  Its limits: the lantern hangs plumb under its hook, where a page swings
//  it up to 20 degrees; the pack rides with no sway; and the coat's skirt
//  past a hand is read only along a level line out from his middle.
//  PASS_THROUGH_BASELINE=write writes these rates' figures from the run.

const isIdle = ({ clip }: { clip: string }) =>
    clip === "idle" || clip === "crouch-idle";
const rates = [
    { rate: 30, cases: gaitCases.filter((each) => !isIdle(each)) },
    { rate: 5, cases: gaitCases.filter(isIdle) },
];
const reads = new Map<number, PassThroughRead[]>();
beforeAll(async () => {
    for (const { rate, cases } of rates) {
        const read = await measurePassThrough({
            cases,
            frameSeconds: 1 / rate,
        });
        reads.set(rate, read);
        console.info(formatReads(read));
    }
    if (process.env["PASS_THROUGH_BASELINE"] === "write")
        writeBaseline(
            new Map(
                rates.map(({ rate, cases }) => [
                    rate,
                    { reads: reads.get(rate)!, cases },
                ]),
            ),
        );
    //  Its two rates took 504 and 664 s on a loaded machine, 24 CPUs at a
    //  load of 65 to 106, and ran past a 600 s limit twice.
}, 1_800_000);

describe("the keeper's arms against his body, pack and lantern", () => {
    for (const { rate, cases } of rates)
        it(`reads every part of every gait and carry against every target at ${rate} a second`, () => {
            expect(cases.length).toBeGreaterThan(0);
            expect(findMissingReads(reads.get(rate)!, cases)).toEqual([]);
        });

    it("reads every crouch direction the keeper registers at 30 a second", () => {
        //  From the registration, not from the measured cases, so a
        //  direction the cases miss fails here.
        const read = new Set(reads.get(30)!.map(({ clip }) => clip));
        const missing = Object.keys(keeperCrouchDirections).filter(
            (clip) => !read.has(clip),
        );
        expect(missing).toEqual([]);
    });

    for (const { rate } of rates)
        it(`moves no read at ${rate} a second more than 0.5 cm off its recorded figure`, () => {
            expect(findRatchetFaults(reads.get(rate)!, rate)).toEqual([]);
        });

    for (const { rate } of rates)
        it(`names an issue for each pass a player would notice at ${rate} a second`, () => {
            expect(findUnlistedNoticeable(reads.get(rate)!, rate)).toEqual([]);
        });
});
