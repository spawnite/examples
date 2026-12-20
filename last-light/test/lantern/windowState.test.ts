import { describe, expect, it } from "vitest";
import {
    Material,
    readRiseCost,
    type Materials,
} from "../../src/gathering/resources";
import {
    formatPlace,
    readAmountWords,
    isHomeOf,
    placeReaderInRing,
    readCountedPuts,
    readHomeBill,
    readLanternWindow,
    readSpaceTaker,
    readStartState,
    readWindowNeeds,
    SpaceTaker,
    type WindowFacts,
} from "../../src/lantern/windowState";
import { NightDifficulty } from "../../src/night/difficulty";
import {
    readNextNightLine,
    readNextRepeatLine,
} from "../../src/night/nextNight";
import { composeNight, readNightPot } from "../../src/night/table";
import type { LanternPut } from "../../src/night/deposit";
import { Spark } from "../../src/lantern/sparks";
import { readAwayStrip } from "../../src/hud/AwayStrip";
import { BoostStep, readBoostEffects } from "../../src/night/boost";

const now = 1_800_000_000;

/** The rise to 5's stake, all from `account`. */
const wholeStake = (account: string): LanternPut[] =>
    (Object.entries(readRiseCost(5)) as [Material, number][]).map(
        ([material, count]) => ({ account, material, count }),
    );

/** Ada's level-4 home: Ada and Ben inside the ring, Cal 240 m off. */
const facts = ({
    group,
    bill,
    ...rest
}: Partial<Omit<WindowFacts, "group" | "bill">> & {
    group?: Partial<WindowFacts["group"]>;
    bill?: Partial<WindowFacts["bill"]>;
} = {}): WindowFacts => ({
    nowSeconds: now,
    account: "ada",
    names: { ada: "Ada", ben: "Ben", cal: "Cal" },
    metres: { cal: 240 },
    held: {},
    isLit: true,
    isFought: false,
    isSettling: false,
    isGated: false,
    wait: null,
    ...rest,
    group: {
        level: 4,
        sparks: [],
        members: ["ada", "ben", "cal"],
        heldDifficulties: [],
        riseHeldAtSeconds: 0,
        replayHeldAtSeconds: 0,
        restEndsAtSeconds: 0,
        hasRung: true,
        ...group,
    } as WindowFacts["group"],
    bill: {
        isRise: true,
        difficulty: NightDifficulty.Standard,
        boost: BoostStep.None,
        spots: [
            { account: "ada", isIn: true },
            { account: "ben", isIn: true },
            { account: "cal", isIn: false },
        ],
        home: "home-a",
        helpers: [],
        puts: [],
        ...bill,
    },
});

describe("whose bill", () => {
    const bill = { home: "home-a", spots: [], helpers: [], puts: [] };

    it("reads a member's bill only for the home it was written for", () => {
        expect(readHomeBill(bill, { id: "home-a" })).toBe(bill);
        //  Just moved to home B: the room has not written B's bill yet.
        expect(readHomeBill(bill, { id: "home-b" })).toBeNull();
        expect(readHomeBill(undefined, { id: "home-a" })).toBeNull();
    });

    it("opens a fixture's window to anyone, and a real home's to its members alone", () => {
        expect(isHomeOf({ id: "", members: [] }, "ada")).toBe(true);
        expect(isHomeOf({ id: "home-a", members: ["ada"] }, "ada")).toBe(true);
        expect(isHomeOf({ id: "home-a", members: ["ben"] }, "ada")).toBe(false);
        //  A real home whose last member just left is no fixture.
        expect(isHomeOf({ id: "home-a", members: [] }, "ada")).toBe(false);
    });
});

describe("what is in", () => {
    const ember = (account: string, count: number): LanternPut => ({
        account,
        material: Material.Ember,
        count,
    });
    it.each([
        {
            case: "a teammate out of the ring counts for nothing",
            spots: { ada: true, ben: false, cal: false },
            puts: [ember("ben", 25)],
            counted: {},
        },
        {
            case: "a teammate back in the ring counts",
            spots: { ada: true, ben: true, cal: false },
            puts: [ember("ben", 25)],
            counted: { [Material.Ember]: 25 },
        },
        {
            case: "the reader's own counts wherever the reader stands",
            spots: { ada: false, ben: true, cal: false },
            puts: [ember("ada", 25)],
            counted: { [Material.Ember]: 25 },
        },
        {
            case: "a put made in place of an absent teammate's counts alone",
            spots: { ada: true, ben: false, cal: true },
            puts: [ember("ben", 25), ember("cal", 25)],
            counted: { [Material.Ember]: 25 },
        },
    ])(
        "plans from a page away from the home as Start counts once the reader is in the ring: $case",
        ({ spots, puts, counted }) => {
            const { bill } = facts({
                bill: {
                    spots: Object.entries(spots).map(([account, isIn]) => ({
                        account,
                        isIn,
                    })),
                    puts,
                },
            });
            expect(readCountedPuts(placeReaderInRing(bill, "ada"))).toEqual(
                counted,
            );
        },
    );

    it("adds up what the players in the ring put in, for the levels screen", () => {
        const { bill } = facts({
            bill: {
                puts: [
                    { account: "ada", material: Material.Ember, count: 20 },
                    { account: "cal", material: Material.Ember, count: 50 },
                    { account: "ben", material: Material.Blackwood, count: 4 },
                    { account: "ada", material: Material.Ember, count: 5 },
                ],
            },
        });
        //  Cal stands outside the ring: his 50 count for nothing.
        expect(readCountedPuts(bill)).toEqual({
            [Material.Ember]: 25,
            [Material.Blackwood]: 4,
        });
    });

    it("counts the puts of players inside the ring alone, against the next level's need", () => {
        const window = readLanternWindow(
            facts({
                bill: {
                    puts: [
                        { account: "ada", material: Material.Ember, count: 10 },
                        { account: "ben", material: Material.Ember, count: 20 },
                        { account: "cal", material: Material.Ember, count: 40 },
                    ],
                },
            }),
        );
        const need = readRiseCost(5)[Material.Ember] ?? 0;
        expect(
            window.needs.find(({ key }) => key === Material.Ember),
        ).toMatchObject({
            need,
            count: 30,
            short: need - 30,
        });
        expect(window.due[Material.Ember]).toBe(need - 30);
        expect(
            window.spots.map(({ account, isYou, isIn, metres, puts }) => ({
                account,
                isYou,
                isIn,
                metres,
                ember: puts[Material.Ember] ?? 0,
            })),
        ).toEqual([
            {
                account: "ada",
                isYou: true,
                isIn: true,
                metres: null,
                ember: 10,
            },
            {
                account: "ben",
                isYou: false,
                isIn: true,
                metres: null,
                ember: 20,
            },
            {
                account: "cal",
                isYou: false,
                isIn: false,
                metres: 240,
                ember: 40,
            },
        ]);
    });

    it("leads with the reader's own spot, whatever the order members joined in", () => {
        const { spots } = readLanternWindow(facts({ account: "cal" }));
        expect(spots.map(({ account }) => account)).toEqual([
            "cal",
            "ada",
            "ben",
        ]);
    });

    it("asks for a spark first where the rise takes one", () => {
        const none = readLanternWindow(facts({ group: { level: 3 } }));
        expect(none.needs[0]).toMatchObject({
            key: "spark",
            count: 0,
            short: 1,
        });
        const held = readLanternWindow(
            facts({ group: { level: 3, sparks: [Spark.BandOne] } }),
        );
        expect(held.needs[0]).toMatchObject({
            key: "spark",
            count: 1,
            short: 0,
        });
    });

    it("asks for nothing at the top level and at level 1", () => {
        for (const level of [1, 12] as const) {
            const window = readLanternWindow(facts({ group: { level } }));
            expect(window.needs).toEqual([]);
            expect(window.due).toEqual({});
        }
        expect(
            readLanternWindow(facts({ group: { level: 12 } })).nextLevel,
        ).toBeNull();
    });
});

describe("what it pays and returns", () => {
    it("pays every member on the list the whole pot, and returns nine tenths", () => {
        const { hold, lose } = readLanternWindow(facts());
        const pot = readNightPot(5, NightDifficulty.Standard);
        expect(hold).toEqual({
            level: 5,
            pot,
            helperPot: Math.floor(pot / 4),
        });
        for (const [material, count] of Object.entries(readRiseCost(5)) as [
            Material,
            number,
        ][])
            expect(lose.back[material]).toBe(
                count - Math.ceil(count / 10 - 1e-9),
            );
        expect(lose.yours).toBeNull();
        //  What it takes and what it returns are the whole stake.
        for (const [material, count] of Object.entries(readRiseCost(5)) as [
            Material,
            number,
        ][])
            expect(
                (lose.taken[material] ?? 0) + (lose.back[material] ?? 0),
            ).toBe(count);
    });

    it("pays each listed helper a quarter of the pot, rounded down, and no helper outside", () => {
        const { hold, helpers } = readLanternWindow(
            facts({
                bill: {
                    helpers: [
                        { account: "dee", isIn: true, isInside: true },
                        { account: "eli", isIn: false, isInside: false },
                    ],
                },
            }),
        );
        const pot = readNightPot(5, NightDifficulty.Standard);
        expect(hold.helperPot).toBe(Math.floor(pot / 4));
        expect(helpers).toEqual([
            { account: "dee", isIn: true, isInside: true },
            { account: "eli", isIn: false, isInside: false },
        ]);
    });

    it("names the reader's own part of the return once all of it is in", () => {
        const { lose } = readLanternWindow(
            facts({ bill: { puts: wholeStake("ada") } }),
        );
        expect(lose.yours).toEqual(lose.back);
        const other = readLanternWindow(
            facts({ account: "ben", bill: { puts: wholeStake("ada") } }),
        );
        expect(other.lose.yours).toEqual({});
    });

    it("pays half for a repeat, which stakes nothing and raises no level", () => {
        const { hold, lose, nightLevel } = readLanternWindow(
            facts({ bill: { isRise: false } }),
        );
        expect(nightLevel).toBe(4);
        expect(hold.level).toBeNull();
        expect(hold.pot).toBe(
            Math.floor(readNightPot(4, NightDifficulty.Standard) / 2),
        );
        expect(lose.back).toEqual({});
    });
});

describe("the difficulties", () => {
    it("opens standard alone for a rise, the harder two on a repeat", () => {
        const { difficulties } = readLanternWindow(facts());
        expect(difficulties.map(({ lockedBy }) => lockedBy)).toEqual([
            null,
            "On a repeat only",
            "On a repeat only",
        ]);
    });

    it("on a repeat of a level held, opens hard, and extreme once hard is held", () => {
        const { difficulties } = readLanternWindow(
            facts({ bill: { isRise: false } }),
        );
        expect(difficulties.map(({ lockedBy }) => lockedBy)).toEqual([
            null,
            null,
            "Hold Hard first",
        ]);
    });

    it("says how many more creatures each brings, counted from the night's own waves for the two inside", () => {
        const { difficulties } = readLanternWindow(
            facts({ bill: { isRise: false } }),
        );
        const count = (difficulty: NightDifficulty) =>
            composeNight(4, 2, difficulty).waves.reduce(
                (sum, wave) =>
                    sum +
                    wave.shades +
                    wave.runners +
                    wave.flameBiters +
                    wave.casters +
                    wave.breakers,
                0,
            );
        const standard = count(NightDifficulty.Standard);
        expect(difficulties.map(({ moreCreatures }) => moreCreatures)).toEqual([
            0,
            count(NightDifficulty.Hard) - standard,
            count(NightDifficulty.Extreme) - standard,
        ]);
        //  The flame-biters counted too: 28 and 53 more for a pair on the
        //  night to level 4.
        expect(difficulties.map(({ moreCreatures }) => moreCreatures)).toEqual([
            0, 28, 53,
        ]);
    });

    it("offers a choice of night from level 2 to the one before the top", () => {
        const choices = ([1, 2, 11, 12] as const).map(
            (level) => readLanternWindow(facts({ group: { level } })).hasChoice,
        );
        expect(choices).toEqual([false, true, true, false]);
    });
});

describe("the start", () => {
    const full = { puts: wholeStake("ada") };
    const short = `${readAmountWords(readRiseCost(5))} short`;

    it.each<
        [string, Parameters<typeof facts>[0], ReturnType<typeof readStartState>]
    >([
        ["everything in", { bill: full }, { kind: "ready" }],
        [
            "nothing in",
            {},
            { kind: "locked", needs: [short], short: readRiseCost(5) },
        ],
        [
            "a repeat with nothing in",
            { bill: { isRise: false } },
            { kind: "ready" },
        ],
        [
            "the reader outside, all in",
            { account: "cal", bill: full },
            { kind: "locked", needs: ["Step inside the ring"] },
        ],
        [
            "a dark lantern, nothing in",
            { isLit: false },
            {
                kind: "locked",
                needs: ["Feed the lantern", short],
                short: readRiseCost(5),
            },
        ],
        [
            "the rest after a loss",
            { bill: full, group: { restEndsAtSeconds: now + 120 } },
            { kind: "locked", needs: ["The bell rests 2:00"] },
        ],
        [
            "the last night settling",
            { bill: full, isSettling: true },
            { kind: "locked", needs: ["The last night is still ending"] },
        ],
        [
            "the first night's bandages",
            { group: { level: 1 }, isGated: true },
            {
                kind: "locked",
                needs: ["Close, then make 2 bandages in Crafting"],
            },
        ],
        [
            "no spark for a rise that takes one, its stake in",
            {
                group: { level: 3 },
                bill: {
                    puts: (
                        Object.entries(readRiseCost(4)) as [Material, number][]
                    ).map(([material, count]) => ({
                        account: "ada",
                        material,
                        count,
                    })),
                },
            },
            { kind: "locked", needs: ["1 spark short"] },
        ],
        [
            "a harder rise, which none is",
            { bill: { ...full, difficulty: NightDifficulty.Hard } },
            { kind: "locked", needs: ["Pick a night this home has opened"] },
        ],
        ["a night fought", { bill: full, isFought: true }, { kind: "fought" }],
        [
            "second in line",
            { wait: { ahead: 1, offeredSeconds: 0, isMissed: false } },
            { kind: "waiting", place: 2, isMissed: false },
        ],
        [
            "in line while the Pine's fight holds the bells",
            {
                wait: {
                    ahead: 1,
                    offeredSeconds: 0,
                    isMissed: false,
                    isPineHeld: true,
                },
            },
            { kind: "waiting", place: 2, isMissed: false, isPineHeld: true },
        ],
        [
            "in line again after a turn that passed",
            { wait: { ahead: 0, offeredSeconds: 0, isMissed: true } },
            { kind: "waiting", place: 1, isMissed: true },
        ],
        [
            "a place held, all in",
            {
                bill: full,
                wait: { ahead: 0, offeredSeconds: 47, isMissed: false },
            },
            { kind: "offered", seconds: 47 },
        ],
        [
            "a place held, nothing in",
            { wait: { ahead: 0, offeredSeconds: 47, isMissed: false } },
            {
                kind: "locked",
                needs: [short],
                short: readRiseCost(5),
                seconds: 47,
            },
        ],
    ])("reads %s", (_case, given, start) => {
        expect(readStartState(facts(given))).toEqual(start);
    });

    it("says when the day's hold comes free", () => {
        const start = readStartState(
            facts({ bill: full, group: { riseHeldAtSeconds: now - 60 } }),
        );
        expect(start).toMatchObject({ kind: "locked" });
        if (start.kind === "locked")
            expect(start.needs[0]).toBe(readNextNightLine());
    });

    it("names a waiting repeat below level 4 and leaves the rise free, and from level 4 holds both", () => {
        const replayed = { level: 2 as const, replayHeldAtSeconds: now - 60 };
        const repeat = readStartState(
            facts({ group: replayed, bill: { isRise: false } }),
        );
        expect(repeat).toMatchObject({ kind: "locked" });
        if (repeat.kind === "locked")
            expect(repeat.needs[0]).toBe(readNextRepeatLine());
        //  The rise to 3, its stake in, starts beside the waiting repeat.
        const toThree = (
            Object.entries(readRiseCost(3)) as [Material, number][]
        ).map(([material, count]) => ({ account: "ada", material, count }));
        expect(
            readStartState(facts({ group: replayed, bill: { puts: toThree } })),
        ).toEqual({ kind: "ready" });
        for (const isRise of [true, false]) {
            const later = readStartState(
                facts({
                    group: { level: 4 as const, replayHeldAtSeconds: now - 60 },
                    bill: { ...full, isRise },
                }),
            );
            expect(later).toMatchObject({ kind: "locked" });
            if (later.kind === "locked")
                expect(later.needs[0]).toBe(readNextNightLine());
        }
    });

    it("says two at the most, the first to clear first", () => {
        const start = readStartState(facts({ account: "cal", isLit: false }));
        expect(start).toEqual({
            kind: "locked",
            needs: ["Feed the lantern", "Step inside the ring"],
        });
    });

    it("keeps the clocks no act clears in view, the bell's rest first", () => {
        //  Resting, with two acts missing too: the rest and the first act.
        expect(
            readStartState(
                facts({
                    account: "cal",
                    isLit: false,
                    group: { restEndsAtSeconds: now + 60 },
                }),
            ),
        ).toEqual({
            kind: "locked",
            needs: ["The bell rests 1:00", "Feed the lantern"],
        });
        //  Resting with today's rise held: both clocks, nothing else.
        const start = readStartState(
            facts({
                isLit: false,
                group: {
                    restEndsAtSeconds: now + 60,
                    riseHeldAtSeconds: now - 60,
                },
            }),
        );
        expect(start).toMatchObject({ kind: "locked" });
        if (start.kind === "locked") {
            expect(start.needs[0]).toBe("The bell rests 1:00");
            expect(start.needs[1]).toBe(readNextNightLine());
        }
    });
});

describe("the boost", () => {
    //  The rise to 5 pays 57 each, so the steps cost 6, 15 and 26 a head;
    //  the level-4 repeat pays 22, so its flame's step costs 3.
    const full = { puts: wholeStake("ada") };
    const embers = (count: number): LanternPut => ({
        account: "ada",
        material: Material.Ember,
        count,
    });

    it("prices each step a head for the two inside, and names what each adds on its card", () => {
        const { boost } = readLanternWindow(
            facts({ bill: { boost: BoostStep.FlameAndGun } }),
        );
        expect(boost.isOpen).toBe(true);
        expect(boost.heads).toBe(2);
        expect(boost.embers).toBe(30);
        expect(
            boost.cards.map(({ step, price, isChosen }) => ({
                step,
                price,
                isChosen,
            })),
        ).toEqual([
            { step: BoostStep.None, price: 0, isChosen: false },
            { step: BoostStep.Flame, price: 6, isChosen: false },
            { step: BoostStep.FlameAndGun, price: 15, isChosen: true },
            { step: BoostStep.More, price: 26, isChosen: false },
        ]);
        expect(boost.cards.map(({ effects }) => effects)).toEqual([
            [],
            readBoostEffects(BoostStep.Flame),
            readBoostEffects(BoostStep.FlameAndGun),
            readBoostEffects(BoostStep.More),
        ]);
    });

    it("asks the bag for the boost's embers beside the rise's need, as the lantern takes them", () => {
        const cost = readRiseCost(5);
        const { due } = readLanternWindow(
            facts({ bill: { boost: BoostStep.Flame } }),
        );
        expect(due).toEqual({
            ...cost,
            [Material.Ember]: (cost[Material.Ember] ?? 0) + 12,
        });
        //  A repeat keeps what is in for the rise, and takes the boost too.
        const repeat = readLanternWindow(
            facts({ bill: { isRise: false, boost: BoostStep.Flame } }),
        );
        expect(repeat.due[Material.Ember]).toBe(
            (cost[Material.Ember] ?? 0) + 6,
        );
    });

    it("puts the boost beside the rise's needs, counting the embers in past the stake", () => {
        const stake = readRiseCost(5)[Material.Ember] ?? 0;
        const boostNeed = (state: ReturnType<typeof readLanternWindow>) =>
            state.needs.find(({ key }) => key === "boost");
        const rise = readLanternWindow(
            facts({
                bill: {
                    puts: [...full.puts, embers(5)],
                    boost: BoostStep.Flame,
                },
            }),
        );
        expect(boostNeed(rise)).toEqual({
            key: "boost",
            name: "Bigger flame",
            need: 12,
            count: 5,
            short: 7,
            source: "6 × 2 players",
        });
        expect(
            rise.needs.find(({ key }) => key === Material.Ember)?.count,
        ).toBe(stake);
        expect(boostNeed(readLanternWindow(facts()))).toBeUndefined();
        //  A repeat takes its boost from the embers in, which carry no stake.
        const repeat = readLanternWindow(
            facts({
                bill: {
                    isRise: false,
                    puts: [embers(4)],
                    boost: BoostStep.Flame,
                },
            }),
        );
        expect(boostNeed(repeat)).toMatchObject({
            need: 6,
            count: 4,
            short: 2,
        });
        //  The top level's repeat has no rise to put in for, the boost alone.
        const top = readLanternWindow(
            facts({
                group: { level: 12 },
                bill: { isRise: false, boost: BoostStep.Flame },
            }),
        );
        expect(top.needs.map(({ key }) => key)).toEqual(["boost"]);
        expect(top.needs[0]).toMatchObject({ need: 12, count: 0 });
    });

    it("offers no boost before the night to level 4", () => {
        const { boost } = readLanternWindow(facts({ group: { level: 2 } }));
        expect(boost.isOpen).toBe(false);
        expect(boost.embers).toBe(0);
    });

    it.each<
        [string, Parameters<typeof facts>[0], ReturnType<typeof readStartState>]
    >([
        [
            "a rise with the flame's step, the stake alone in",
            { bill: { ...full, boost: BoostStep.Flame } },
            {
                kind: "locked",
                needs: ["12 embers short"],
                short: { ember: 12 },
            },
        ],
        [
            "a rise with the flame's step, its embers in too",
            {
                bill: {
                    puts: [...full.puts, embers(12)],
                    boost: BoostStep.Flame,
                },
            },
            { kind: "ready" },
        ],
        [
            "a repeat with the flame's step, nothing in",
            { bill: { isRise: false, boost: BoostStep.Flame } },
            { kind: "locked", needs: ["6 embers short"], short: { ember: 6 } },
        ],
    ])("starts %s", (_case, given, start) => {
        expect(readStartState(facts(given))).toEqual(start);
    });
});

describe("the away strip", () => {
    const puts: LanternPut[] = [
        { account: "ada", material: Material.Ember, count: 10 },
    ];

    it.each<[string, Parameters<typeof facts>[0], unknown]>([
        ["nothing in and nobody waiting", {}, null],
        ["a repeat set up", { bill: { puts, isRise: false } }, null],
        ["a night fought", { bill: { puts }, isFought: true }, null],
        [
            "nobody in the ring",
            {
                account: "cal",
                bill: {
                    puts,
                    spots: [
                        { account: "ada", isIn: false },
                        { account: "cal", isIn: false },
                    ],
                },
            },
            null,
        ],
        [
            "a place held",
            {
                bill: { puts },
                wait: { ahead: 0, offeredSeconds: 9, isMissed: false },
            },
            null,
        ],
        [
            "the home in line",
            { wait: { ahead: 1, offeredSeconds: 0, isMissed: false } },
            {
                kind: "waiting",
                line: "2nd in line. Then 60 s to start.",
            },
        ],
        [
            "the home in line while the Pine's fight holds the bells",
            {
                wait: {
                    ahead: 1,
                    offeredSeconds: 0,
                    isMissed: false,
                    isPineHeld: true,
                },
            },
            {
                kind: "waiting",
                line: "The Pine's fight holds the bells. 2nd in line after.",
            },
        ],
    ])("reads %s", (_case, given, strip) => {
        expect(readAwayStrip(facts(given))).toEqual(strip);
    });

    it("follows a boosted replay by its boost alone, and a plain one not at all", () => {
        const read = (count: number) =>
            readAwayStrip(
                facts({
                    bill: {
                        puts: [
                            { account: "ada", material: Material.Ember, count },
                        ],
                        isRise: false,
                        boost: BoostStep.Flame,
                    },
                }),
            );
        expect(read(4)).toEqual({
            kind: "setup",
            missing: [
                { key: Material.Ember, short: 2, need: expect.any(Number) },
            ],
            isIn: true,
        });
        expect(read(6)).toMatchObject({ missing: [] });
        //  A replay asks nothing without a boost: the rise's puts it keeps
        //  are no night set up.
        expect(
            readAwayStrip(facts({ bill: { puts, isRise: false } })),
        ).toBeNull();
    });

    it.each<[string, Parameters<typeof facts>[0]]>([
        ["nothing in", {}],
        ["the stake in", { bill: { puts } }],
        ["a boosted rise", { bill: { puts, boost: BoostStep.Flame } }],
        [
            "a boosted replay",
            { bill: { isRise: false, boost: BoostStep.Flame } },
        ],
        ["a helper's", { account: "dee", isHelper: true, bill: { puts } }],
        ["the top level", { group: { level: 10 } }],
    ])(
        "reads %s needs as the window does, with none of its cards",
        (_case, given) => {
            const window = readLanternWindow(facts(given));
            expect(readWindowNeeds(facts(given))).toEqual({
                pick: window.pick,
                nightLevel: window.nightLevel,
                needs: window.needs,
            });
        },
    );

    it("lists what is missing alone, the boost's embers with the stake's, and nothing once all is in", () => {
        const read = (given: Parameters<typeof facts>[0]) => {
            const strip = readAwayStrip(facts(given));
            return strip?.kind === "setup" ? strip : null;
        };
        const needs = readWindowNeeds(facts({ bill: { puts } })).needs;
        const strip = read({ bill: { puts } });
        expect(strip?.missing).toEqual(
            needs
                .filter(({ short }) => short > 0)
                .map(({ key, short, need }) => ({ key, short, need })),
        );
        const readEmbers = (from: typeof strip) =>
            from?.missing.find(({ key }) => key === Material.Ember)?.short ?? 0;
        expect(
            readEmbers(read({ bill: { puts, boost: BoostStep.Flame } })),
        ).toBe(readEmbers(strip) + 12);
        expect(read({ bill: { puts: wholeStake("ben") } })).toMatchObject({
            missing: [],
        });
    });

    it("tells a member outside the ring that the others can start, and nobody while the bell waits", () => {
        const all = { puts: wholeStake("ben") };
        expect(readAwayStrip(facts({ bill: all }))).toMatchObject({
            missing: [],
            isIn: true,
        });
        expect(
            readAwayStrip(facts({ account: "cal", bill: all })),
        ).toMatchObject({ missing: [], isIn: false });
        expect(readAwayStrip(facts({ bill: all, isLit: false }))).toBeNull();
    });

    it("counts what a member put in while they are away from the ring", () => {
        expect(
            readAwayStrip(
                facts({ account: "cal", bill: { puts: wholeStake("cal") } }),
            ),
        ).toMatchObject({ missing: [], isIn: false });
    });
});

describe("the words", () => {
    it.each<[Materials, string]>([
        [{}, ""],
        [{ [Material.Ember]: 1 }, "1 ember"],
        [
            { [Material.Ember]: 20, [Material.Blackwood]: 6 },
            "20 embers and 6 blackwood",
        ],
        [
            {
                [Material.Ember]: 2,
                [Material.Blackwood]: 0,
                [Material.Iron]: 3,
                [Material.Sulfur]: 1,
            },
            "2 embers, 3 iron and 1 sulfur",
        ],
    ])("%j", (amounts, words) => {
        expect(readAmountWords(amounts)).toBe(words);
    });

    it("counts places as a player reads them", () => {
        expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(formatPlace)).toEqual([
            "1st",
            "2nd",
            "3rd",
            "4th",
            "11th",
            "12th",
            "13th",
            "21st",
            "22nd",
        ]);
    });
});

describe("who a press of Space is for", () => {
    const none = {
        isPicking: false,
        isButton: false,
        isStart: false,
        isPointerFocus: false,
    };
    it.each([
        ["the window itself", none, SpaceTaker.Start],
        [
            "Start, tabbed to",
            { ...none, isButton: true, isStart: true },
            SpaceTaker.Start,
        ],
        ["a button tabbed to", { ...none, isButton: true }, SpaceTaker.Focused],
        [
            "a button a click focused, as putting in does",
            { ...none, isButton: true, isPointerFocus: true },
            SpaceTaker.Start,
        ],
        [
            "the picker's slider, after a click",
            { ...none, isPicking: true, isPointerFocus: true },
            SpaceTaker.Focused,
        ],
        [
            "a picker button tabbed to from the slider",
            { ...none, isPicking: true, isButton: true, isPointerFocus: true },
            SpaceTaker.Focused,
        ],
        [
            "nothing focused while the picker asks",
            { ...none, isPicking: true },
            SpaceTaker.Focused,
        ],
    ])("%s", (_, facts, taker) => {
        expect(readSpaceTaker(facts)).toBe(taker);
    });
});

describe("a helper's spot", () => {
    const dee = { account: "dee", isIn: true, isInside: true };
    const ember = (account: string, count: number): LanternPut => ({
        account,
        material: Material.Ember,
        count,
    });

    it("counts a listed helper's embers toward the need, in a spot of their own after the members inside", () => {
        const window = readLanternWindow(
            facts({
                names: { ada: "Ada", ben: "Ben", cal: "Cal", dee: "Dee" },
                bill: {
                    helpers: [dee],
                    puts: [ember("ada", 10), ember("dee", 20)],
                },
            }),
        );
        expect(
            window.needs.find(({ key }) => key === Material.Ember),
        ).toMatchObject({ count: 30 });
        expect(
            window.spots.map(({ account, isHelper, isIn, puts }) => ({
                account,
                isHelper,
                isIn,
                ember: puts[Material.Ember] ?? 0,
            })),
        ).toEqual([
            { account: "ada", isHelper: false, isIn: true, ember: 10 },
            { account: "ben", isHelper: false, isIn: true, ember: 0 },
            { account: "dee", isHelper: true, isIn: true, ember: 20 },
            { account: "cal", isHelper: false, isIn: false, ember: 0 },
        ]);
    });

    it("opens a helper's window on their own spot, with embers alone due and no start", () => {
        const helping = facts({
            account: "dee",
            isHelper: true,
            names: { ada: "Ada", ben: "Ben", cal: "Cal", dee: "Dee" },
            held: { [Material.Ember]: 50, [Material.Blackwood]: 20 },
            bill: { helpers: [dee] },
        });
        const window = readLanternWindow(helping);
        expect(window.isHelper).toBe(true);
        expect(Object.keys(window.due)).toEqual([Material.Ember]);
        expect(window.spots[0]).toMatchObject({
            account: "dee",
            isYou: true,
            isHelper: true,
        });
        expect(readStartState(helping)).toEqual({
            kind: "locked",
            needs: ["Only the home's members start the night"],
        });
        expect(readLanternWindow(facts()).isHelper).toBe(false);
    });
});
