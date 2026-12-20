// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import {
    findHitPlace,
    flareGoldFull,
    HeavyKnock,
    heavyKnocks,
    followKnock,
    knockReturnFloor,
    readHitchShare,
    readKnockReturnSpeed,
    weighKnock,
    hitLift,
    holdsKillForCue,
    readFlareStruck,
    wardenFlareSeconds,
    HitSide,
    measureStagger,
    readFlinchSeconds,
    readHitLift,
    readHitReaction,
    readStagger,
    readWoundTier,
    staggerSeconds,
    WoundTier,
} from "../../src/creatures/shadeHits";
import { CreatureZone, readCoreZone } from "../../src/weapons/cores";
import { ShadeKind, shadeCapsules } from "../../src/night/shades";
import { ashenSpeeds } from "../../src/night/table";

//  What a shade shows of a hit, worked out before anything draws it: where
//  the hit stands on its body, which way and how far it staggers, how
//  hurt it reads, and how long a heavy hit checks its advance.

describe("where a hit stands on a shade", () => {
    it("takes the shot's own contact point where the hit carries one", () => {
        const place = findHitPlace(
            {
                kind: ShadeKind.Shade,
                feet: { x: 0, y: 0, z: 0 },
                heading: 0,
                zone: null,
                from: { x: 0, y: 1.5, z: 10 },
                contact: { x: 0.1, y: 0.62, z: 0.3 },
            },
            new Vector3(),
        );
        expect(place.toArray()).toEqual([0.1, 0.62, 0.3]);
    });

    it("stands a weak-spot hit on the common's head, turned to its heading", () => {
        //  Facing +x: the common's front, its -z, turns to +x.
        const place = findHitPlace(
            {
                kind: ShadeKind.Shade,
                feet: { x: 5, y: 1, z: 0 },
                heading: -Math.PI / 2,
                zone: CreatureZone.Core,
                from: null,
            },
            new Vector3(),
        );
        //  The middle of its head's capsule.
        const { at, to = at } = readCoreZone(ShadeKind.Shade);
        expect(place.x).toBeCloseTo(5 - (at.z + to.z) / 2);
        expect(place.y).toBeCloseTo(1 + (at.y + to.y) / 2);
        expect(place.z).toBeCloseTo(0);
    });

    it("stands a hit on the zone as the creature holds it now, where the room set it", () => {
        const place = findHitPlace(
            {
                kind: ShadeKind.Caster,
                feet: { x: 0, y: 0, z: 0 },
                heading: 0,
                zone: "hand",
                from: null,
                zones: [
                    {
                        name: "hand",
                        multiplier: 1,
                        at: { x: 0.4, y: 4, z: -0.2 },
                        radius: 0.1,
                    },
                ],
            },
            new Vector3(),
        );
        expect(place.toArray()).toEqual([0.4, 4, -0.2]);
    });

    it("stands a body hit on the side of the capsule that faces the shooter", () => {
        const { radius, height } = shadeCapsules[ShadeKind.Shade];
        const place = findHitPlace(
            {
                kind: ShadeKind.Shade,
                feet: { x: 0, y: 0, z: 0 },
                heading: 0,
                zone: null,
                from: { x: 0, y: 1.6, z: -12 },
            },
            new Vector3(),
        );
        expect(place.x).toBeCloseTo(0);
        expect(place.z).toBeCloseTo(-radius);
        //  About the capsule's middle.
        expect(place.y / height).toBeGreaterThan(0.25);
        expect(place.y / height).toBeLessThan(0.6);
    });
});

describe("the stagger", () => {
    it("throws a shade away from the shooter, struck on the side that faces the shot", () => {
        //  Facing -z, its right is +x; the shooter stands off to its right.
        const stagger = readStagger({
            feet: { x: 0, z: 0 },
            heading: 0,
            from: { x: 10, z: 0 },
            taken: 10,
            maximum: 30,
            isWeakSpot: false,
        });
        expect(stagger.awayX).toBeCloseTo(-1);
        expect(stagger.awayZ).toBeCloseTo(0);
        expect(stagger.side).toBe(HitSide.Right);
        const left = readStagger({
            feet: { x: 0, z: 0 },
            heading: 0,
            from: { x: -10, z: 0 },
            taken: 10,
            maximum: 30,
            isWeakSpot: false,
        });
        expect(left.side).toBe(HitSide.Left);
    });

    it("staggers a heavier hit further, a weak spot further still, and never past its most", () => {
        const read = (taken: number, isWeakSpot = false) =>
            readStagger({
                feet: { x: 0, z: 0 },
                heading: 0,
                from: { x: 0, z: 10 },
                taken,
                maximum: 100,
                isWeakSpot,
            }).metres;
        expect(read(5)).toBeGreaterThanOrEqual(0.3);
        expect(read(40)).toBeGreaterThan(read(10));
        expect(read(20, true)).toBeGreaterThan(read(20));
        expect(read(400, true)).toBeLessThanOrEqual(0.8);
    });

    it("staggers back along its heading when no shooter stands on the page", () => {
        const stagger = readStagger({
            feet: { x: 0, z: 0 },
            heading: Math.PI / 2,
            from: null,
            taken: 10,
            maximum: 30,
            isWeakSpot: false,
        });
        //  Facing -x, its back is +x.
        expect(stagger.awayX).toBeCloseTo(1);
        expect(stagger.awayZ).toBeCloseTo(0);
    });

    it("goes out and comes home over its seconds", () => {
        expect(measureStagger(-1, 0.5)).toBe(0);
        const samples = Array.from({ length: 101 }, (_, index) =>
            measureStagger((staggerSeconds * index) / 100, 0.5),
        );
        expect(Math.max(...samples)).toBeCloseTo(0.5, 2);
        expect(measureStagger(staggerSeconds, 0.5)).toBe(0);
        //  Out fast, home slower: past its peak by a third of the way.
        expect(measureStagger(staggerSeconds / 3, 0.5)).toBeGreaterThan(
            measureStagger((staggerSeconds * 2) / 3, 0.5),
        );
    });
});

describe("a heavy body's knock", () => {
    /** The heaviest knock a hit throws: its whole health on a weak spot. */
    const heaviest = (knock: HeavyKnock) =>
        weighKnock(
            readStagger({
                feet: { x: 0, z: 0 },
                heading: 0,
                from: { x: 0, z: -10 },
                taken: 900,
                maximum: 900,
                isWeakSpot: true,
            }),
            knock,
        );

    /** Metres a second the knock carries it home at its fastest, and as
     *  it ends, sampled each millisecond. */
    const readHomeSpeeds = (knock: HeavyKnock) => {
        const stagger = heaviest(knock);
        const { seconds } = heavyKnocks[knock];
        const step = 0.001;
        let fastest = 0;
        let last = 0;
        for (let at = 0; at + step < seconds; at += step) {
            const from = measureStagger(at, stagger.metres, seconds, true);
            const to = measureStagger(at + step, stagger.metres, seconds, true);
            const home = (from - to) / step;
            fastest = Math.max(fastest, home);
            last = home;
        }
        return { fastest, last };
    };

    it.each(Object.values(HeavyKnock))(
        "never carries a heavy at its slowed pace faster than its own pace as a %s's knock comes home",
        (knock) => {
            const { fastest } = readHomeSpeeds(knock);
            const { paceShare, hitchSeconds, seconds } = heavyKnocks[knock];
            expect(fastest).toBeGreaterThan(0);
            expect(ashenSpeeds.heavy * paceShare + fastest).toBeLessThanOrEqual(
                ashenSpeeds.heavy,
            );
            //  The room's slowed stretch covers the knock's whole run.
            expect(hitchSeconds).toBeGreaterThanOrEqual(seconds);
        },
    );

    it.each(Object.values(HeavyKnock))(
        "settles a %s's knock home at rest, with no snap at its end",
        (knock) => {
            const { fastest, last } = readHomeSpeeds(knock);
            expect(last).toBeLessThan(fastest * 0.05);
        },
    );

    it.each([
        ["through a stumble's slow", 0.2, 0.1, HeavyKnock.Stumble],
        ["through a glance's slow alone", 0, 0.1, HeavyKnock.Glance],
        ["at a stumble's slow over a glance's", 0.2, 0, HeavyKnock.Stumble],
        ["once both slows end", 0, 0, null],
    ] as const)(
        "keeps a heavy at the slow the room holds it at %s",
        (_, stumbleLeft, glanceLeft, knock) => {
            expect(readHitchShare(stumbleLeft, glanceLeft)).toBe(
                knock === null ? 1 : heavyKnocks[knock].paceShare,
            );
        },
    );

    it.each([
        [
            "through a stumble's slow",
            heavyKnocks[HeavyKnock.Stumble].paceShare,
            1,
        ],
        [
            "through a glance's slow",
            heavyKnocks[HeavyKnock.Glance].paceShare,
            1,
        ],
        ["at its whole pace", 1, 1],
        [
            "stood still through a slam",
            heavyKnocks[HeavyKnock.Glance].paceShare,
            0,
        ],
    ])(
        "brings a knock home beside the room's pace %s, never past its own pace and the floor",
        (_, share, moving) => {
            const pace = ashenSpeeds.heavy;
            const speed = pace * share * moving;
            const home = readKnockReturnSpeed(speed, share, pace);
            expect(home).toBeGreaterThan(0);
            expect(speed + home).toBeCloseTo(pace * (1 + knockReturnFloor), 9);
        },
    );

    it.each([
        ["out, at once", { x: 0.1, z: 0 }, { x: 0.3, z: 0 }, 0.01, 0.3, 0],
        [
            "home within the step",
            { x: 0.1, z: 0 },
            { x: 0.05, z: 0 },
            0.1,
            0.05,
            0,
        ],
        [
            "home past the step, by the step",
            { x: 0.3, z: 0 },
            { x: 0, z: 0 },
            0.1,
            0.2,
            0,
        ],
        [
            "to a new knock's start, by the step",
            { x: 0, z: 0.3 },
            { x: 0, z: 0 },
            0.05,
            0,
            0.25,
        ],
        [
            "back from one side to the other, by the step",
            { x: 0.04, z: 0 },
            { x: -0.04, z: 0 },
            0.01,
            0.03,
            0,
        ],
        [
            "across at the same reach, home by the step",
            { x: 0.04, z: 0 },
            { x: 0, z: 0.04 },
            0.01,
            0.03,
            0.04,
        ],
    ])("draws a knock %s", (_, drawn, target, step, x, z) => {
        followKnock(drawn, target, step);
        expect(drawn.x).toBeCloseTo(x, 9);
        expect(drawn.z).toBeCloseTo(z, 9);
    });

    it("never draws overlapping knocks home faster than the room's slow allows, from any side", () => {
        //  The room's stumble, and each hit's glance in place of the last,
        //  as a page draws them: from the side at the stumble's farthest,
        //  from the other side a moment later, late in its return, and
        //  from the front once both slows end.
        const stumble = { at: 0, awayX: 0, awayZ: 1 };
        const glances = [
            { at: 0.075, awayX: -1, awayZ: 0 },
            { at: 0.15, awayX: 1, awayZ: 0 },
            { at: 0.5, awayX: 0, awayZ: 1 },
            { at: 0.9, awayX: 0, awayZ: -1 },
        ];
        const pace = ashenSpeeds.heavy;
        const frame = 1 / 60;
        const drawn = { x: 0, z: 0 };
        const target = { x: 0, z: 0 };
        const glance = heavyKnocks[HeavyKnock.Glance];
        const stumbled = heavyKnocks[HeavyKnock.Stumble];
        let farthest = 0;
        for (let at = 0; at < 2; at += frame) {
            const out = measureStagger(
                at,
                heaviest(HeavyKnock.Stumble).metres,
                stumbled.seconds,
                true,
            );
            target.x = stumble.awayX * out;
            target.z = stumble.awayZ * out;
            const last = glances.filter((hit) => hit.at <= at).at(-1);
            if (last) {
                const glanced = measureStagger(
                    at - last.at,
                    heaviest(HeavyKnock.Glance).metres,
                    glance.seconds,
                    true,
                );
                target.x += last.awayX * glanced;
                target.z += last.awayZ * glanced;
            }
            farthest = Math.max(farthest, Math.hypot(target.x, target.z));
            const share = readHitchShare(
                stumbled.hitchSeconds - at,
                last ? last.at + glance.hitchSeconds - at : 0,
            );
            const fromX = drawn.x;
            const fromZ = drawn.z;
            const from = Math.hypot(fromX, fromZ);
            followKnock(
                drawn,
                target,
                readKnockReturnSpeed(pace * share, share, pace) * frame,
            );
            //  The step's share toward its feet, on the drawn body itself.
            const home =
                from > 0
                    ? -((drawn.x - fromX) * fromX + (drawn.z - fromZ) * fromZ) /
                      from
                    : 0;
            expect(home / frame + pace * share).toBeLessThanOrEqual(
                pace * (1 + knockReturnFloor) + 1e-9,
            );
            expect(Math.hypot(drawn.x, drawn.z)).toBeLessThanOrEqual(
                farthest * 1.5,
            );
        }
        //  Home within a second of the last knock.
        expect(Math.hypot(drawn.x, drawn.z)).toBeLessThan(1e-9);
    });

    it("settles a knock while the room stands the creature still", () => {
        const drawn = { x: 0, z: 0.05 };
        const frame = 1 / 60;
        const share = heavyKnocks[HeavyKnock.Glance].paceShare;
        for (let at = 0; at < 0.5; at += frame)
            followKnock(
                drawn,
                { x: 0, z: 0 },
                readKnockReturnSpeed(0, share, ashenSpeeds.heavy) * frame,
            );
        expect(Math.hypot(drawn.x, drawn.z)).toBe(0);
    });

    it("knocks a stumble farther than a glance, both short of a common's", () => {
        const stumble = heaviest(HeavyKnock.Stumble).metres;
        const glance = heaviest(HeavyKnock.Glance).metres;
        expect(stumble).toBeGreaterThan(glance * 3);
        expect(stumble).toBeLessThan(0.4);
    });
});

describe("how hurt a shade reads", () => {
    it("steps from whole to torn to failing at each third of its health", () => {
        expect(readWoundTier(30, 30)).toBe(WoundTier.Whole);
        expect(readWoundTier(21, 30)).toBe(WoundTier.Whole);
        expect(readWoundTier(20, 30)).toBe(WoundTier.Torn);
        expect(readWoundTier(11, 30)).toBe(WoundTier.Torn);
        expect(readWoundTier(10, 30)).toBe(WoundTier.Failing);
        expect(readWoundTier(1, 30)).toBe(WoundTier.Failing);
    });
});

describe("the flinch that checks a shade's advance", () => {
    it("holds a shade a moment on a hit that takes a quarter of its health, longer on a heavy one or a weak spot", () => {
        expect(readFlinchSeconds(5, 60, false)).toBe(0);
        const light = readFlinchSeconds(20, 60, false);
        expect(light).toBeGreaterThan(0);
        expect(readFlinchSeconds(40, 60, false)).toBeGreaterThan(light);
        expect(readFlinchSeconds(20, 60, true)).toBeGreaterThan(light);
    });

    it("never flinches a breaker under a revolver's hit", () => {
        expect(readFlinchSeconds(20, 360, false)).toBe(0);
        expect(readFlinchSeconds(40, 360, true)).toBe(0);
    });
});

describe("what a hit does to a creature's blow", () => {
    const thrower = {
        kind: ShadeKind.Caster,
        maximum: 40,
        isWeakSpot: false,
        isWindingUp: true,
        isResting: false,
        isBraced: false,
    };
    const broken = {
        isBroken: true,
        isPushedBack: false,
        isBraced: true,
        startsRest: true,
    };
    const shrugged = {
        isBroken: false,
        holdSeconds: 0,
        isPushedBack: false,
        startsRest: false,
    };

    //  The report's examples: each row a thrower's health, the hit and
    //  what the room does with its throw.
    it.each([
        ["a level-5 revolver body hit", 40, 10, false, true, 0.3],
        ["a level-5 revolver head hit", 40, 20, true, true, 0.6],
        ["a level-6 revolver body hit", 180, 10, false, false, 0],
        ["a level-6 revolver head hit", 180, 20, true, true, 0.3],
        ["a level-6 double-action body hit", 180, 20, false, false, 0],
        ["a level-6 blackwood revolver body hit", 180, 50, false, true, 0.3],
        ["a level-6 single-shot rifle body hit", 180, 120, false, true, 0.6],
        ["a level-9 blackwood revolver body hit", 450, 50, false, false, 0],
        ["a level-9 blackwood rifle body hit", 450, 300, false, true, 0.6],
    ] as const)(
        "breaks a thrower's throw on a head hit or a quarter of its health: %s",
        (_, maximum, taken, isWeakSpot, isBroken, holdSeconds) => {
            const reaction = readHitReaction({
                ...thrower,
                maximum,
                taken,
                isWeakSpot,
            });
            expect(reaction).toEqual(
                isBroken
                    ? { ...broken, holdSeconds }
                    : { ...shrugged, isBraced: false },
            );
        },
    );

    it("throws a braced thrower's next brand through every hit", () => {
        for (const [taken, isWeakSpot] of [
            [10, false],
            [20, true],
            [30, false],
        ] as const)
            expect(
                readHitReaction({
                    ...thrower,
                    taken,
                    isWeakSpot,
                    isBraced: true,
                }),
            ).toEqual({ ...shrugged, isBraced: true });
    });

    it("breaks a throw early and late in its wind-up alike, inside a flinch's rest too", () => {
        expect(
            readHitReaction({ ...thrower, taken: 10, isResting: true }),
        ).toEqual({ ...broken, holdSeconds: 0.3 });
    });

    it("flinches a thrower out of its throw by the flinch's shares, keeping its brace", () => {
        const running = { ...thrower, isWindingUp: false, isBraced: true };
        expect(readHitReaction({ ...running, taken: 5 })).toEqual({
            ...shrugged,
            isBraced: true,
        });
        expect(readHitReaction({ ...running, taken: 10 })).toEqual({
            isBroken: true,
            holdSeconds: 0.3,
            isPushedBack: false,
            isBraced: true,
            startsRest: true,
        });
        expect(
            readHitReaction({ ...running, taken: 10, isResting: true }),
        ).toEqual({ ...shrugged, isBraced: true });
    });

    it("cancels a common's bite and pushes it back on any hit in its tell", () => {
        const common = {
            ...thrower,
            kind: ShadeKind.Shade,
            maximum: 300,
            taken: 1,
            isResting: true,
        };
        expect(readHitReaction(common)).toEqual({
            isBroken: true,
            holdSeconds: 0.3,
            isPushedBack: true,
            isBraced: false,
            startsRest: false,
        });
        expect(readHitReaction({ ...common, taken: 0 })).toEqual({
            ...shrugged,
            isBraced: false,
        });
    });

    it("breaks a heavy's blow by the flinch's shares, once a rest", () => {
        const heavy = {
            ...thrower,
            kind: ShadeKind.Breaker,
            maximum: 360,
        };
        expect(readHitReaction({ ...heavy, taken: 20 })).toEqual({
            ...shrugged,
            isBraced: false,
        });
        expect(readHitReaction({ ...heavy, taken: 100 })).toEqual({
            isBroken: true,
            holdSeconds: 0.3,
            isPushedBack: false,
            isBraced: false,
            startsRest: true,
        });
        expect(
            readHitReaction({ ...heavy, taken: 100, isResting: true }),
        ).toEqual({ ...shrugged, isBraced: false });
    });
});

it("holds every kind's kill for its sound but the warden's, which starts at once", () => {
    for (const kind of Object.values(ShadeKind))
        expect(holdsKillForCue(kind), kind).toBe(kind !== ShadeKind.Warden);
});

describe("the crack's answer to a hit", () => {
    it("writes a weak spot's lift above zero and a body hit's below, and keeps the warden's own: no lift, and its gold full through a third of its flare", () => {
        expect(readFlareStruck(1, true, ShadeKind.Shade)).toBeCloseTo(
            hitLift.weakSpot,
        );
        expect(readFlareStruck(1, false, ShadeKind.Caster)).toBeCloseTo(
            -hitLift.body,
        );
        expect(readFlareStruck(1, false, ShadeKind.Warden)).toBe(0);
        //  The shader's gold is the record over `flareGoldFull`.
        expect(readFlareStruck(1, true, ShadeKind.Warden)).toBe(flareGoldFull);
        expect(
            readFlareStruck(2 / 3, true, ShadeKind.Warden) / flareGoldFull,
        ).toBeCloseTo(1);
        expect(
            readFlareStruck(0.4, true, ShadeKind.Warden) / flareGoldFull,
        ).toBeCloseTo(0.6);
        expect(wardenFlareSeconds).toBe(0.25);
    });

    it("lifts the crack at once to its most on the hit's first frame, a weak spot's stronger than a body hit's", () => {
        expect(readHitLift(1, false)).toBeCloseTo(hitLift.body);
        expect(readHitLift(1, true)).toBeCloseTo(hitLift.weakSpot);
        expect(hitLift.weakSpot).toBeGreaterThan(1.5 * hitLift.body);
    });

    it("holds most of its light over the flare's first fifth, then falls away to none", () => {
        //  The share of the flare left: 1 as it starts, 0 as it ends.
        expect(readHitLift(0.8, false)).toBeGreaterThan(0.85 * hitLift.body);
        expect(readHitLift(0.5, false)).toBeCloseTo(0.5 * hitLift.body);
        expect(readHitLift(0.1, false)).toBeLessThan(0.05 * hitLift.body);
        expect(readHitLift(0, true)).toBe(0);
        for (let left = 0.05; left <= 1; left += 0.05)
            expect(readHitLift(left, true)).toBeGreaterThan(
                readHitLift(left - 0.05, true),
            );
    });

    it("burns a weak spot's fire full gold over the flare's first third, as the share of the lift the shader reads it from", () => {
        expect(readHitLift(2 / 3, true)).toBeCloseTo(flareGoldFull);
        expect(readHitLift(0.9, true)).toBeGreaterThan(flareGoldFull);
    });
});
