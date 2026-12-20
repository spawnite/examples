// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Material } from "../../src/gathering/kinds";
import {
    difficultyOrder,
    difficultySteps,
    isDifficultyOpen,
    NightDifficulty,
    readHeldDifficulties,
} from "../../src/night/difficulty";
import { composeNight, readNightPot } from "../../src/night/table";
import { cycleSeconds, readNextNightfallSeconds } from "../../src/night/clock";
import {
    readFirstPick,
    readPickedCall,
    type BellGroup,
} from "../../src/night/ringing";
import {
    readKeptStake,
    readRestDim,
    readStakeBack,
    restFlameShare,
} from "../../src/night/rest";
import { Spark } from "../../src/lantern/sparks";
import { readRiseCost } from "../../src/gathering/resources";
import { BoostStep } from "../../src/night/boost";

//  The bell's three difficulties, the day's one hold, a rise or a replay, and
//  what a lost night keeps of its stake: the pure rules a ring reads.

/** A group as the bell reads it, at `level`, holding nothing harder. */
const group = (level: number, fields: Partial<BellGroup> = {}): BellGroup => ({
    level: level as BellGroup["level"],
    sparks: [],
    heldDifficulties: {},
    riseHeldAtSeconds: -1,
    replayHeldAtSeconds: -1,
    ...fields,
});

const now = 1_800_000_000;

describe("a difficulty's step", () => {
    it("grows each wave's hunters, runners and flame-biters by 1.25 on hard and 1.5 on extreme, rounded up, and keeps the elites and the health", () => {
        const standard = composeNight(4, 1);
        const hard = composeNight(4, 1, NightDifficulty.Hard);
        const extreme = composeNight(4, 1, NightDifficulty.Extreme);
        expect(difficultySteps).toEqual({
            [NightDifficulty.Standard]: 1,
            [NightDifficulty.Hard]: 1.25,
            [NightDifficulty.Extreme]: 1.5,
        });
        standard.waves.forEach((wave, index) => {
            for (const [plan, step] of [
                [hard, 1.25],
                [extreme, 1.5],
            ] as const) {
                expect(plan.waves[index]).toEqual({
                    shades: Math.ceil(wave.shades * step),
                    runners: Math.ceil(wave.runners * step),
                    flameBiters: Math.ceil(wave.flameBiters * step),
                    casters: wave.casters,
                    breakers: wave.breakers,
                });
            }
        });
        //  More bodies inside the same caps, never a tougher one.
        expect(hard.aliveCap).toBe(standard.aliveCap);
        expect(hard.eliteCap).toBe(standard.eliteCap);
        expect(composeNight(4, 1, NightDifficulty.Standard)).toEqual(standard);
    });

    it("pays a held night an authored pot for each night and difficulty", () => {
        //  Literals: the pots the nights paid by their kills before the
        //  stream, the design's reference pots.
        for (const [level, pots] of [
            [2, [34, 46, 54]],
            [4, [45, 63, 69]],
        ] as const)
            expect(
                [
                    NightDifficulty.Standard,
                    NightDifficulty.Hard,
                    NightDifficulty.Extreme,
                ].map((difficulty) => readNightPot(level, difficulty)),
            ).toEqual(pots);
        for (const level of [3, 5, 6, 7, 8, 9, 10, 11, 12]) {
            const standard = readNightPot(level, NightDifficulty.Standard);
            const hard = readNightPot(level, NightDifficulty.Hard);
            const extreme = readNightPot(level, NightDifficulty.Extreme);
            expect(standard).toBeGreaterThan(
                readNightPot(level - 1, NightDifficulty.Standard),
            );
            expect(hard).toBeGreaterThan(standard);
            expect(extreme).toBeGreaterThan(hard);
        }
    });
});

describe("which difficulty is open", () => {
    /** Those open on the night of `of`'s own level. */
    const readOpenDifficulties = (of: BellGroup) =>
        difficultyOrder.filter((each) => isDifficultyOpen(of, of.level, each));

    it("refuses hard on a night never held, and opens it once the night is held at standard", () => {
        //  A level-1 group has held no night.
        expect(isDifficultyOpen(group(1), 1, NightDifficulty.Hard)).toBe(false);
        expect(readOpenDifficulties(group(1))).toEqual([
            NightDifficulty.Standard,
        ]);
        //  Its rise to 2 held the night to 2 at standard.
        expect(isDifficultyOpen(group(2), 2, NightDifficulty.Hard)).toBe(true);
        expect(readOpenDifficulties(group(2))).toEqual([
            NightDifficulty.Standard,
            NightDifficulty.Hard,
        ]);
    });

    it("opens extreme on a night once it is held at hard, and only on that night", () => {
        expect(isDifficultyOpen(group(4), 4, NightDifficulty.Extreme)).toBe(
            false,
        );
        const held = readHeldDifficulties(group(4), 4, NightDifficulty.Hard);
        expect(held).toEqual({ 4: NightDifficulty.Hard });
        const afterHard = group(4, { heldDifficulties: held });
        expect(readOpenDifficulties(afterHard)).toEqual([
            NightDifficulty.Standard,
            NightDifficulty.Hard,
            NightDifficulty.Extreme,
        ]);
        //  A new level's night starts at standard again.
        expect(readOpenDifficulties({ ...afterHard, level: 5 })).toEqual([
            NightDifficulty.Standard,
            NightDifficulty.Hard,
        ]);
        //  A hold at standard never lowers what was held.
        expect(
            readHeldDifficulties(afterHard, 4, NightDifficulty.Standard),
        ).toEqual({ 4: NightDifficulty.Hard });
    });
});

describe("what a pick calls", () => {
    const rise = {
        isRise: true,
        difficulty: NightDifficulty.Standard,
        boost: BoostStep.None,
    };
    const replay = (difficulty = NightDifficulty.Standard) => ({
        isRise: false,
        difficulty,
        boost: BoostStep.None,
    });

    it("calls the rise with its stake and its spark, whatever anyone holds", () => {
        expect(
            readPickedCall(group(3, { sparks: [Spark.BandOne] }), rise, now),
        ).toEqual({
            call: {
                isRising: true,
                level: 4,
                stake: readRiseCost(4),
                spark: Spark.BandOne,
                difficulty: NightDifficulty.Standard,
            },
        });
    });

    it.each([
        [
            "a rise with no spark where it takes one",
            group(3),
            rise,
            { refusal: "no-spark" },
        ],
        ["a rise at the top", group(12), rise, { refusal: "at-top" }],
        [
            "a harder rise",
            group(4),
            {
                isRise: true,
                difficulty: NightDifficulty.Hard,
                boost: BoostStep.None,
            },
            { refusal: "not-open" },
        ],
        ["a replay at level 1", group(1), replay(), { refusal: "not-open" }],
        [
            "a replay no hold opened",
            group(4),
            replay(NightDifficulty.Extreme),
            { refusal: "not-open" },
        ],
        [
            "a rise held within the day",
            group(4, { riseHeldAtSeconds: now - 60 }),
            rise,
            {
                refusal: "already-rung",
                freeAtSeconds: readNextNightfallSeconds(now - 60),
            },
        ],
        [
            "a replay held within the day",
            group(4, { replayHeldAtSeconds: now - 60 }),
            replay(NightDifficulty.Hard),
            {
                refusal: "already-rung",
                freeAtSeconds: readNextNightfallSeconds(now - 60),
            },
        ],
    ] as const)("refuses %s", (_case, held, pick, refusal) => {
        expect(readPickedCall(held, pick, now)).toEqual(refusal);
    });

    it("calls a replay at the group's level, staking nothing, at a difficulty its holds opened", () => {
        expect(
            readPickedCall(group(4), replay(NightDifficulty.Hard), now),
        ).toEqual({
            call: {
                isRising: false,
                level: 4,
                stake: {},
                spark: null,
                difficulty: NightDifficulty.Hard,
            },
        });
    });

    it("calls the rises up to level 3 with no wait, and waits the night to level 4 for nightfall", () => {
        const held = {
            riseHeldAtSeconds: now - 60,
            replayHeldAtSeconds: now - 60,
        };
        expect(readPickedCall(group(1, held), rise, now)).toHaveProperty(
            "call",
        );
        expect(readPickedCall(group(2, held), rise, now)).toHaveProperty(
            "call",
        );
        expect(readPickedCall(group(3, held), rise, now)).toEqual({
            refusal: "already-rung",
            freeAtSeconds: readNextNightfallSeconds(now - 60),
        });
        //  At nightfall the day's hold no longer refuses it; the rise to 4
        //  still asks for its spark.
        expect(
            readPickedCall(
                group(3, held),
                rise,
                readNextNightfallSeconds(now - 60),
            ),
        ).toEqual({ refusal: "no-spark" });
    });

    it("holds one night a nightfall from level 4, a rise or a replay, either spending it", () => {
        const freeAt = readNextNightfallSeconds(now - 60);
        const refused = () => ({
            refusal: "already-rung",
            freeAtSeconds: freeAt,
        });
        //  A rise held: the replay waits too, and the reverse.
        const afterRise = group(4, { riseHeldAtSeconds: now - 60 });
        expect(readPickedCall(afterRise, replay(), now)).toEqual(refused());
        const afterReplay = group(4, { replayHeldAtSeconds: now - 60 });
        expect(readPickedCall(afterReplay, rise, now)).toEqual(refused());
        expect(readPickedCall(afterReplay, replay(), now)).toEqual(refused());
        //  The latest hold counts, an older one past its nightfall none.
        const both = group(4, {
            riseHeldAtSeconds: now - cycleSeconds,
            replayHeldAtSeconds: now - 60,
        });
        expect(readPickedCall(both, rise, now)).toEqual(refused());
        //  A replay of level 3 counts against the night to level 4.
        const freeReplay = group(3, { replayHeldAtSeconds: now - 60 });
        expect(readPickedCall(freeReplay, rise, now)).toEqual(refused());
        //  Both come free at the nightfall.
        expect(readPickedCall(afterRise, replay(), freeAt)).toHaveProperty(
            "call",
        );
        expect(readPickedCall(both, rise, freeAt)).toHaveProperty("call");
    });

    it("holds one replay a nightfall below level 4, whatever the rises, since a replay stakes nothing", () => {
        const freeAt = readNextNightfallSeconds(now - 60);
        const standard = replay(NightDifficulty.Standard);
        for (const level of [2, 3]) {
            //  A rise just held leaves the replay free.
            const afterRise = group(level, { riseHeldAtSeconds: now - 60 });
            expect(readPickedCall(afterRise, standard, now)).toHaveProperty(
                "call",
            );
            //  A replay held waits the next for nightfall, and leaves the
            //  rise free.
            const afterReplay = group(level, {
                riseHeldAtSeconds: now - 30,
                replayHeldAtSeconds: now - 60,
            });
            expect(readPickedCall(afterReplay, standard, now)).toEqual({
                refusal: "already-rung",
                freeAtSeconds: freeAt,
            });
            expect(
                readPickedCall(afterReplay, standard, freeAt),
            ).toHaveProperty("call");
        }
        expect(
            readPickedCall(
                group(2, { replayHeldAtSeconds: now - 60 }),
                rise,
                now,
            ),
        ).toHaveProperty("call");
    });

    it("sets up the next rise first, locked or not, and the replay at the top", () => {
        expect(readFirstPick(group(1))).toEqual(rise);
        expect(readFirstPick(group(4))).toEqual(rise);
        //  The day's rise is held: the window still opens on the rise the
        //  home works toward, its Start naming when it comes free.
        expect(
            readFirstPick(group(4, { riseHeldAtSeconds: now - 60 })),
        ).toEqual(rise);
        expect(
            readFirstPick(group(1, { riseHeldAtSeconds: now - 60 })),
        ).toEqual(rise);
        expect(readFirstPick(group(12))).toEqual(replay());
    });
});

describe("a lost night's stake", () => {
    it("keeps a tenth of each material, rounded up, and gives the rest back", () => {
        expect(readKeptStake({ ember: 25 })).toEqual({ ember: 3 });
        expect(readStakeBack({ ember: 25 })).toEqual({ ember: 22 });
        expect(readKeptStake({ ember: 20, [Material.Wood]: 17 })).toEqual({
            ember: 2,
            [Material.Wood]: 2,
        });
        expect(readStakeBack({ ember: 20, [Material.Wood]: 17 })).toEqual({
            ember: 18,
            [Material.Wood]: 15,
        });
        //  A staked loss always costs at least 1.
        expect(readKeptStake({ ember: 1 })).toEqual({ ember: 1 });
        expect(readStakeBack({ ember: 1 })).toEqual({});
        expect(readKeptStake({})).toEqual({});
    });
});

describe("a resting bell's lantern", () => {
    it("dims a home while its group's bell rests", () => {
        const resting = { restEndsAtSeconds: now + 120 };
        expect(readRestDim(resting, now)).toBe(restFlameShare);
        expect(readRestDim(resting, now + 120)).toBe(1);
        expect(readRestDim(undefined, now)).toBe(1);
    });
});
