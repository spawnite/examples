// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { rollAbilityDamage } from "@spawnite/engine/abilities";
import {
    createGameWorld,
    requireAuthority,
    setTrait,
    spawn,
} from "@spawnite/engine/core";
import { game } from "../../src/game";
import {
    commonStrikeSeconds,
    createClawTraits,
    heavyClaw,
    commonBite,
    commonBiteDeep,
    readBlowClipSeconds,
    readShadeBlowSeconds,
    tellSeconds,
    throwerBrand,
} from "../../src/night/claw";
import { readShadeClipSeconds, SiegeShadeTrait } from "../../src/night/siege";
import {
    createShadeTraits,
    readCreatureBlowSeconds,
    measureStandOff,
    measureStrikeReach,
    ShadeKind,
} from "../../src/night/shades";
import {
    blowLeverSteps,
    blowSeconds,
    commonPlant,
    flameBiter,
    hunterLanternBlow,
    readCommonBeat,
} from "../../src/night/table";

//  Each kind's blow as the engine rolls it, with the lever on tiers 3 and
//  4 (N9-04): what Wednesday's sitting changes.

const worlds: ReturnType<typeof createGameWorld>[] = [];
afterEach(() => {
    for (const world of worlds.splice(0)) world.destroy();
});

/** The damage a creature at `tier` with `lever` rolls for each blow. */
function rollBlows(tier: number, lever: number) {
    const world = createGameWorld(game);
    worlds.push(world);
    const authority = requireAuthority(world);
    return [commonBite, throwerBrand, heavyClaw].map((blow) => {
        const creature = spawn(authority, {
            traits: createClawTraits(blow, tier, lever),
        });
        return rollAbilityDamage(authority, creature, blow.settings.damage)
            .amount;
    });
}

describe("each kind's blow", () => {
    it("deals a common's 10, a brand's 20 and a heavy's 30 at every tier, the lever at 1", () => {
        for (const tier of [1, 2, 3, 4])
            expect(rollBlows(tier, 1)).toEqual([10, 20, 30]);
    });

    it("scales every blow in tiers 3 and 4 by the lever's first step, and none below", () => {
        const [step] = blowLeverSteps;
        expect(step).toBe(1.25);
        expect(rollBlows(2, step)).toEqual([10, 20, 30]);
        //  12.5 and 37.5, rounded as the engine rounds a strike.
        expect(rollBlows(3, step)).toEqual([13, 25, 38]);
        expect(rollBlows(4, step)).toEqual([13, 25, 38]);
    });
});

describe("a common's beat", () => {
    it("tells 1.0 s in rings 1 and 2 and 0.9 s in rings 3 and 4, rests 1.8 s, and spaces tells on one player 1.6, 1.2, 1.0 and 0.9 s apart", () => {
        expect([1, 2, 3, 4].map(readCommonBeat)).toEqual([
            { tellSeconds: 1, restSeconds: 1.8, spacingSeconds: 1.6 },
            { tellSeconds: 1, restSeconds: 1.8, spacingSeconds: 1.2 },
            { tellSeconds: 0.9, restSeconds: 1.8, spacingSeconds: 1 },
            { tellSeconds: 0.9, restSeconds: 1.8, spacingSeconds: 0.9 },
        ]);
        expect(blowSeconds.common).toEqual({ windUp: 1, rest: 1.8 });
    });

    it("reads a ring past 1 to 4 as its nearest, a fraction as its nearest whole, and no number as ring 1", () => {
        expect(readCommonBeat(0)).toBe(readCommonBeat(1));
        expect(readCommonBeat(7)).toBe(readCommonBeat(4));
        expect(readCommonBeat(2.4)).toBe(readCommonBeat(2));
        expect(readCommonBeat(Number.NaN)).toBe(readCommonBeat(1));
        expect(readCommonBeat(Infinity)).toBe(readCommonBeat(4));
        expect(readCommonBeat(-Infinity)).toBe(readCommonBeat(1));
    });

    it("grants a common the bite of its ring: a 1.0 s tell to ring 2 and 0.9 s from ring 3, each resting 1.8 s", () => {
        const world = createGameWorld(game);
        worlds.push(world);
        const authority = requireAuthority(world);
        const read = (tier: number) =>
            readShadeBlowSeconds(
                spawn(authority, {
                    traits: createShadeTraits(ShadeKind.Shade, null, tier),
                }),
            );
        expect([1, 2, 3, 4].map(read)).toEqual([
            { windUp: 1, rest: 1.8 },
            { windUp: 1, rest: 1.8 },
            { windUp: 0.9, rest: 1.8 },
            { windUp: 0.9, rest: 1.8 },
        ]);
        expect(commonBite.settings.castSeconds).toBe(1);
        expect(commonBiteDeep.settings.castSeconds).toBe(0.9);
        expect(commonBiteDeep.settings.damage).toEqual(
            commonBite.settings.damage,
        );
    });

    it("plants 1.6 m from a player's middle and bites within 2.8 m of it, its clip still cut to a 0.5 s wind-up", () => {
        expect(commonPlant).toEqual({
            brakeFrom: 4,
            plantAt: 1.6,
            lungeTo: 2.8,
            pushBack: 0.6,
            coilSeconds: 0.4,
            arcDegrees: 60,
        });
        expect(measureStandOff(ShadeKind.Shade)).toBe(1.6);
        expect(measureStrikeReach(ShadeKind.Shade)).toBeCloseTo(2.8, 6);
        expect(tellSeconds).toBe(0.5);
    });

    it("plays a common's clip coiling over the last 0.4 s of its tell, none before it while its legs walk, and its strike over the lunge after the release", () => {
        const strike = commonStrikeSeconds;
        const { coilSeconds: coil } = commonPlant;
        const read = (seconds: number, windUp: number) =>
            readBlowClipSeconds(seconds, windUp, strike, coil);
        expect(read(0, 1)).toBe(-1);
        expect(read(0.59, 1)).toBe(-1);
        //  The coil: the clip's wind-up short of its strike.
        expect(read(0.6, 1)).toBeCloseTo(0, 6);
        expect(read(0.8, 1)).toBeCloseTo((tellSeconds - strike) / 2, 6);
        //  The release starts the strike, at the clip's own rate.
        expect(read(1, 1)).toBeCloseTo(tellSeconds - strike, 6);
        expect(read(1 + strike, 1)).toBeCloseTo(tellSeconds, 6);
        expect(read(0.9 + strike, 0.9)).toBeCloseTo(tellSeconds, 6);
        //  Another kind's strike lands on its release, as built.
        expect(readBlowClipSeconds(1.2, 1.2)).toBe(tellSeconds);
        expect(read(-1, 1)).toBe(-1);
    });

    it("reads each creature's clip by its own tell, on the room and on a page alike: a heavy's and a thrower's as their table's, a common's coil over its tell's last 0.4 s", () => {
        const world = createGameWorld(game);
        worlds.push(world);
        const authority = requireAuthority(world);
        const make = (kind: ShadeKind, tier = 1) =>
            spawn(authority, { traits: createShadeTraits(kind, null, tier) });
        //  A heavy and a thrower: the table's wind-up, the strike on the
        //  release, as before the common's beat.
        for (const [kind, windUp] of [
            [ShadeKind.Breaker, blowSeconds.heavy.windUp],
            [ShadeKind.Caster, blowSeconds.thrower.windUp],
        ] as const) {
            const creature = make(kind);
            expect(readCreatureBlowSeconds(creature).windUp).toBe(windUp);
            for (const seconds of [0, windUp / 2, windUp, windUp + 0.3])
                expect(readShadeClipSeconds(creature, seconds, 0)).toBe(
                    readBlowClipSeconds(seconds, windUp),
                );
        }
        //  A common: its coil reaches the strike's start on its release,
        //  in rings 1 and 2 at 1.0 s and in rings 3 and 4 at 0.9 s, and
        //  its strike plays out over the lunge after it.
        for (const [tier, windUp] of [
            [1, 1],
            [2, 1],
            [3, 0.9],
            [4, 0.9],
        ] as const) {
            const common = make(ShadeKind.Shade, tier);
            expect(readCreatureBlowSeconds(common).windUp).toBe(windUp);
            expect(readShadeClipSeconds(common, windUp / 2, 0)).toBe(-1);
            const half = windUp - commonPlant.coilSeconds / 2;
            expect(readShadeClipSeconds(common, half, 0)).toBeCloseTo(
                (tellSeconds - commonStrikeSeconds) / 2,
                6,
            );
            expect(readShadeClipSeconds(common, windUp, 0)).toBeCloseTo(
                tellSeconds - commonStrikeSeconds,
                6,
            );
            expect(
                readShadeClipSeconds(common, windUp + commonStrikeSeconds, 0),
            ).toBeCloseTo(tellSeconds, 6);
        }
    });

    it("plays a common's bite on the lantern as its bite on a player: no clip before the coil, the coil over the wind-up's last 0.4 s, the strike after", () => {
        const world = createGameWorld(game);
        worlds.push(world);
        const authority = requireAuthority(world);
        const biter = spawn(authority, {
            traits: [
                ...createShadeTraits(ShadeKind.Shade, null, 1),
                SiegeShadeTrait({ isFlameBiter: true, wardBlowAtSeconds: 10 }),
            ],
        });
        const { windUp } = blowSeconds.common;
        const coil = tellSeconds - commonStrikeSeconds;
        //  Seconds of game time before the bite lands at 10.
        const at = (before: number) =>
            readShadeClipSeconds(biter, -1, 10 - before);
        expect(at(windUp)).toBe(-1);
        expect(at(commonPlant.coilSeconds + 0.01)).toBe(-1);
        expect(at(commonPlant.coilSeconds)).toBeCloseTo(0, 6);
        expect(at(commonPlant.coilSeconds / 2)).toBeCloseTo(coil / 2, 6);
        expect(at(0)).toBeCloseTo(coil, 6);
        expect(at(-commonStrikeSeconds)).toBeCloseTo(tellSeconds, 6);
    });

    it("plays a common's strike at the lantern whole into its next wind-up after a bite in its run, never on a run's first wind-up", () => {
        const world = createGameWorld(game);
        worlds.push(world);
        const authority = requireAuthority(world);
        const { windUp } = blowSeconds.common;
        const strike = commonStrikeSeconds;
        const { coilSeconds } = commonPlant;
        for (const [isFlameBiter, interval] of [
            [true, flameBiter.intervalSeconds],
            [false, hunterLanternBlow.intervalSeconds],
        ] as const) {
            const common = spawn(authority, {
                traits: [
                    ...createShadeTraits(ShadeKind.Shade, null, 1),
                    SiegeShadeTrait({ isFlameBiter }),
                ],
            });
            const read = (runAt: number, next: number, now: number) => {
                setTrait(authority, common, SiegeShadeTrait, {
                    ...common.get(SiegeShadeTrait)!,
                    wardRunAtSeconds: runAt,
                    wardBlowAtSeconds: next,
                });
                return readShadeClipSeconds(common, -1, now);
            };
            //  The run's first wind-up, at the post from 9 with its first
            //  bite at 10, stands until its coil.
            expect(read(9, 10, 9.3)).toBe(-1);
            //  Its first moment shows no strike from a bite that never was:
            //  where the stored times round a hair over the wind-up, and on
            //  a page drawing a moment behind the room.
            expect(read(1.2, 2.2, 1.2)).toBe(-1);
            expect(read(9, 10, 8.95)).toBe(-1);
            //  The coil starts on its own tick, however the stored times
            //  round: 2.2 - 1.8 reads 0.40000000000000013.
            expect(read(1.2, 2.2, 1.8)).toBeCloseTo(0, 6);
            expect(read(9, 10, 10 - coilSeconds / 2)).toBeCloseTo(
                (tellSeconds - strike) / 2,
                6,
            );
            //  After the bite at 10, 0.9 s before the next, the strike plays
            //  on from the bite rather than stopping for the quiet start.
            const next = 10 + interval;
            expect(read(9, next, next - coilSeconds)).toBeCloseTo(0, 6);
            expect(read(9, next, next - 0.9)).toBeCloseTo(
                readBlowClipSeconds(
                    windUp + interval - 0.9,
                    windUp,
                    strike,
                    coilSeconds,
                ),
                6,
            );
            expect(read(9, next, next - coilSeconds / 2)).toBeCloseTo(
                (tellSeconds - strike) / 2,
                6,
            );
            //  Knocked off the post and back at 20, a new run starts clean.
            expect(read(20, 21, 20.4)).toBe(-1);
        }
    });
});
