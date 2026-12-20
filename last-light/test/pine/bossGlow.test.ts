import { describe, expect, it } from "vitest";
import {
    bossLightTimes,
    createKneelSeen,
    followKneel,
    kneelEmbers,
    kneelPool,
    measureBossLight,
    measureKneelEmbers,
    measureRisingEmbers,
    measureWindUpLight,
    readWindUpShare,
    windUpGlow,
} from "../../src/pine/bossGlow";
import { pineKneel } from "../../src/pine/bossRules";

//  The Pine's boss's ground glow over its kneel: whole while it stands,
//  out while it kneels, with one burst as it kneels and one as it rises.

describe("the boss's light over its kneel", () => {
    it("burns whole while it stands", () => {
        expect(measureBossLight(-1, Infinity)).toEqual({
            heat: 1,
            ground: 1,
            size: 1,
            burst: 0,
        });
    });

    it("bursts as the kneel starts, then holds out through it", () => {
        expect(measureBossLight(0.05, Infinity).burst).toBeGreaterThan(0.9);
        expect(measureBossLight(5, Infinity)).toEqual({
            heat: 0,
            ground: kneelPool.light,
            size: kneelPool.size,
            burst: 0,
        });
    });

    it("bursts again as it rises, and comes back from collapsed to whole", () => {
        const { riseSeconds, burstSeconds } = bossLightTimes;
        expect(measureBossLight(-1, 0.05).burst).toBeGreaterThan(0.9);
        expect(measureBossLight(-1, burstSeconds).burst).toBe(0);
        expect(measureBossLight(-1, 0).heat).toBe(0);
        const rising = measureBossLight(-1, riseSeconds / 2).heat;
        expect(rising).toBeGreaterThan(0.2);
        expect(rising).toBeLessThan(0.8);
        expect(measureBossLight(-1, riseSeconds).heat).toBe(1);
    });

    it("starts the kneel from the seconds its trait has left, and holds out while it still kneels", () => {
        const never = () => {
            throw new Error("no rise while it kneels");
        };
        const seen = createKneelSeen();
        expect(
            followKneel(seen, 100, () => pineKneel.seconds - 2, never),
        ).toEqual({
            sinceKneel: 2,
            sinceRise: Infinity,
        });
        //  Its time has run out on the page, and the room has not cleared it.
        expect(
            measureBossLight(
                followKneel(seen, 100, () => 0, never).sinceKneel,
                Infinity,
            ).heat,
        ).toBe(0);
    });

    it("rises from the kneel's end on the boss's timeline, whenever a frame comes", () => {
        const seen = createKneelSeen();
        followKneel(
            seen,
            130,
            () => 3,
            () => 0,
        );
        //  A late first frame after the end cleared shows a rise 2 s in,
        //  its burst already spent.
        const late = followKneel(
            seen,
            -1,
            () => 0,
            (end) => (end === 130 ? 2 : -1),
        );
        expect(late).toEqual({ sinceKneel: -1, sinceRise: 2 });
        expect(measureBossLight(late.sinceKneel, late.sinceRise).burst).toBe(0);
        //  A page that joins after the rise never saw a kneel.
        expect(
            followKneel(
                createKneelSeen(),
                -1,
                () => 0,
                () => 0,
            ).sinceRise,
        ).toBe(Infinity);
    });
});

describe("the boss's light over a strike's wind-up", () => {
    it.each([
        ["before it starts", 103.5, 0],
        ["as it starts", 103, 0],
        ["halfway", 101.5, 0.5],
        ["as the blow lands", 100, 0],
        ["once it has landed", 99, 0],
        ["with none running", -1, 0],
    ])("reads the share gone %s", (_, blowAtSeconds, share) => {
        expect(readWindUpShare(blowAtSeconds, 100, 3)).toBeCloseTo(share);
    });

    it("swells from its standing light to its whole as the blow nears", () => {
        const standing = measureBossLight(-1, Infinity);
        expect(measureWindUpLight(standing, 0)).toBe(standing);
        const half = measureWindUpLight(standing, 0.5);
        const whole = measureWindUpLight(standing, 1);
        expect(half.size).toBeGreaterThan(standing.size);
        expect(half.size).toBeLessThan(whole.size);
        expect(whole.size).toBeCloseTo(windUpGlow.size);
        expect(whole.ground).toBeCloseTo(windUpGlow.light);
        //  Its embers and its bursts are the kneel's alone.
        expect(whole.heat).toBe(standing.heat);
        expect(whole.burst).toBe(standing.burst);
    });
});

it("rises from the moment the room clears a kneel before its end", () => {
    const seen = createKneelSeen();
    followKneel(
        seen,
        130,
        () => 6,
        () => 0,
    );
    //  Cleared at 124: the rise reads from there, not from 130.
    const clock = { now: 124 };
    const until = (end: number) => Math.max(end - clock.now, 0);
    const since = (end: number) => Math.max(clock.now - end, 0);
    expect(followKneel(seen, -1, until, since).sinceRise).toBe(0);
    clock.now = 124.5;
    expect(followKneel(seen, -1, until, since).sinceRise).toBe(0.5);
});

describe("the boss's embers over its kneel, on its trait's time", () => {
    const standing = { sinceKneel: -1, sinceRise: Infinity };
    const dullSeconds = 2;

    it("keeps its whole spark while it stands", () => {
        expect(measureKneelEmbers(standing, dullSeconds)).toBe(1);
    });

    it("flares as the kneel starts, whatever clip the body plays over it", () => {
        //  A threshold hit plays its flinch over the kneel's start: the
        //  flare reads the kneel's own seconds, not the clip's.
        const start = measureKneelEmbers(
            { sinceKneel: 0, sinceRise: Infinity },
            dullSeconds,
        );
        expect(start).toBeCloseTo(1 + kneelEmbers.burst);
    });

    it("dulls to a coal over the kneel's fall, and a page that joins later shows it settled", () => {
        const halfway = measureKneelEmbers(
            { sinceKneel: dullSeconds / 2, sinceRise: Infinity },
            dullSeconds,
        );
        expect(halfway).toBeCloseTo((1 + kneelEmbers.light) / 2);
        expect(
            measureKneelEmbers(
                { sinceKneel: 12, sinceRise: Infinity },
                dullSeconds,
            ),
        ).toBe(kneelEmbers.light);
    });

    it("flares once as it rises, on the rise's seconds, whatever clip interrupts it", () => {
        expect(
            measureKneelEmbers({ sinceKneel: -1, sinceRise: 0 }, dullSeconds),
        ).toBeCloseTo(1 + kneelEmbers.burst);
        expect(
            measureKneelEmbers(
                { sinceKneel: -1, sinceRise: kneelEmbers.riseSeconds },
                dullSeconds,
            ),
        ).toBe(1);
    });
});

describe("the embers rising off the boss", () => {
    it("rise while it stands and stop as its kneel shuts its light", () => {
        expect(measureRisingEmbers(measureBossLight(-1, Infinity), false)).toBe(
            1,
        );
        expect(
            measureRisingEmbers(
                measureBossLight(bossLightTimes.shutSeconds, Infinity),
                false,
            ),
        ).toBe(0);
        expect(measureRisingEmbers(measureBossLight(5, Infinity), false)).toBe(
            0,
        );
    });

    it("come back once its light is half back over the rise", () => {
        const { riseSeconds } = bossLightTimes;
        expect(measureRisingEmbers(measureBossLight(-1, 0.1), false)).toBe(0);
        expect(
            measureRisingEmbers(measureBossLight(-1, riseSeconds), false),
        ).toBe(1);
    });

    it("stop as it dies", () => {
        expect(measureRisingEmbers(measureBossLight(-1, Infinity), true)).toBe(
            0,
        );
    });
});
