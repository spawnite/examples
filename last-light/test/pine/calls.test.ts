// @vitest-environment node
import { describe, expect, it } from "vitest";
import { pineBossStrike, pineKneel } from "../../src/pine/bossRules";
import {
    bossCall,
    createHeardPine,
    kneelDip,
    kneelGapCall,
    PineCallCue,
    pineCallSeconds,
    readKneelDipShare,
    readKneelDropSeconds,
    readShownCall,
    readStagePips,
    StagePip,
    stepPineCalls,
    stoppedCall,
    windUpCall,
    type SeenPine,
} from "../../src/pine/calls";
import { wardenZoneData } from "../../src/weapons/wardenZones";

const standing: SeenPine = {
    isNear: true,
    isWave: true,
    wave: 1,
    waves: 5,
    wavesDone: 0,
    hasBoss: false,
    kneels: 0,
    kneelEndsAtSeconds: -1,
    blowAtSeconds: -1,
    isFreshRing: false,
};

/** The Pine's event a page first sees in its gather, rung a moment ago. */
const rung: SeenPine = {
    ...standing,
    isWave: false,
    wave: 0,
    isFreshRing: true,
};

describe("the Pine's calls", () => {
    it("rings the Pine's bell once as its siege is called, to a page near it", () => {
        const heard = createHeardPine();
        stepPineCalls(heard, null, 0, false);
        expect(stepPineCalls(heard, rung, 1, false).cues).toEqual([
            PineCallCue.Ring,
        ]);
        expect(stepPineCalls(heard, rung, 2, false).cues).toEqual([]);
        const far = createHeardPine();
        stepPineCalls(far, null, 0, false);
        expect(
            stepPineCalls(far, { ...rung, isNear: false }, 1, false).cues,
        ).toEqual([]);
    });

    it("rings nothing for a siege called before the page heard it", () => {
        const joined = createHeardPine();
        expect(stepPineCalls(joined, rung, 0, true).cues).toEqual([]);
        expect(stepPineCalls(joined, rung, 1, false).cues).toEqual([]);
        const late = createHeardPine();
        stepPineCalls(late, null, 0, false);
        expect(
            stepPineCalls(late, { ...rung, isFreshRing: false }, 1, false).cues,
        ).toEqual([]);
    });

    it("strikes the bell and names each stage as it opens, once", () => {
        const heard = createHeardPine();
        stepPineCalls(heard, { ...standing, isWave: false, wave: 0 }, 0, false);
        const first = stepPineCalls(heard, standing, 1, false);
        expect(first.cues).toEqual([PineCallCue.Bell]);
        expect(first.call?.title).toBe("Wave 1 of 3");
        expect(stepPineCalls(heard, standing, 2, false).call).toBeNull();
        const second = stepPineCalls(heard, { ...standing, wave: 2 }, 3, false);
        expect(second.call?.title).toBe("Wave 2 of 3");
        expect(second.call?.line).not.toBe("");
    });

    it("names the last round's waves as they open", () => {
        const heard = createHeardPine();
        const gap = { ...standing, wave: 3, wavesDone: 3, isWave: false };
        stepPineCalls(heard, gap, 0, false);
        const first = stepPineCalls(
            heard,
            { ...gap, isWave: true, wave: 4 },
            1,
            false,
        );
        expect(first.cues).toEqual([PineCallCue.Bell]);
        expect(first.call?.title).toBe("Last round, wave 1 of 2");
        expect(first.call?.line).not.toBe("");
        stepPineCalls(heard, { ...gap, wave: 4 }, 2, false);
        const second = stepPineCalls(
            heard,
            { ...gap, isWave: true, wave: 5 },
            3,
            false,
        );
        expect(second.call?.title).toBe("Last round, wave 2 of 2");
    });

    it("names each wind-up, a strike stopped short of its blow, and not a strike that lands", () => {
        const heard = createHeardPine();
        const boss = {
            ...standing,
            wave: 4,
            wavesDone: 3,
            hasBoss: true,
        };
        stepPineCalls(heard, boss, 100, false);
        const winding = { ...boss, blowAtSeconds: 103 };
        expect(stepPineCalls(heard, winding, 100.1, false).call).toBe(
            windUpCall,
        );
        //  Once a wind-up, however many frames it lasts.
        expect(stepPineCalls(heard, winding, 101, false).call).toBeNull();
        expect(stepPineCalls(heard, boss, 102, false).call).toBe(stoppedCall);
        //  The next one lands: no line as its blow clock ends after it.
        const next = { ...boss, blowAtSeconds: 115 };
        expect(stepPineCalls(heard, next, 112, false).call).toBe(windUpCall);
        expect(stepPineCalls(heard, next, 115.2, false).call).toBeNull();
        expect(stepPineCalls(heard, boss, 115.6, false).call).toBeNull();
    });

    it("offers the kneel as the gap before the last wave opens, and no other gap", () => {
        const heard = createHeardPine();
        const boss = { ...standing, wavesDone: 3, hasBoss: true };
        stepPineCalls(heard, { ...boss, wave: 3 }, 0, false);
        //  The gap after the Warden's rise offers none.
        expect(
            stepPineCalls(heard, { ...boss, wave: 3, isWave: false }, 1, false)
                .call,
        ).toBeNull();
        stepPineCalls(heard, { ...boss, wave: 4 }, 2, false);
        expect(
            stepPineCalls(heard, { ...boss, wave: 4, isWave: false }, 3, false)
                .call,
        ).toBe(kneelGapCall);
    });

    it("announces the Warden's rise as the last round starts", () => {
        const heard = createHeardPine();
        stepPineCalls(heard, { ...standing, wave: 3, wavesDone: 2 }, 0, false);
        const { call, cues } = stepPineCalls(
            heard,
            { ...standing, wave: 3, wavesDone: 3, isWave: false },
            1,
            false,
        );
        expect(call).toBe(bossCall);
        expect(cues).toEqual([]);
    });

    it("sounds the drop and names the kneel's call as the knee meets the ground, then the rise", () => {
        const heard = createHeardPine();
        const boss = { ...standing, wavesDone: 3, hasBoss: true };
        stepPineCalls(heard, boss, 100, false);
        const kneeling = {
            ...boss,
            kneels: 1,
            kneelEndsAtSeconds: 100 + pineKneel.seconds,
        };
        //  The kneel starts at 100; nothing before the drop, which it
        //  schedules.
        expect(stepPineCalls(heard, kneeling, 100, false)).toEqual({
            cues: [],
            call: null,
        });
        const dropAt = 100 + readKneelDropSeconds();
        expect(heard.dropAtSeconds).toBeCloseTo(dropAt);
        expect(
            stepPineCalls(heard, kneeling, dropAt - 0.01, false).cues,
        ).toEqual([]);
        const drop = stepPineCalls(heard, kneeling, dropAt + 0.01, false);
        expect(drop.cues).toEqual([PineCallCue.Drop]);
        expect(drop.call?.title).toBe(
            "The Warden kneels through the last wave",
        );
        expect(drop.call?.line).toBe("");
        expect(stepPineCalls(heard, kneeling, dropAt + 1, false).cues).toEqual(
            [],
        );
        const rise = stepPineCalls(
            heard,
            { ...kneeling, kneelEndsAtSeconds: -1 },
            101 + pineKneel.seconds,
            false,
        );
        expect(rise.call?.title).toBe("The Warden rises");

        const secondKneel = {
            ...boss,
            kneels: 2,
            kneelEndsAtSeconds: 200 + pineKneel.seconds,
        };
        stepPineCalls(heard, secondKneel, 200, false);
        const second = stepPineCalls(
            heard,
            secondKneel,
            200 + readKneelDropSeconds() + 0.01,
            false,
        );
        expect(second.call?.title).toBe(
            "The Warden kneels through the last wave",
        );
    });

    it("drops the knee at four fifths of the kneel clip's own length", () => {
        const clip = wardenZoneData.timelines.kneel.at(-1)?.[0] ?? 0;
        expect(clip).toBeGreaterThan(0);
        expect(readKneelDropSeconds()).toBeCloseTo(0.8 * clip);
    });

    it("announces nothing a page joins into, nor away from the dark, nor a drop it reaches late", () => {
        const heard = createHeardPine();
        expect(stepPineCalls(heard, standing, 0, true).call).toBeNull();
        expect(
            stepPineCalls(
                heard,
                { ...standing, wave: 2, isNear: false },
                1,
                false,
            ).call,
        ).toBeNull();
        const late = createHeardPine();
        const boss = { ...standing, wavesDone: 3, hasBoss: true };
        stepPineCalls(late, boss, 100, false);
        const kneeling = {
            ...boss,
            kneels: 1,
            kneelEndsAtSeconds: 100 + pineKneel.seconds,
        };
        stepPineCalls(late, kneeling, 100, false);
        expect(late.dropAtSeconds).toBeCloseTo(100 + readKneelDropSeconds());
        expect(
            stepPineCalls(late, kneeling, 100 + pineCallSeconds + 1, false)
                .cues,
        ).toEqual([]);
        expect(late.dropAtSeconds).toBe(-1);
    });

    it("drops no knee for a Warden that left the page's view before it landed", () => {
        const heard = createHeardPine();
        const boss = { ...standing, wavesDone: 3, hasBoss: true };
        stepPineCalls(heard, boss, 100, false);
        const kneeling = {
            ...boss,
            kneels: 1,
            kneelEndsAtSeconds: 100 + pineKneel.seconds,
        };
        stepPineCalls(heard, kneeling, 100, false);
        stepPineCalls(heard, { ...kneeling, hasBoss: false }, 100.2, false);
        const back = stepPineCalls(
            heard,
            kneeling,
            100 + readKneelDropSeconds() + 0.01,
            false,
        );
        expect(back.cues).toEqual([]);
        expect(back.call).toBeNull();
    });

    it("names no rise for a Warden that left the page's view", () => {
        const heard = createHeardPine();
        const boss = { ...standing, wavesDone: 3, hasBoss: true };
        stepPineCalls(
            heard,
            { ...boss, kneels: 1, kneelEndsAtSeconds: 115 },
            100,
            false,
        );
        const gone = stepPineCalls(
            heard,
            { ...boss, hasBoss: false, kneels: 0, kneelEndsAtSeconds: -1 },
            101,
            false,
        );
        expect(gone.call?.title).not.toBe("The Warden rises");
    });
});

describe("the kneel's dip of the fort's lights", () => {
    it("gutters to a quarter, holds, flares past full and settles in about a second", () => {
        expect(readKneelDipShare(-0.1)).toBe(1);
        expect(readKneelDipShare(kneelDip.downSeconds)).toBeCloseTo(
            kneelDip.low,
        );
        expect(readKneelDipShare(0.4)).toBeCloseTo(kneelDip.low);
        //  Low for most of a second, four frames at four a second.
        expect(readKneelDipShare(0.9)).toBeCloseTo(kneelDip.low);
        expect(readKneelDipShare(kneelDip.peakAt)).toBeCloseTo(kneelDip.peak);
        expect(readKneelDipShare(kneelDip.settleAt)).toBe(1);
        expect(kneelDip.settleAt).toBeLessThan(2);
    });
});

describe("the call shown", () => {
    const shown = { call: bossCall, atSeconds: 100 };

    it("stays its seconds on the game's clock, however long they take to draw", () => {
        expect(readShownCall(shown, 100 + pineCallSeconds - 0.1)).toEqual({
            call: bossCall,
            elapsedSeconds: expect.closeTo(pineCallSeconds - 0.1, 6),
        });
        expect(readShownCall(shown, 100 + pineCallSeconds)).toBeNull();
    });

    it("takes the wind-up's line down as the strike lands", () => {
        const shown = { call: windUpCall, atSeconds: 100 };
        const lands = 100 + pineBossStrike.windUpSeconds;
        expect(readShownCall(shown, lands - 0.1)?.call).toBe(windUpCall);
        expect(readShownCall(shown, lands)).toBeNull();
    });

    it("shows nothing with no call", () => {
        expect(readShownCall({ call: null, atSeconds: 100 }, 101)).toBeNull();
    });
});

describe("the stage pips", () => {
    it("fill each stage cleared, light the one that runs and leave the rest hollow", () => {
        expect(
            readStagePips({ isWave: false, wave: 0, isFinal: false }),
        ).toEqual([StagePip.Next, StagePip.Next, StagePip.Next]);
        expect(
            readStagePips({ isWave: true, wave: 2, isFinal: false }),
        ).toEqual([StagePip.Done, StagePip.Running, StagePip.Next]);
        //  Between two stages, the one just cleared is done.
        expect(
            readStagePips({ isWave: false, wave: 2, isFinal: false }),
        ).toEqual([StagePip.Done, StagePip.Done, StagePip.Next]);
        expect(readStagePips({ isWave: true, wave: 3, isFinal: true })).toEqual(
            [StagePip.Done, StagePip.Done, StagePip.Done],
        );
    });
});
