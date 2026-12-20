// @vitest-environment node
import { describe, expect, it } from "vitest";
import { HitTier } from "../../../src/ball/hitTier";
import {
    airRing,
    bookRumble,
    ContactKind,
    landingLight,
    landingMarkerScale,
    readCameraKick,
    readContactLook,
    readFlightGlow,
    readGlowShare,
    isRumbleFree,
    readHitRumble,
    readStrikeRumble,
    readCarRumble,
    readLandingRumble,
    readLandingTier,
    readRumble,
    RumbleEvent,
} from "../../../src/views/ball/hitLook";
import { tuningDefaults } from "../../../src/tuning/defaults";

//  What each tier of hit shows and plays, as tables.

describe("readContactLook", () => {
    it("puffs a light touch for 40 ms at the base life with no sparks", () => {
        const look = readContactLook(HitTier.Light, 1, false);
        expect(look.kind).toBe(ContactKind.Puff);
        expect(look.seconds).toBeCloseTo(0.04);
        expect(look.sparks).toBe(0);
        expect(look.glints).toBe(0);
        expect(look.hasRing).toBe(false);
    });

    it("flashes a medium hit as light for 0.1 s at most: a core about a ball wide, a faint halo, sparks and glints, no ring", () => {
        const soft = readContactLook(HitTier.Medium, 0, false);
        const hard = readContactLook(HitTier.Medium, 1, false);
        expect(soft.kind).toBe(ContactKind.Flash);
        expect(soft.seconds).toBeLessThanOrEqual(0.1);
        expect(soft.coreWidths).toBeGreaterThan(0.8);
        expect(hard.coreWidths).toBeLessThanOrEqual(1.2);
        expect(hard.widths).toBeLessThan(1.6);
        expect(soft.sparks).toBe(8);
        expect(hard.sparks).toBe(12);
        expect(soft.glints).toBe(6);
        expect(hard.glints).toBe(10);
        expect(hard.hasRing).toBe(false);
    });

    it("cracks a heavy hit with a tight white-hot core, so the ball shows round it, and many tiny sparks and glints", () => {
        const soft = readContactLook(HitTier.Heavy, 0, false);
        const hard = readContactLook(HitTier.Heavy, 1, false);
        expect(soft.coreWidths).toBeCloseTo(1.4);
        expect(hard.coreWidths).toBeCloseTo(1.8);
        expect(hard.coreSeconds).toBeLessThan(0.1);
        expect(soft.sparks).toBe(16);
        expect(hard.sparks).toBe(24);
        expect(soft.glints).toBe(18);
        expect(hard.glints).toBe(28);
        expect(soft.hasRing).toBe(true);
    });

    it("keeps the halo round the core faint and short, light's tinted edge and not a haze", () => {
        for (const tier of [HitTier.Medium, HitTier.Heavy])
            for (const hardness of [0, 1]) {
                const look = readContactLook(tier, hardness, false);
                expect(look.widths).toBeLessThanOrEqual(look.coreWidths * 1.4);
                expect(look.brightness).toBeLessThan(look.coreBrightness / 4);
                expect(look.seconds).toBeLessThanOrEqual(0.1);
            }
    });

    it("steps a medium contact well under a heavy one", () => {
        const medium = readContactLook(HitTier.Medium, 1, false);
        const heavy = readContactLook(HitTier.Heavy, 0, false);
        expect(medium.coreWidths).toBeLessThan(heavy.coreWidths / 1.15);
        expect(medium.coreSeconds).toBeLessThanOrEqual(heavy.coreSeconds);
        expect(medium.coreBrightness).toBeLessThan(heavy.coreBrightness);
        expect(medium.glints).toBeLessThan(heavy.glints);
        expect(medium.sparks).toBeLessThan(heavy.sparks);
    });

    it("lights the sand and the car at a hit, a medium one at under half a heavy one's, and a light touch not at all", () => {
        const light = readContactLook(HitTier.Light, 1, false);
        const medium = readContactLook(HitTier.Medium, 1, false);
        const heavy = readContactLook(HitTier.Heavy, 0, false);
        expect(light.light).toBe(0);
        expect(heavy.light).toBeGreaterThanOrEqual(45);
        expect(medium.light).toBeGreaterThan(0);
        expect(medium.light).toBeLessThan(heavy.light / 2);
        expect(heavy.lightSeconds).toBeLessThanOrEqual(0.2);
    });

    it("throws half the sparks and glints at Low", () => {
        const [high, low] = [
            readContactLook(HitTier.Heavy, 1, false),
            readContactLook(HitTier.Heavy, 1, true),
        ];
        expect(low.sparks).toBe(Math.round(high.sparks / 2));
        expect(low.glints).toBe(Math.round(high.glints / 2));
    });
});

describe("a heavy hit's air ring", () => {
    it("is gone in a quarter second", () => {
        expect(airRing.seconds).toBeLessThanOrEqual(0.25);
    });
});

describe("the lit flight's glow", () => {
    it("lasts 0.6 s at no heat and a second where whole after a heavy hit, gone well before a long flight lands", () => {
        expect(readFlightGlow(0, HitTier.Heavy).lifeSeconds).toBeCloseTo(0.6);
        expect(readFlightGlow(1, HitTier.Heavy).lifeSeconds).toBeCloseTo(1);
    });

    it("trails two of the ball's widths at no heat and three where whole after a heavy hit, its rim wider as it heats", () => {
        const [cool, hot] = [
            readFlightGlow(0, HitTier.Heavy),
            readFlightGlow(1, HitTier.Heavy),
        ];
        expect(cool.tailWidths).toBeCloseTo(2);
        expect(hot.tailWidths).toBeCloseTo(3);
        expect(hot.rimScale).toBeGreaterThan(cool.rimScale);
        expect(cool.rimScale).toBeGreaterThan(1);
        expect(hot.brightness).toBeGreaterThan(cool.brightness);
        expect(hot.sparks).toBeGreaterThan(cool.sparks);
    });

    it("glows after a medium hit at 40 to 60% of a middling heavy one's brightness, for 0.35 to 0.45 s", () => {
        const heavy = readFlightGlow(0.5, HitTier.Heavy);
        for (const heat of [0, 0.5, 1]) {
            const medium = readFlightGlow(heat, HitTier.Medium);
            expect(medium.lifeSeconds).toBeGreaterThanOrEqual(0.35);
            expect(medium.lifeSeconds).toBeLessThanOrEqual(0.45);
            expect(medium.brightness / heavy.brightness).toBeGreaterThanOrEqual(
                0.4,
            );
            expect(medium.brightness / heavy.brightness).toBeLessThanOrEqual(
                0.6,
            );
            expect(medium.rimScale).toBeGreaterThan(1);
            expect(medium.rimScale).toBeLessThan(
                readFlightGlow(0, HitTier.Heavy).rimScale,
            );
            expect(medium.tailWidths).toBeLessThan(heavy.tailWidths);
            expect(medium.sparks).toBeGreaterThan(0);
            expect(medium.sparks).toBeLessThan(
                readFlightGlow(0, HitTier.Heavy).sparks,
            );
        }
    });

    it("is whole until its last 0.3 s, then eases out to nothing at its life", () => {
        expect(readGlowShare(0, 1)).toBe(1);
        expect(readGlowShare(0.7, 1)).toBe(1);
        const [early, late] = [readGlowShare(0.8, 1), readGlowShare(0.95, 1)];
        expect(early).toBeLessThan(1);
        expect(late).toBeLessThan(early);
        expect(late).toBeGreaterThan(0);
        expect(readGlowShare(1, 1)).toBe(0);
        expect(readGlowShare(1.5, 1)).toBe(0);
    });

    it("keeps a medium hit's short glow whole for most of its life rather than easing out from the start", () => {
        const { lifeSeconds } = readFlightGlow(0, HitTier.Medium);
        expect(readGlowShare(0.25, lifeSeconds)).toBe(1);
        expect(readGlowShare(lifeSeconds - 0.05, lifeSeconds)).toBeGreaterThan(
            0,
        );
        expect(readGlowShare(lifeSeconds, lifeSeconds)).toBe(0);
    });
});

describe("a heavy landing's light", () => {
    it("starts outside the landing marker's ring and runs out past it", () => {
        const marker = 2 * landingMarkerScale;
        expect(landingLight.flash.swell.from).toBeGreaterThanOrEqual(marker);
        expect(landingLight.ring.swell.from).toBeGreaterThanOrEqual(marker);
        expect(landingLight.ring.swell.to).toBeGreaterThan(
            landingLight.flash.swell.to,
        );
        expect(landingLight.flash.seconds).toBeLessThan(
            landingLight.ring.seconds,
        );
    });

    it("whites out the touchdown for under 0.1 s, brighter than the marker's ring and the light round it", () => {
        const { touchdown, flash, ring } = landingLight;
        expect(touchdown.seconds).toBeLessThan(0.1);
        expect(touchdown.brightness).toBeGreaterThan(flash.brightness);
        expect(touchdown.brightness).toBeGreaterThan(ring.brightness);
        expect(touchdown.widths).toBeGreaterThanOrEqual(1.2);
        expect(touchdown.widths).toBeLessThanOrEqual(2);
    });
});

describe("the pad's rumble", () => {
    it.each([
        //  [event, seconds, strong motor, weak motor]: long enough for a
        //  rumble motor to spin up, about 40 to 50 ms, the hard landing and
        //  a hull's strike under the hits, and the boost's start the lightest.
        [RumbleEvent.BoostStart, 0.06, 0.15, 0.3],
        [RumbleEvent.HullStrike, 0.07, 0.3, 0.5],
        [RumbleEvent.MediumHit, 0.08, 0.4, 0.65],
        [RumbleEvent.HeavyHit, 0.15, 1, 0.75],
        [RumbleEvent.HardLanding, 0.07, 0.25, 0.45],
    ] as const)(
        "rumbles %s for its time and strengths",
        (event, seconds, strong, weak) => {
            expect(readRumble(event)).toEqual({
                durationSeconds: seconds,
                strong,
                weak,
            });
        },
    );

    it("leaves a light touch still and rumbles a medium and a heavy hit", () => {
        expect(readHitRumble(HitTier.Light)).toBeNull();
        expect(readHitRumble(HitTier.Medium)).toBe(RumbleEvent.MediumHit);
        expect(readHitRumble(HitTier.Heavy)).toBe(RumbleEvent.HeavyHit);
    });

    it.each([
        [5.2, null],
        [6.9, null],
        [7, RumbleEvent.HardLanding],
        [12, RumbleEvent.HardLanding],
    ] as const)(
        "rumbles the player's own car landing at %d m/s as %s: a plain jump's 5.2 m/s lands still",
        (speed, event) => {
            expect(readLandingRumble(speed)).toBe(event);
        },
    );

    it.each([
        [3, null],
        [6.9, null],
        [7, RumbleEvent.HullStrike],
        [20, RumbleEvent.HullStrike],
    ] as const)(
        "rumbles the player's own car striking a wall, the floor or the net's barrier at %d m/s as %s",
        (speed, event) => {
            expect(readStrikeRumble(speed)).toBe(event);
        },
    );

    it.each([
        [0, 0, false, null],
        [0, 0, true, RumbleEvent.BoostStart],
        [6.9, 6.9, true, RumbleEvent.BoostStart],
        [8, 0, true, RumbleEvent.HardLanding],
        [8, 9, true, RumbleEvent.HullStrike],
    ] as const)(
        "rumbles a frame with a %d m/s landing, a %d m/s strike and the boost lit %s as %s, the strongest",
        (touchdown, strike, isLit, event) => {
            expect(
                readCarRumble({
                    touchdown,
                    hullStrikeSpeed: strike,
                    wasBoostLit: isLit,
                }),
            ).toBe(event);
        },
    );

    it.each([
        //  [what plays and when it ends, the next, now, plays the next]
        ["nothing", null, RumbleEvent.HardLanding, 1, true],
        [
            "a heavy hit",
            { event: RumbleEvent.HeavyHit, endsAt: 1.15 },
            RumbleEvent.HardLanding,
            1.05,
            false,
        ],
        [
            "a heavy hit that ended",
            { event: RumbleEvent.HeavyHit, endsAt: 1.15 },
            RumbleEvent.HardLanding,
            1.15,
            true,
        ],
        [
            "a hard landing",
            { event: RumbleEvent.HardLanding, endsAt: 1.07 },
            RumbleEvent.HeavyHit,
            1.02,
            true,
        ],
        [
            "a medium hit, with another",
            { event: RumbleEvent.MediumHit, endsAt: 1.08 },
            RumbleEvent.MediumHit,
            1.04,
            true,
        ],
        [
            "a medium hit, with a hard landing",
            { event: RumbleEvent.MediumHit, endsAt: 1.08 },
            RumbleEvent.HardLanding,
            1.04,
            false,
        ],
        [
            "a hard landing, with the boost's start",
            { event: RumbleEvent.HardLanding, endsAt: 1.07 },
            RumbleEvent.BoostStart,
            1.02,
            false,
        ],
        [
            "the boost's start, with a hard landing",
            { event: RumbleEvent.BoostStart, endsAt: 1.06 },
            RumbleEvent.HardLanding,
            1.02,
            true,
        ],
        [
            "a hard landing, with a hull's strike",
            { event: RumbleEvent.HardLanding, endsAt: 1.07 },
            RumbleEvent.HullStrike,
            1.02,
            true,
        ],
        [
            "a hull's strike, with a medium hit",
            { event: RumbleEvent.HullStrike, endsAt: 1.07 },
            RumbleEvent.MediumHit,
            1.02,
            true,
        ],
        [
            "a medium hit, with a hull's strike",
            { event: RumbleEvent.MediumHit, endsAt: 1.08 },
            RumbleEvent.HullStrike,
            1.04,
            false,
        ],
    ] as const)(
        "over %s, plays the next only where it is no weaker than what still plays",
        (_, playing, next, now, plays) => {
            expect(isRumbleFree(playing, next, now)).toBe(plays);
        },
    );
});

describe("bookRumble", () => {
    it("books nothing for a rumble the pad does not take, so a weaker one plays after it", () => {
        //  A heavy hit with the keys preferred: the pad plays nothing, so a
        //  hard landing on the pad 50 ms later plays.
        const heavy = bookRumble(null, RumbleEvent.HeavyHit, 1, false);
        expect(heavy).toEqual({ playing: null, isStarted: false });
        const landing = bookRumble(
            heavy.playing,
            RumbleEvent.HardLanding,
            1.05,
            true,
        );
        expect(landing.isStarted).toBe(true);
        expect(landing.playing?.event).toBe(RumbleEvent.HardLanding);
        expect(landing.playing?.endsAt).toBeCloseTo(1.12, 9);
    });

    it("clears a booked rumble the pad stopped taking", () => {
        //  A heavy hit plays, then the player turns to the keys: the pad's
        //  motors stop, so nothing stays booked.
        const heavy = bookRumble(null, RumbleEvent.HeavyHit, 1, true);
        const off = bookRumble(
            heavy.playing,
            RumbleEvent.HardLanding,
            1.05,
            false,
        );
        expect(off).toEqual({ playing: null, isStarted: false });
    });

    it("waits a weaker rumble out under a stronger one the pad plays", () => {
        const heavy = bookRumble(null, RumbleEvent.HeavyHit, 1, true);
        const landing = bookRumble(
            heavy.playing,
            RumbleEvent.HardLanding,
            1.05,
            true,
        );
        expect(landing.isStarted).toBe(false);
        expect(landing.playing).toBe(heavy.playing);
    });
});

describe("readLandingTier", () => {
    it("reads the ball's speed into the sand by the tuning's landing cut points", () => {
        const { landingMediumSpeed: medium, landingHeavySpeed: heavy } =
            tuningDefaults;
        expect(readLandingTier(medium - 0.1, tuningDefaults)).toBe(
            HitTier.Light,
        );
        expect(readLandingTier(medium, tuningDefaults)).toBe(HitTier.Medium);
        expect(readLandingTier(heavy, tuningDefaults)).toBe(HitTier.Heavy);
    });
});

describe("the heavy hit's accents", () => {
    it("kicks the camera to its peak inside 25 ms and back by 0.1 s", () => {
        //  0.4°, the heavy hit's accent.
        const peak = 0.4;
        expect(readCameraKick(0, true)).toBe(0);
        expect(readCameraKick(0.025, true)).toBeCloseTo(peak);
        expect(readCameraKick(0.06, true)).toBeGreaterThan(0);
        expect(readCameraKick(0.06, true)).toBeLessThan(peak);
        expect(readCameraKick(0.1, true)).toBe(0);
        expect(readCameraKick(-0.01, true)).toBe(0);
    });

    it("kicks no camera whose player turned camera shake off", () => {
        for (const age of [0.01, 0.025, 0.06])
            expect(readCameraKick(age, false)).toBe(0);
    });
});

describe("a hit's look by its strength", () => {
    //  Today's lives at the base life, and the setting's share of them.
    it.for([
        { life: 1, puff: 0.04, halo: 0.1, ring: 0.24 },
        { life: 1.5, puff: 0.06, halo: 0.15, ring: 0.36 },
        { life: 0.5, puff: 0.02, halo: 0.05, ring: 0.12 },
    ])(
        "lasts a puff $puff s, a halo $halo s and a smash's ring $ring s at a life of $life",
        ({ life, puff, halo, ring }) => {
            expect(
                readContactLook(HitTier.Light, 0.5, false, life).seconds,
            ).toBeCloseTo(puff, 6);
            const heavy = readContactLook(HitTier.Heavy, 0.5, false, life);
            expect(heavy.seconds).toBeCloseTo(halo, 6);
            expect(heavy.ringSeconds).toBeCloseTo(ring, 6);
            expect(
                readContactLook(HitTier.Medium, 0.5, false, life).ringSeconds,
            ).toBe(0);
        },
    );

    //  A touch puffs small and pale, a solid hit bursts in a lighter tint
    //  of the side's colour, and only a smash burns in the full colour.
    it.for([
        { tier: HitTier.Light, kind: ContactKind.Puff, pale: [0.7, 0.9] },
        { tier: HitTier.Medium, kind: ContactKind.Flash, pale: [0.3, 0.6] },
        { tier: HitTier.Heavy, kind: ContactKind.Flash, pale: [0, 0] },
    ])(
        "draws a $tier hit as a $kind of its own paleness",
        ({ tier, kind, pale }) => {
            for (const hardness of [0, 1]) {
                const look = readContactLook(tier, hardness, false);
                expect(look.kind).toBe(kind);
                expect(look.pale).toBeGreaterThanOrEqual(pale[0] ?? 0);
                expect(look.pale).toBeLessThanOrEqual(pale[1] ?? 0);
            }
        },
    );

    it("grows the burst and its life with the strength, a touch's puff under a solid hit's halo under a smash's", () => {
        const looks = [HitTier.Light, HitTier.Medium, HitTier.Heavy].map(
            (tier) => readContactLook(tier, 0.5, false),
        );
        const [light, medium, heavy] = looks;
        expect(light?.widths).toBeLessThan(medium?.widths ?? 0);
        expect(medium?.widths).toBeLessThan(heavy?.widths ?? 0);
        expect(light?.seconds).toBeLessThan(medium?.seconds ?? 0);
        expect(medium?.coreSeconds).toBeLessThanOrEqual(
            heavy?.coreSeconds ?? 0,
        );
        //  A harder touch puffs larger.
        expect(readContactLook(HitTier.Light, 1, false).widths).toBeGreaterThan(
            readContactLook(HitTier.Light, 0, false).widths,
        );
    });

    it.for([HitTier.Light, HitTier.Medium, HitTier.Heavy])(
        "lasts the tuning's share of its base life at a %s hit, 1.5 by default",
        (tier) => {
            const life = tuningDefaults.hitEffectLife;
            expect(life).toBe(1.5);
            const base = readContactLook(tier, 0.5, false);
            const long = readContactLook(tier, 0.5, false, life);
            expect(long.seconds).toBeCloseTo(base.seconds * life, 6);
            expect(long.coreSeconds).toBeCloseTo(base.coreSeconds * life, 6);
            expect(long.lightSeconds).toBeCloseTo(base.lightSeconds * life, 6);
            expect(long.ringSeconds).toBeCloseTo(base.ringSeconds * life, 6);
            if (tier !== HitTier.Light)
                expect(readFlightGlow(0.5, tier, life).lifeSeconds).toBeCloseTo(
                    readFlightGlow(0.5, tier).lifeSeconds * life,
                    6,
                );
        },
    );

    it("tints a solid hit's glow paler than a smash's, in the side's colour all the same", () => {
        expect(readFlightGlow(0.5, HitTier.Medium).pale).toBeGreaterThan(0.3);
        expect(readFlightGlow(1, HitTier.Heavy).pale).toBe(0);
    });
});
