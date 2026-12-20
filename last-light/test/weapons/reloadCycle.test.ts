// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    LoadKind,
    weaponData,
    WeaponId,
    weaponIds,
} from "../../src/weapons/arms";
import {
    advanceReload,
    createHand,
    pullTrigger,
    PullResult,
    startReload,
    type GunHand,
} from "../../src/weapons/hand";

//  The reload inside a gun's cycle, on the page's hand: no pattern of
//  presses fires a gun faster than emptying its magazine and reloading at
//  once. A reload starts as the cycle ends, and on the press only where it
//  fills an empty magazine in one motion.

/** Seconds a tick lasts: the page's hand runs on 60 Hz frames. */
const tick = 1 / 60;

/** How a player works the trigger and the reload key. */
enum Hand {
    /** Fires whenever it can, and reloads on the press as the gun
     *  empties: the most fire the rule gives. */
    Quick = "quick",
    /** Taps a reload after every shot that leaves rounds in, and fires
     *  only once that reload has run whole. */
    TopUp = "top-up",
    /** Fires as soon as a single round is in, and reloads as it
     *  empties. */
    SingleRound = "single-round",
    /** Pulls the trigger on the empty gun to reload, which waits out the
     *  last cycle. */
    Slow = "slow",
}

/** The damage a second `gun` deals over `seconds` worked by `style`, long
 *  enough that the full magazine it starts with counts for little, with
 *  the free round's endless bag, every shot a body hit. */
function measureFire(gun: WeaponId, style: Hand, seconds = 600) {
    const hand = createHand(gun);
    const { magazine } = weaponData[gun].rounds;
    hand.loaded = magazine;
    let shots = 0;
    for (let step = 0; step * tick < seconds; step++) {
        const now = step * tick;
        advanceReload(hand, now, Infinity);
        const isReadyToFire =
            style === Hand.SingleRound
                ? hand.reload === null || hand.loaded > 0
                : hand.reload === null;
        if (isReadyToFire && pullTrigger(hand, now) === PullResult.Fired) {
            shots++;
            if (hand.loaded === 0) {
                if (style !== Hand.Slow) startReload(hand, now, Infinity);
            } else if (style === Hand.TopUp) startReload(hand, now, Infinity);
        } else if (style === Hand.Slow && hand.loaded === 0 && !hand.reload) {
            if (pullTrigger(hand, now) === PullResult.Empty)
                startReload(hand, now, Infinity);
        }
    }
    return (shots * weaponData[gun].weapon.damage) / seconds;
}

const guns = weaponIds;

describe("a reload inside the cycle", () => {
    it.each(guns)(
        "fires %s no faster by a top-up or a single round than by a reload on the press when empty",
        (gun) => {
            const quick = measureFire(gun, Hand.Quick);
            expect(measureFire(gun, Hand.TopUp)).toBeLessThanOrEqual(
                quick * 1.01,
            );
            expect(measureFire(gun, Hand.SingleRound)).toBeLessThanOrEqual(
                quick * 1.01,
            );
            expect(measureFire(gun, Hand.Slow)).toBeLessThanOrEqual(quick);
        },
    );

    it("keeps the start revolver at the bench's slow hand, 8.3 a second, where a top-up gave 12.5", () => {
        for (const style of [Hand.Quick, Hand.Slow, Hand.TopUp])
            expect(measureFire(WeaponId.Revolver, style)).toBeCloseTo(8.3, 0);
    });

    it("loads the first rifle's clip on the press that empties it, with no wait for its bolt", () => {
        //  Three rounds on the 1.5 s bolt and a 2.4 s clip: 360 in 5.4 s.
        expect(measureFire(WeaponId.SingleShotRifle, Hand.Quick)).toBeCloseTo(
            360 / 5.4,
            0,
        );
        const hand = createHand(WeaponId.SingleShotRifle);
        hand.loaded = 1;
        expect(pullTrigger(hand, 10)).toBe(PullResult.Fired);
        expect(startReload(hand, 10, Infinity)).toBe(true);
        expect(hand.reload?.nextAt).toBeCloseTo(10 + 2.4);
    });

    it("starts a reload asked for inside the cycle as the cycle ends, on a magazine with rounds left or one loaded by hand", () => {
        for (const loaded of [6, 1]) {
            const hand = createHand(WeaponId.Revolver);
            hand.loaded = loaded;
            expect(pullTrigger(hand, 10)).toBe(PullResult.Fired);
            expect(startReload(hand, 10.1, Infinity)).toBe(true);
            expect(hand.reload?.nextAt).toBeCloseTo(10 + 0.8 + 0.4);
        }
    });

    it("loads a speedloader and a clip whole on the press when empty", () => {
        for (const gun of [WeaponId.BlackwoodRevolver, WeaponId.Rifle]) {
            const hand: GunHand = createHand(gun);
            const { rounds } = weaponData[gun];
            hand.loaded = 1;
            pullTrigger(hand, 10);
            expect(startReload(hand, 10, Infinity)).toBe(true);
            const seconds =
                rounds.load === LoadKind.Clip
                    ? rounds.clipSeconds
                    : rounds.load === LoadKind.Speedloader
                      ? rounds.loaderSeconds
                      : 0;
            expect(hand.reload?.nextAt).toBeCloseTo(10 + seconds);
        }
    });
});
