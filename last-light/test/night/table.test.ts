// @vitest-environment node
import { Material } from "../../src/gathering/kinds";
import { wardGapSeconds, bellLeadSeconds } from "../../src/night/table";
import { describe, expect, it } from "vitest";
import { keeperSpeeds } from "../../src/movement/speeds";
import {
    type WavePlan,
    activityWindowSeconds,
    ashenSpeeds,
    blowDamage,
    blowLever,
    blowLeverSteps,
    blowSeconds,
    brandFlight,
    channelSlotsPerDefender,
    composeNight,
    bankedEmberPot,
    emberDrop,
    emberDropCount,
    firstHeavyLevel,
    flameBiter,
    flare,
    heavyWardBlow,
    heavyWardReach,
    nightTable,
    playerHealth,
    outsideRespawnHealth,
    outsideRespawnSeconds,
    potEmber,
    readWardAliveCap,
    aliveBound,
    homeAlive,
    pineCap,
    readHomeAliveCap,
    readHomeLanes,
    readRunnerHealth,
    runner,
    hunterLanternBlow,
    hunterUnreachableSeconds,
    homeGapSeconds,
    arenaPastRim,
    laneGlowLeadSeconds,
    emberHealShare,
    soloGetUp,
    stream,
    lastCreatureMarkSeconds,
    heldSettleSeconds,
    spawnsPerStep,
    readAshenHealth,
    readAshenTier,
    readBlowLever,
    readChannelSlots,
    readFullFlame,
    readLanes,
    readScaledCount,
    requireNightKnobs,
    rosterCap,
    shadeScale,
    startingKnobs,
    survivedBlows,
} from "../../src/night/table";
import { readRiseCost } from "../../src/gathering/resources";
import { WeaponId, weaponData } from "../../src/weapons/arms";
import { coreMultiplier } from "../../src/weapons/cores";
import {
    ashenKinds,
    bandHealth,
    shadeEmber,
    ShadeKind,
} from "../../src/night/shades";
import { flaresPerNight } from "../../src/night/siege";

/** The twelve-level night for one defender, the design's elites and
 *  drops row by row, and the stream's counts of hunters. */
const designNights = [
    {
        level: 2,
        band: 1,
        waves: [5, 6, 8],
        casters: 0,
        breakers: 0,
        riseCost: {},
        //  The sulfur makes the first hot rounds before the first camp.
        drop: { ember: 2, sulfur: 32 },
    },
    {
        level: 3,
        band: 1,
        waves: [5, 6, 7],
        casters: 0,
        breakers: 0,
        riseCost: { ember: 40, [Material.Wood]: 80 },
        drop: { ember: 5 },
    },
    {
        level: 4,
        band: 1,
        waves: [14, 17, 20],
        casters: 0,
        breakers: 0,
        riseCost: { ember: 45, sulfur: 96 },
        drop: { ember: 7 },
    },
    {
        level: 5,
        band: 1,
        waves: [11, 13, 15, 17],
        casters: 1,
        breakers: 0,
        riseCost: { ember: 120, blackwood: 120 },
        drop: { blackwood: 16, ember: 2 },
    },
    {
        level: 6,
        band: 2,
        waves: [12, 14, 16, 18],
        casters: 1,
        breakers: 0,
        riseCost: { ember: 150, blackwood: 160, iron: 8 },
        drop: { blackwood: 24, ember: 3 },
    },
    {
        level: 7,
        band: 2,
        waves: [12, 14, 16, 18],
        casters: 2,
        breakers: 1,
        riseCost: { ember: 180, blackwood: 200, iron: 15 },
        drop: { heartwood: 16, ember: 3 },
    },
    {
        level: 8,
        band: 2,
        waves: [12, 15, 17, 19],
        casters: 2,
        breakers: 1,
        riseCost: { ember: 350, heartwood: 200, iron: 15 },
        drop: { heartwood: 16, ember: 4 },
    },
    {
        level: 9,
        band: 3,
        waves: [10, 12, 14, 16, 18],
        casters: 2,
        breakers: 1,
        riseCost: { ember: 400, heartwood: 280, iron: 20 },
        drop: { heartwood: 24, ember: 4 },
    },
    {
        level: 10,
        band: 3,
        waves: [11, 13, 15, 17, 19],
        casters: 2,
        breakers: 2,
        riseCost: { ember: 450, heartwood: 320, iron: 25 },
        drop: { heartwood: 24, ember: 5 },
    },
    {
        level: 11,
        band: 3,
        waves: [12, 14, 16, 18, 20],
        casters: 3,
        breakers: 2,
        riseCost: { ember: 700, heartwood: 360, iron: 25, sulfur: 160 },
        drop: { heartwood: 32, ember: 5 },
    },
    {
        level: 12,
        band: 4,
        waves: [13, 16, 18, 20, 21],
        casters: 3,
        breakers: 2,
        riseCost: { ember: 600, heartwood: 480, iron: 30, sulfur: 240 },
        drop: { heartwood: 32, ember: 6 },
    },
];

describe("the night's table", () => {
    it("holds the design's twelve levels, row by row", () => {
        expect(nightTable.map(({ level }) => level)).toEqual(
            designNights.map(({ level }) => level),
        );
    });

    it.each(designNights)(
        "sends the design's waves, elites and drop on the night to level $level",
        ({ level, band, waves, casters, breakers, drop }) => {
            const row = nightTable.find((night) => night.level === level);
            expect(row).toMatchObject({ waves, casters, breakers, drop });
            //  Casters come from wave 2, or wave 3 at band 1.
            expect(row?.castersFrom).toBe(
                casters === 0 ? 0 : band === 1 ? 3 : 2,
            );
        },
    );

    it.each(designNights)(
        "prices the rise to level $level in the ladder's materials",
        ({ level, riseCost }) => {
            expect(readRiseCost(level)).toEqual(riseCost);
        },
    );
});

describe("the composer", () => {
    it("stakes the rise's materials for the level: nothing on the first bell, blackwood at 5", () => {
        expect(composeNight(2, 1).riseCost).toEqual({});
        expect(composeNight(5, 3).riseCost).toEqual(readRiseCost(5));
        expect(composeNight(5, 3).riseCost).toEqual({
            blackwood: 120,
            ember: 120,
        });
    });

    it.each(designNights)(
        "sends a solo the table's own night to level $level, one side on the first night and two after",
        ({ level, waves, casters, breakers }) => {
            const night = composeNight(level, 1);
            expect(night.lanes).toBe(level >= 3 ? 2 : 1);
            expect(night.waves.map(({ shades }) => shades)).toEqual(waves);
            expect(sum(night.waves.map((wave) => wave.casters))).toBe(casters);
            expect(sum(night.waves.map((wave) => wave.breakers))).toBe(
                breakers,
            );
            //  A breaker a wave over the last waves.
            const breakersByWave = night.waves.map((wave) => wave.breakers);
            expect(breakersByWave.slice(waves.length - breakers)).toEqual(
                breakersByWave.slice(waves.length - breakers).map(() => 1),
            );
        },
    );

    it("gives the solo top night the page's five elites: a caster in waves 2 to 4, a breaker in the last two", () => {
        const night = composeNight(12, 1);
        expect(night.waves.map(({ casters }) => casters)).toEqual([
            0, 1, 1, 1, 0,
        ]);
        expect(night.waves.map(({ breakers }) => breakers)).toEqual([
            0, 0, 0, 1, 1,
        ]);
    });

    it("brings the first caster at wave 3 in band 1 and wave 2 after", () => {
        expect(composeNight(5, 1).waves.map(({ casters }) => casters)).toEqual([
            0, 0, 1, 0,
        ]);
        expect(composeNight(7, 1).waves.map(({ casters }) => casters)).toEqual([
            0, 1, 1, 0,
        ]);
    });

    it("sends two 1.75 times the shades, rounded up, on the night's two sides, 14 alive", () => {
        const night = composeNight(7, 2);
        expect(shadeScale(2)).toBe(1.75);
        expect(night.lanes).toBe(2);
        expect(night.aliveCap).toBe(14);
        //  12, 14, 16 and 18 times 1.75: 21, 24.5, 28 and 31.5.
        expect(night.waves.map(({ shades }) => shades)).toEqual([
            21, 25, 28, 32,
        ]);
        //  2 casters and 1 breaker times 1.75, rounded up: 4 casters over
        //  waves 2 to 4, the earlier waves taking the remainder, and 2 breakers.
        expect(night.waves.map(({ casters }) => casters)).toEqual([0, 2, 1, 1]);
        expect(night.waves.map(({ breakers }) => breakers)).toEqual([
            0, 0, 0, 2,
        ]);
    });

    it("grows seven's elites like the shades, 5.5 times: 17 casters and 11 breakers at level 12, on four lanes, 40 alive", () => {
        const night = composeNight(12, 7);
        expect(shadeScale(7)).toBe(5.5);
        expect(night.lanes).toBe(4);
        expect(night.aliveCap).toBe(40);
        expect(night.eliteCap).toBe(4);
        expect(night.waves.map(({ shades }) => shades)).toEqual([
            72, 88, 99, 110, 116,
        ]);
        expect(night.waves.map(({ casters }) => casters)).toEqual([
            0, 5, 4, 4, 4,
        ]);
        expect(night.waves.map(({ breakers }) => breakers)).toEqual([
            0, 0, 0, 6, 5,
        ]);
    });

    it("plans at least one of each elite a lane of the group's, its full count, and none before its waves, at every level for one to nine", () => {
        for (const { level, waves, casters, breakers } of designNights)
            for (let defenders = 1; defenders <= 9; defenders++) {
                const night = composeNight(level, defenders);
                const scale = shadeScale(defenders);
                const casterCounts = night.waves.map((wave) => wave.casters);
                const breakerCounts = night.waves.map((wave) => wave.breakers);
                for (const [solo, counts] of [
                    [casters, casterCounts],
                    [breakers, breakerCounts],
                ] as const)
                    expect(sum(counts)).toBe(
                        solo === 0
                            ? 0
                            : Math.max(
                                  Math.ceil(solo * scale),
                                  readLanes(defenders),
                              ),
                    );
                const firstCaster = nightTable.find(
                    (row) => row.level === level,
                )?.castersFrom;
                expect(
                    sum(
                        casterCounts.slice(
                            0,
                            Math.max((firstCaster ?? 1) - 1, 0),
                        ),
                    ),
                ).toBe(0);
                expect(
                    sum(breakerCounts.slice(0, waves.length - breakers)),
                ).toBe(0);
            }
    });

    it("draws lanes 1, 1, 2, 2, 3, 3, 4, 4 for one to eight, and counts a ninth toward the shades and the cap", () => {
        expect([1, 2, 3, 4, 5, 6, 7, 8].map(readLanes)).toEqual([
            1, 1, 2, 2, 3, 3, 4, 4,
        ]);
        expect(readLanes(9)).toBe(4);
        expect(readWardAliveCap(9)).toBe(18);
        expect(composeNight(2, 9).waves[0].shades).toBe(
            Math.ceil(nightTable[0].waves[0] * shadeScale(9)),
        );
    });
});

/** The design's group sizes every ward number is read at. */
const groupSizes = [1, 2, 4, 8];

describe("the ward night's scale and flame", () => {
    it("holds at most 8 on a roster", () => {
        expect(rosterCap).toBe(8);
    });

    it("scales by S(n) = 1 + 0.75 (n - 1): 1, 1.75, 3.25 and 6.25 for 1, 2, 4 and 8", () => {
        expect(groupSizes.map(shadeScale)).toEqual([1, 1.75, 3.25, 6.25]);
    });

    it("starts the flame at 100 times S(n), unrounded, for 1 to 8", () => {
        expect([1, 2, 3, 4, 5, 6, 7, 8].map(readFullFlame)).toEqual([
            100, 175, 250, 325, 400, 475, 550, 625,
        ]);
    });

    it("reads the flame for under one as a solo's and past the roster's cap as eight's", () => {
        expect(readFullFlame(0)).toBe(100);
        expect(readFullFlame(9)).toBe(625);
    });

    it("brings 2 channel slots a defender and keeps 2n + 2 alive at once", () => {
        expect(channelSlotsPerDefender).toBe(2);
        expect(groupSizes.map(readChannelSlots)).toEqual([2, 4, 8, 16]);
        expect(groupSizes.map(readWardAliveCap)).toEqual([4, 6, 10, 18]);
    });
});

describe("the ward night's waves", () => {
    it("grows any solo count by S(n), rounded up", () => {
        expect(groupSizes.map((size) => readScaledCount(6, size))).toEqual([
            6, 11, 20, 38,
        ]);
    });

    it("brings no caster to a home night before the night to level 5, where the order's caster first comes", () => {
        for (const level of [2, 3, 4])
            for (const size of groupSizes)
                expect(
                    composeNight(level, size).waves.every(
                        ({ casters }) => casters === 0,
                    ),
                ).toBe(true);
    });

    it("brings the first heavy on the night to level 7, as the table does", () => {
        expect(firstHeavyLevel).toBe(7);
        expect(nightTable.find((row) => row.breakers > 0)?.level).toBe(
            firstHeavyLevel,
        );
    });

    it("opens the next wave 15 s after the last creature falls", () => {
        expect(wardGapSeconds).toBe(15);
    });

    it("keeps the bell's lead at 9 s", () => {
        expect(bellLeadSeconds).toBe(9);
    });
});

describe("the night's knobs", () => {
    it("starts every knob inside its range", () => {
        expect(requireNightKnobs()).toEqual(startingKnobs);
    });

    it("starts the ward's fixed help at the table's values, each a knob", () => {
        expect(startingKnobs.embers).toEqual({
            drops: { common: 1, thrower: 2, heavy: 3 },
            minPastRim: 4,
            maxPastRim: 8,
            lifeSeconds: 45,
            flashSeconds: 10,
            pickupReach: 1.5,
            carry: 3,
            flame: 8,
            roomCap: 360,
        });
        expect(startingKnobs.flare).toEqual({ reach: 6, flinchSeconds: 3 });
        expect(startingKnobs.outsideStand).toEqual({ seconds: 10, health: 50 });
        const moved = requireNightKnobs({
            embers: { flame: 10, drops: { heavy: 4 } },
        });
        expect(moved.embers).toMatchObject({ flame: 10, carry: 3 });
        expect(moved.embers.drops).toEqual({ common: 1, thrower: 2, heavy: 4 });
    });

    it("refuses ward help that could not run a night, naming it", () => {
        expect(() => requireNightKnobs({ embers: { flame: -1 } })).toThrow(
            /An ember's flame/,
        );
        expect(() => requireNightKnobs({ embers: { carry: 2.5 } })).toThrow(
            /carry/,
        );
        expect(() => requireNightKnobs({ embers: { minPastRim: 9 } })).toThrow(
            /ember band/,
        );
        expect(() =>
            requireNightKnobs({ embers: { flashSeconds: 50 } }),
        ).toThrow(/outlasts/);
        expect(() => requireNightKnobs({ commonSpeed: 0.5 })).toThrow(
            /common's speed/,
        );
        for (const staggerSeconds of [Infinity, 0, 0.000001])
            expect(() =>
                requireNightKnobs({ beat: { staggerSeconds } }),
            ).toThrow(/stagger/);
        for (const wideFromRing of [Number.NaN, 0, 2.5])
            expect(() => requireNightKnobs({ beat: { wideFromRing } })).toThrow(
                /wide ring/,
            );
    });

    it("lets a bench case move a knob inside its range and reads the moved value", () => {
        const knobs = requireNightKnobs({ aliveBound: 120, soloAlive: 9 });
        expect(knobs.aliveBound).toBe(120);
        expect(knobs.soloAlive).toBe(9);
        expect(requireNightKnobs({ soloAlive: 9 }).aliveBound).toBe(
            startingKnobs.aliveBound,
        );
    });

    it("refuses a knob outside its range, naming it", () => {
        expect(() => requireNightKnobs({ aliveBound: 90 })).toThrow(
            /room's bound/,
        );
        expect(() => requireNightKnobs({ soloAlive: 11 })).toThrow(
            /solo's alive at once/,
        );
    });
});

describe("the heavy's blow", () => {
    it("takes 8 flame every 4 s with a heavy's blow", () => {
        expect(heavyWardBlow).toEqual({ flame: 8, intervalSeconds: 4 });
    });
});

describe("ember drops", () => {
    it("drops 1 from a common, 2 from a thrower and 3 from a heavy", () => {
        expect(emberDropCount).toEqual({ common: 1, thrower: 2, heavy: 3 });
    });

    it("lands 4 to 8 m past the rim for 45 s, flashing its last 10 s", () => {
        expect(emberDrop).toMatchObject({
            minPastRim: 4,
            maxPastRim: 8,
            lifeSeconds: 45,
            flashSeconds: 10,
        });
    });

    it("is picked up within 1.5 m, 3 at once, and banks 8 flame and 1 ember of the bench's reference pot", () => {
        expect(emberDrop).toMatchObject({
            pickupReach: 1.5,
            carry: 3,
            flame: 8,
            roomCap: 360,
        });
        expect(emberDrop).not.toHaveProperty("pot");
        expect(bankedEmberPot).toBe(1);
        expect(emberDrop.carry * emberDrop.flame).toBe(24);
    });

    it("puts the built 1, 3 and 5 in the pot a kill", () => {
        expect(potEmber).toEqual({ common: 1, thrower: 3, heavy: 5 });
        expect(potEmber).toEqual({
            common: shadeEmber[ShadeKind.Shade],
            thrower: shadeEmber[ShadeKind.Caster],
            heavy: shadeEmber[ShadeKind.Breaker],
        });
    });
});

describe("the Ashen's health and blows", () => {
    it("reads the tier from the night's level: 2 to 6, 7 and 8, 9 to 11, and 12", () => {
        expect([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(readAshenTier)).toEqual(
            [1, 1, 1, 1, 1, 2, 2, 3, 3, 3, 4],
        );
    });

    it("holds each kind's health at each tier", () => {
        expect([2, 7, 9, 12].map(readAshenHealth)).toEqual([
            { common: 30, thrower: 40, heavy: 180 },
            { common: 60, thrower: 180, heavy: 360 },
            { common: 150, thrower: 450, heavy: 900 },
            { common: 375, thrower: 1125, heavy: 2250 },
        ]);
    });

    it("kills a tier-1 thrower with the start revolver in 4 chest shots, 2 to the head", () => {
        //  The chest is the body's 1x and the head the core's 2x,
        //  so 60 took 6 and 3.
        const { damage } = weaponData[WeaponId.Revolver].weapon;
        const health = readAshenHealth(2).thrower;
        expect(Math.ceil(health / damage)).toBe(4);
        expect(Math.ceil(health / (damage * coreMultiplier))).toBe(2);
    });

    it("matches the built band health from tier 2, where the built band 1 fields no heavy", () => {
        for (const band of [2, 3, 4] as const)
            expect(readAshenHealth([0, 0, 7, 9, 12][band])).toEqual({
                common: bandHealth[band].shade,
                thrower: bandHealth[band].caster,
                heavy: bandHealth[band].breaker,
            });
    });

    it("strikes flat by kind at every tier: a common 10, a brand 20, a heavy 30", () => {
        expect(blowDamage).toEqual({ common: 10, thrower: 20, heavy: 30 });
    });

    it("times each kind's blow: a common's 1 s and 1.8 s, a throw's 1.2 s and 4 s, a heavy's 1.2 s", () => {
        expect(blowSeconds).toEqual({
            common: { windUp: 1, rest: 1.8 },
            thrower: { windUp: 1.2, rest: 4 },
            heavy: { windUp: 1.2, rest: 1.2 },
        });
        expect(brandFlight).toEqual({ range: 25, speed: 20 });
    });

    it("moves a common and a thrower at 3.2 m/s and a heavy at 2.4", () => {
        expect(ashenSpeeds).toEqual({ common: 3.2, thrower: 3.2, heavy: 2.4 });
    });

    it("lets no creature of a home night but the runner outrun the player's jog, and every kind outpace the backward walk", () => {
        const backward = 0.6 * keeperSpeeds.jog;
        for (const kind of ["common", "thrower", "heavy"] as const) {
            expect(ashenSpeeds[kind]).toBeLessThan(keeperSpeeds.jog);
            expect(ashenSpeeds[kind]).toBeGreaterThan(backward);
        }
        expect(runner.speed).toBeGreaterThan(keeperSpeeds.jog);
        expect(runner.speed).toBeLessThan(keeperSpeeds.sprint);
    });

    it("keeps the lever on tiers 3 and 4 at 1, with 1.25 and 1.5 as its steps", () => {
        expect(blowLever).toBe(1);
        expect(blowLeverSteps).toEqual([1.25, 1.5]);
        expect([1, 2, 3, 4].map((tier) => readBlowLever(tier, 1.25))).toEqual([
            1, 1, 1.25, 1.25,
        ]);
    });

    it("turns a ward night's heavy on a player within 6 m and leashes it past that", () => {
        expect(heavyWardReach.turnReach).toBe(6);
        expect(heavyWardReach.leashReach).toBeGreaterThan(
            heavyWardReach.turnReach,
        );
    });

    //  N9-15, over the table: the counts hold for every tier at the
    //  lever's launch value.
    it.each([1, 2, 3, 4])(
        "lets a full-health player survive 9 common blows, 4 brands and 3 heavy blows at tier %i",
        (tier) => {
            for (const kind of ["common", "thrower", "heavy"] as const) {
                const blow = blowDamage[kind] * readBlowLever(tier);
                const survived = survivedBlows[kind];
                expect(playerHealth - survived * blow).toBeGreaterThan(0);
                expect(
                    playerHealth - (survived + 1) * blow,
                ).toBeLessThanOrEqual(0);
            }
            expect(survivedBlows).toEqual({ common: 9, thrower: 4, heavy: 3 });
        },
    );
});

describe("the design's kind words", () => {
    it("name each built kind once: a shade is a common, a caster a thrower and a breaker a heavy", () => {
        //  A guardian and the warden are bosses on the heavy's rig, so they
        //  share the heavy's word and its numbers.
        expect(ashenKinds).toEqual({
            [ShadeKind.Shade]: "common",
            [ShadeKind.Caster]: "thrower",
            [ShadeKind.Breaker]: "heavy",
            [ShadeKind.Guardian]: "heavy",
            [ShadeKind.Warden]: "heavy",
        });
        for (const [kind, word] of Object.entries(ashenKinds))
            expect(potEmber[word]).toBe(
                shadeEmber[kind as keyof typeof ashenKinds],
            );
    });
});

describe("the flare and being there", () => {
    it("flinches every creature within 6 m of the rim for 3 s, two a night as built", () => {
        expect(flare).toEqual({ perNight: 2, reach: 6, flinchSeconds: 3 });
        expect(flare.perNight).toBe(flaresPerNight);
    });

    it("counts activity in 30 s windows", () => {
        expect(activityWindowSeconds).toBe(30);
    });

    it("stands a defender who dies outside at the home lantern after 10 s, at 50 health", () => {
        expect(outsideRespawnSeconds).toBe(10);
        expect(outsideRespawnHealth).toBe(50);
    });
});

describe("the home night's table", () => {
    it("sends a repeat of the night to level 2 as a stream of 5 hunters, then 6 and a flame-biter, then 8 and one, 3 alive at once for a solo", () => {
        const night = composeNight(2, 1);
        expect(night.waves.map(({ shades }) => shades)).toEqual([5, 6, 8]);
        expect(night.waves.map(({ flameBiters }) => flameBiters)).toEqual([
            0, 1, 1,
        ]);
        expect(night.waves.map(({ runners }) => runners)).toEqual([0, 0, 0]);
        expect(night.aliveCap).toBe(3);
        expect(night.waves.map(({ casters }) => casters)).toEqual([0, 0, 0]);
    });

    it("brings the runner first on the night to level 3, a flame-biter and a runner in its second and third waves, 5 alive at once for a solo", () => {
        const night = composeNight(3, 1);
        expect(night.aliveCap).toBe(5);
        expect(night.waves.map(({ shades }) => shades)).toEqual([5, 6, 7]);
        expect(night.waves.map(({ flameBiters }) => flameBiters)).toEqual([
            0, 1, 1,
        ]);
        expect(night.waves.map(({ runners }) => runners)).toEqual([0, 1, 1]);
    });

    it("sends the night to level 4 as a stream of 14, 17 and 20 hunters, with 2, 3 and 3 runners, a flame-biter in each of its last two waves and no caster, 5 alive at once for a solo", () => {
        const night = composeNight(4, 1);
        expect(night.aliveCap).toBe(5);
        expect(night.waves.map(({ shades }) => shades)).toEqual([14, 17, 20]);
        expect(night.waves.map(({ runners }) => runners)).toEqual([2, 3, 3]);
        expect(night.waves.map(({ flameBiters }) => flameBiters)).toEqual([
            0, 1, 1,
        ]);
        expect(night.waves.map(({ casters }) => casters)).toEqual([0, 0, 0]);
    });

    it("brings each of the order's kinds first on its rung night: the flame-biter on 2, the runner on 3", () => {
        const firstNight = (count: (wave: WavePlan) => number) =>
            nightTable.find((row) =>
                composeNight(row.level, 1).waves.some(
                    (wave) => count(wave) > 0,
                ),
            )?.level;
        expect(firstNight((wave) => wave.flameBiters)).toBe(2);
        expect(firstNight((wave) => wave.runners)).toBe(3);
    });

    it("sends a solo runners and flame-biters on every night from level 5, the runners' night to level 11 the most runners", () => {
        const solo = (level: number, count: (wave: WavePlan) => number) =>
            sum(composeNight(level, 1).waves.map(count));
        for (const level of [5, 6, 7, 8, 9, 10, 11, 12]) {
            expect(solo(level, (wave) => wave.runners)).toBeGreaterThan(0);
            expect(solo(level, (wave) => wave.flameBiters)).toBeGreaterThan(0);
        }
        expect(composeNight(11, 1).waves.map(({ runners }) => runners)).toEqual(
            [2, 3, 3, 3, 3],
        );
        expect(
            Math.max(
                ...nightTable.map(({ level }) =>
                    solo(level, (wave) => wave.runners),
                ),
            ),
        ).toBe(solo(11, (wave) => wave.runners));
    });

    it("sends no night fewer creatures or fewer kinds than the night before it, for one to eight", () => {
        const kinds = [
            (wave: WavePlan) => wave.shades,
            (wave: WavePlan) => wave.runners,
            (wave: WavePlan) => wave.flameBiters,
            (wave: WavePlan) => wave.casters,
            (wave: WavePlan) => wave.breakers,
        ];
        for (let defenders = 1; defenders <= 8; defenders++) {
            const nights = nightTable.map(({ level }) => {
                const { waves } = composeNight(level, defenders);
                const counts = kinds.map((count) => sum(waves.map(count)));
                return {
                    creatures: sum(counts),
                    kinds: counts.filter((count) => count > 0).length,
                };
            });
            for (let index = 1; index < nights.length; index++) {
                expect(nights[index].creatures).toBeGreaterThanOrEqual(
                    nights[index - 1].creatures,
                );
                expect(nights[index].kinds).toBeGreaterThanOrEqual(
                    nights[index - 1].kinds,
                );
            }
        }
    });

    it("grows the runners and the flame-biters by S(n), rounded up, as the hunters", () => {
        expect(composeNight(3, 2).waves.map(({ runners }) => runners)).toEqual([
            0, 2, 2,
        ]);
        expect(
            composeNight(2, 2).waves.map(({ flameBiters }) => flameBiters),
        ).toEqual([0, 2, 2]);
    });

    it("keeps alive at once by heads: 8, 14, 20 and 26 for one to four, then 32, 36, 40 and 44 to eight", () => {
        expect(
            [1, 2, 3, 4, 5, 6, 7, 8].map((n) => readHomeAliveCap(n)),
        ).toEqual([8, 14, 20, 26, 32, 36, 40, 44]);
        expect(homeAlive).toEqual([8, 14, 20, 26, 32, 36, 40, 44]);
        expect(composeNight(5, 1).aliveCap).toBe(8);
        //  The first nights' shares of each: 3 of 8 on night 2, then 5 of
        //  8 on nights 3 and 4.
        expect([1, 2, 4, 8].map((n) => composeNight(2, n).aliveCap)).toEqual([
            3, 6, 10, 17,
        ]);
        for (const level of [3, 4])
            expect(
                [1, 2, 4, 8].map((n) => composeNight(level, n).aliveCap),
            ).toEqual([5, 9, 17, 28]);
        expect(composeNight(5, 4).aliveCap).toBe(26);
        expect(readHomeAliveCap(12)).toBe(44);
    });

    it("tries 10 alive for a solo on the knob, and leaves a party's places as they are", () => {
        const knobs = requireNightKnobs({ soloAlive: 10 });
        expect(readHomeAliveCap(1, knobs)).toBe(10);
        expect(readHomeAliveCap(2, knobs)).toBe(14);
        expect(composeNight(5, 1, undefined, knobs).aliveCap).toBe(10);
        expect(() => requireNightKnobs({ soloAlive: 12 })).toThrow(
            /solo's alive at once/,
        );
    });

    it("streams a wave: 2 at its opening, one more each 4 s, its side moving after 3, then 2 and 3 in turn, and its first flame threat once 0.6 of its hunters are out", () => {
        expect(stream).toEqual({
            opening: 2,
            cadenceSeconds: 4,
            threatFrom: 0.6,
            threatGapSeconds: 14,
            sideRuns: [3, 2, 3],
        });
        expect(startingKnobs.stream).toEqual({
            opening: 2,
            cadenceSeconds: 4,
            threatGapSeconds: 14,
        });
    });

    it("marks a wave's last creature 5 s after it became the last, and settles a held night 5 s after its last wave falls", () => {
        expect(lastCreatureMarkSeconds).toBe(5);
        expect(heldSettleSeconds).toBe(5);
    });

    it("fits the Pine's largest share and a full night under the bound's lowest setting, so a ring in an empty room never waits", () => {
        expect(pineCap.max + Math.max(...homeAlive)).toBeLessThanOrEqual(
            aliveBound.min,
        );
    });

    it("bounds the room's creatures alive at 125 at the bell, with the Pine's 32 held whole", () => {
        expect(startingKnobs.aliveBound).toBe(125);
        expect(startingKnobs.pineCap).toBe(32);
        expect(() => requireNightKnobs({ aliveBound: 90 })).toThrow(
            /room's bound/,
        );
    });

    it("brings out at most 2 creatures a tick across the room", () => {
        expect(spawnsPerStep).toBe(2);
    });

    it("comes from one side on the first night and two from the night to level 3, a side more for every two defenders", () => {
        expect(readHomeLanes(2, 1)).toBe(1);
        expect(readHomeLanes(2, 2)).toBe(1);
        expect(readHomeLanes(2, 3)).toBe(2);
        expect(readHomeLanes(3, 1)).toBe(2);
        expect(readHomeLanes(4, 1)).toBe(2);
        expect(readHomeLanes(4, 8)).toBe(4);
        expect(composeNight(2, 1).lanes).toBe(1);
        expect(composeNight(4, 1).lanes).toBe(2);
    });

    it("opens the next wave 10 s after the last creature falls, its lanes whole 2 s ahead, in an arena 20 m past the light", () => {
        expect(homeGapSeconds).toBe(10);
        expect(laneGlowLeadSeconds).toBe(2);
        expect(arenaPastRim).toBe(20);
    });

    it("kills a first night's runner with two start revolver body shots or one head shot", () => {
        const { damage } = weaponData[WeaponId.Revolver].weapon;
        const health = readRunnerHealth(3);
        expect(health).toBe(20);
        expect(Math.ceil(health / damage)).toBe(2);
        expect(Math.ceil(health / (damage * coreMultiplier))).toBe(1);
        expect(readRunnerHealth(12)).toBeLessThan(readAshenHealth(12).common);
    });

    it("runs a runner at 4.8 m/s, faster than the hunters, and bursts for 33 points of the flame after 1.5 s", () => {
        expect(runner.speed).toBe(4.8);
        expect(runner.speed).toBeGreaterThan(ashenSpeeds.common);
        expect(runner.fuseSeconds).toBe(1.5);
        expect(runner.burstPoints).toBe(33);
    });

    it("bites the flame for 1 point every 1.7 s with a flame-biter, on the common's wind-up, at the common's health and speed", () => {
        expect(flameBiter.bitePoints).toBe(1);
        expect(flameBiter.intervalSeconds).toBe(1.7);
        expect(flameBiter.intervalSeconds).toBeGreaterThan(
            blowSeconds.common.windUp,
        );
    });

    it("strikes the lantern for 1% of the full flame a hunter's bite, after 4 s of no way to its player", () => {
        expect(hunterLanternBlow.share).toBe(0.01);
        expect(hunterLanternBlow.intervalSeconds).toBe(
            blowSeconds.common.windUp + blowSeconds.common.rest,
        );
        expect(hunterUnreachableSeconds).toBe(4);
    });

    it("heals 3% of the flame an ember, and gets a solo up once, 5 s after going down, with 1.5 s of grace and 2% of the base flame lost each 1.8 s down", () => {
        expect(emberHealShare).toBe(0.03);
        expect(soloGetUp).toEqual({
            seconds: 5,
            graceAfterClipSeconds: 1.5,
            drainShare: 0.02,
            drainEverySeconds: 1.8,
        });
    });
});

function sum(values: readonly number[]) {
    return values.reduce((total, value) => total + value, 0);
}
