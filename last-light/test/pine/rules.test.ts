// @vitest-environment node
import { describe, expect, it } from "vitest";
import { markWave } from "../../src/night/activity";
import { sustainedFire } from "../../src/weapons/sustainedFire";
import { WeaponId } from "../../src/weapons/arms";
import {
    BellRefusal,
    composePineWave,
    countAtRestart,
    countPine,
    gatherSeconds,
    judgeRing,
    markWindow,
    PineEnd,
    pineDeadlineSeconds,
    pineWard,
    pineHealth,
    pineOpening,
    readPineOpening,
    readStreamHealth,
    readPineStreamPace,
    readBellRest,
    readBestFire,
    readHeavyBite,
    readHeavyHealth,
    readPineFlame,
    readPineRoads,
    readRestFrom,
    readRingerWait,
    rescaleFlame,
    timedWaves,
} from "../../src/pine/rules";

const minutes = 60;

describe("the Pine's bell", () => {
    it("rests 120 min after a win, and 30 min after a loss or a call-off", () => {
        expect(readBellRest(PineEnd.Held)).toBe(120 * minutes);
        expect(readBellRest(PineEnd.Lost)).toBe(30 * minutes);
        expect(readBellRest(PineEnd.CalledOff)).toBe(30 * minutes);
        expect(readBellRest(PineEnd.Restart)).toBe(30 * minutes);
        expect(readRestFrom(PineEnd.Held, 1000)).toBe(1000 + 120 * minutes);
    });

    it("rests through a new world's first 45 min", () => {
        expect(readRestFrom(PineEnd.NewWorld, 500)).toBe(500 + 45 * minutes);
    });

    it("rings for anyone in the plaza once rested", () => {
        expect(
            judgeRing({
                nowSeconds: 100,
                restEndsAtSeconds: 100,
                ringAgainAtSeconds: {},
                account: "a",
                isInPlaza: true,
                isRunning: false,
            }),
        ).toBeNull();
    });

    it("refuses a resting bell, a running event and a ringer outside the plaza", () => {
        const ring = {
            nowSeconds: 100,
            restEndsAtSeconds: 0,
            ringAgainAtSeconds: {},
            account: "a",
            isInPlaza: true,
            isRunning: false,
        };
        expect(judgeRing({ ...ring, restEndsAtSeconds: 101 })).toBe(
            BellRefusal.Resting,
        );
        expect(judgeRing({ ...ring, isRunning: true })).toBe(
            BellRefusal.Running,
        );
        expect(judgeRing({ ...ring, isInPlaza: false })).toBe(
            BellRefusal.OutsidePlaza,
        );
    });

    it("keeps a ringer waiting 120 min in that world, whatever the outcome", () => {
        expect(readRingerWait(1000)).toBe(1000 + 120 * minutes);
        const ring = {
            nowSeconds: 1000 + 60 * minutes,
            restEndsAtSeconds: 0,
            ringAgainAtSeconds: { a: readRingerWait(1000) },
            account: "a",
            isInPlaza: true,
            isRunning: false,
        };
        expect(judgeRing(ring)).toBe(BellRefusal.RingerWaiting);
        expect(judgeRing({ ...ring, account: "b" })).toBeNull();
        expect(
            judgeRing({ ...ring, nowSeconds: 1000 + 120 * minutes }),
        ).toBeNull();
    });
});

describe("the Pine's clock", () => {
    it("gathers 8 min and gives its three stages a 15 min deadline", () => {
        expect(gatherSeconds).toBe(8 * minutes);
        expect(timedWaves).toBe(3);
        expect(pineDeadlineSeconds).toBe(15 * minutes);
    });

    it("stands its ward at 25 m, a knob from 16 to 28", () => {
        expect(pineWard.radius).toEqual({ start: 25, min: 16, max: 28 });
    });
});

describe("who the Pine counts", () => {
    it("counts a player active in this window or the one before, and nobody else", () => {
        const windows = {
            now: markWindow(0, 6),
            before: markWindow(0, 5),
            stale: markWindow(0, 4),
            never: 0,
        };
        expect(countPine(windows, 6)).toEqual(["now", "before"]);
        expect(countPine(windows, 7)).toEqual(["now"]);
    });

    it("counts at a restart against the window the record kept, so stale activity counts for nothing", () => {
        const windows = {
            ada: markWindow(0, 0),
            ben: markWindow(markWindow(0, 3), 4),
        };
        expect(countAtRestart(windows, 4)).toEqual(["ben"]);
        expect(countAtRestart(windows, 1)).toEqual(["ada"]);
        expect(countAtRestart(windows, 6)).toEqual([]);
        expect(countAtRestart(windows, -1)).toEqual([]);
    });

    it("marks windows from 0, the first wave's, in the wave mask's bits", () => {
        expect(markWindow(0, 0)).toBe(markWave(0, 1));
        expect(markWindow(0, 29)).toBe(markWave(0, 30));
        //  Past the deadline's last window it marks nothing.
        expect(markWindow(0, 30)).toBe(0);
    });
});

describe("the Pine's roads", () => {
    it("opens one road for each counted player up to all four", () => {
        expect([1, 2, 3, 4, 5, 12, 100].map(readPineRoads)).toEqual([
            1, 2, 3, 4, 4, 4, 4,
        ]);
        //  Nobody counted is read as one.
        expect(readPineRoads(0)).toBe(1);
    });
});

describe("a Pine wave", () => {
    it("uses six commons with nobody counted and caps a large stage at 150 commons", () => {
        expect(composePineWave(1, 0)).toEqual({
            commons: 6,
            biters: 2,
            runners: 0,
            throwers: 0,
            heavies: 0,
        });
        expect(composePineWave(3, 100)).toEqual({
            commons: 150,
            biters: 5,
            runners: 16,
            throwers: 12,
            heavies: 8,
        });
    });

    it("tops a stage's commons at the knob, never under the least", () => {
        expect(composePineWave(2, 100, 24).commons).toBe(24);
        expect(composePineWave(2, 4, 24).commons).toBe(18);
        expect(composePineWave(2, 100, 2).commons).toBe(6);
    });

    it("paces crowds past the home stream's eight-player range", () => {
        const cadence = (count: number) => {
            const wave = composePineWave(2, count);
            return readPineStreamPace(
                2,
                wave.commons +
                    wave.biters +
                    wave.runners +
                    wave.throwers +
                    wave.heavies,
            ).cadenceSeconds;
        };
        expect(cadence(1)).toBeGreaterThan(cadence(13));
        expect(cadence(13)).toBeGreaterThan(cadence(50));
        expect(cadence(50)).toBeGreaterThan(cadence(100));
    });

    it("opens each stage with one for each four counted by default, from 2 up to 8", () => {
        expect(pineOpening.perPlayers.start).toBe(4);
        expect(pineOpening.most.start).toBe(8);
        expect(readPineOpening(1)).toBe(2);
        expect(readPineOpening(8)).toBe(2);
        expect(readPineOpening(10)).toBe(3);
        expect(readPineOpening(40)).toBe(8);
        expect(readPineOpening(100)).toBe(8);
        //  The knob at 0 opens with two whatever the crowd.
        for (const counted of [1, 4, 40, 100])
            expect(readPineOpening(counted, 0)).toBe(2);
        expect(readPineStreamPace(2, 40).opening).toBe(2);
    });

    it("opens a stage with no more than its hunters, and paces the rest", () => {
        //  Six commons and five flame-biters with an opening of 16 asked.
        const pace = readPineStreamPace(1, 11, 16, 6);
        expect(pace.opening).toBe(6);
        expect(pace.cadenceSeconds).toBeCloseTo(140 / 5);
    });

    it("scales the opening to one for each four counted up to a top of 16", () => {
        expect(readPineOpening(1, 4, 16)).toBe(2);
        expect(readPineOpening(8, 4, 16)).toBe(2);
        expect(readPineOpening(10, 4, 16)).toBe(3);
        expect(readPineOpening(40, 4, 16)).toBe(10);
        expect(readPineOpening(64, 4, 16)).toBe(16);
        expect(readPineOpening(100, 4, 16)).toBe(16);
        //  Its top, the second knob.
        expect(readPineOpening(40, 4, 8)).toBe(8);
        expect(readPineOpening(100, 4, 8)).toBe(8);
        expect(readPineOpening(10, 4, 8)).toBe(3);
    });

    it("keeps the tier's health for a stream common by default, and sizes it by the crowd's fire over the roads with the knob", () => {
        const rifle = sustainedFire[WeaponId.Rifle].slow;
        expect(readStreamHealth(Array(100).fill(rifle), 4)).toBe(
            pineHealth.common,
        );
        expect(readStreamHealth(Array(100).fill(rifle), 4, 3)).toBeCloseTo(
            (3 * 100 * rifle) / 4,
        );
        //  Never under the tier's.
        expect(readStreamHealth([1], 1, 3)).toBe(pineHealth.common);
    });

    it("spreads a stage's rest after its opening over the same seconds", () => {
        const two = readPineStreamPace(1, 42, 2);
        const ten = readPineStreamPace(1, 42, 10);
        expect(ten.opening).toBe(10);
        expect(two.cadenceSeconds * 40).toBeCloseTo(140);
        expect(ten.cadenceSeconds * 32).toBeCloseTo(140);
    });

    it("sizes a heavy at 16 s of the summed best fire over the roads, at least 180", () => {
        const revolver = sustainedFire[WeaponId.Revolver].slow;
        const rifle = sustainedFire[WeaponId.Rifle].slow;
        expect(readHeavyHealth([revolver], 1)).toBe(180);
        expect(readHeavyHealth([rifle], 1)).toBeCloseTo(16 * rifle);
        expect(readHeavyHealth(Array(10).fill(rifle), 2)).toBeCloseTo(
            (16 * 10 * rifle) / 2,
        );
        expect(readHeavyHealth(Array(100).fill(rifle), 4)).toBeCloseTo(
            (16 * 100 * rifle) / 4,
        );
    });

    it("reads a player's best gun on the slow hand, and nothing for no weapon in the table", () => {
        expect(
            readBestFire([WeaponId.Revolver, WeaponId.Rifle, "hatchet"]),
        ).toBe(sustainedFire[WeaponId.Rifle].slow);
        expect(readBestFire(["hatchet"])).toBe(0);
    });
});

describe("the Pine's flame", () => {
    it("is 100 x (1 + 0.25 (N - 1))", () => {
        expect([1, 10, 100].map(readPineFlame)).toEqual([100, 325, 2575]);
        //  Nobody counted keeps the formula's own answer.
        expect(readPineFlame(0)).toBe(75);
    });

    it("keeps its fraction at a recount", () => {
        expect(rescaleFlame(50, 100, 325)).toBeCloseTo(162.5);
        expect(rescaleFlame(50, 100, 100)).toBe(50);
    });

    it("loses 1% of the full flame over the roads to a heavy's blow", () => {
        expect(readHeavyBite(100, 1)).toBeCloseTo(1);
        expect(readHeavyBite(325, 2)).toBeCloseTo(1.625);
        expect(readHeavyBite(2575, 4)).toBeCloseTo(6.4375);
    });
});
