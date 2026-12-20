// @vitest-environment node
import { describe, expect, it } from "vitest";
import { RoundKind, weaponData, WeaponId } from "../../src/weapons/arms";
import { composeDrawnAmmo } from "../../src/weapons/WeaponBar";
import { createHand, settleHand } from "../../src/weapons/hand";
import { takeFirstCount } from "../../src/weapons/pageGuns";

//  The revolver's card as the loading screen lifts: the gun's real rounds,
//  or no count until the page holds them, never 0 for a loaded gun.

describe("composeDrawnAmmo", () => {
    const page = {
        drawn: WeaponId.Revolver,
        reserve: Infinity,
        isReloading: false,
        kind: RoundKind.Plain,
    };

    it("draws no count for a drawn gun whose rounds the page does not hold yet", () => {
        expect(
            composeDrawnAmmo({ ...page, loaded: undefined }, false),
        ).toBeNull();
    });

    it("draws the gun's real rounds once the page holds them, an empty gun's 0 too", () => {
        const magazine = weaponData[WeaponId.Revolver].rounds.magazine;
        expect(composeDrawnAmmo({ ...page, loaded: 6 }, false)).toMatchObject({
            loaded: 6,
            magazine,
        });
        expect(composeDrawnAmmo({ ...page, loaded: 0 }, false)?.loaded).toBe(0);
    });

    it("names the kind loaded only once the player carries a second kind", () => {
        expect(
            composeDrawnAmmo({ ...page, loaded: 6 }, false)?.ammoType,
        ).toBeUndefined();
        expect(composeDrawnAmmo({ ...page, loaded: 6 }, true)?.ammoType).toBe(
            "Plain",
        );
    });

    it("draws nothing with no gun drawn", () => {
        expect(
            composeDrawnAmmo(
                { ...page, drawn: null, loaded: undefined },
                false,
            ),
        ).toBeNull();
    });
});

describe("takeFirstCount", () => {
    it("takes the room's count into the hand on the first frame it reaches the page, inside the settle's wait", () => {
        const hand = createHand(WeaponId.Revolver);
        const taken = new Set<WeaponId>();
        const settle = { settledAt: 0 };
        //  The page's clock 0.02 s in, under the settle's 0.3 s.
        settleHand(hand, settle, { counted: 6, isInFlight: false, now: 0.02 });
        expect(hand.loaded).toBe(0);
        expect(
            takeFirstCount(hand, taken, { counted: 6, isInFlight: false }),
        ).toBe(true);
        expect(hand.loaded).toBe(6);
    });

    it("holds no count while the room's record does not hold the gun", () => {
        const hand = createHand(WeaponId.Revolver);
        const taken = new Set<WeaponId>();
        expect(
            takeFirstCount(hand, taken, {
                counted: undefined,
                isInFlight: false,
            }),
        ).toBe(false);
        expect(hand.loaded).toBe(0);
    });

    it("leaves a hand with a round or a reload in flight to the settle, and a counted hand to its own count", () => {
        const hand = createHand(WeaponId.Revolver);
        const taken = new Set<WeaponId>();
        expect(
            takeFirstCount(hand, taken, { counted: 6, isInFlight: true }),
        ).toBe(false);
        expect(
            takeFirstCount(hand, taken, { counted: 6, isInFlight: false }),
        ).toBe(true);
        hand.loaded = 5;
        expect(
            takeFirstCount(hand, taken, { counted: 6, isInFlight: false }),
        ).toBe(true);
        expect(hand.loaded).toBe(5);
    });

    it("takes the kind loaded with the count", () => {
        const hand = createHand(WeaponId.Revolver);
        takeFirstCount(hand, new Set(), {
            counted: 4,
            countedKind: RoundKind.Charcoal,
            isInFlight: false,
        });
        expect(hand.kind).toBe(RoundKind.Charcoal);
    });
});
