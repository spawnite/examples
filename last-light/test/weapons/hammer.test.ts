// @vitest-environment node
import { describe, expect, it } from "vitest";
import { weaponData, WeaponId } from "../../src/weapons/arms";
import { readHammerCock } from "../../src/weapons/hammer";

//  The start revolver's single action: its hammer falls with each shot and
//  the thumb draws it back before the next, inside the gun's cycle.

describe("readHammerCock", () => {
    const gun = weaponData[WeaponId.Revolver];
    const cock = gun.cock!;

    it("holds the start revolver's hammer cocked at rest, ready for its first shot", () => {
        expect(readHammerCock(gun, Infinity)).toBe(1);
    });

    it("drops the hammer with the shot and holds it down until the thumb reaches it", () => {
        expect(readHammerCock(gun, 0)).toBe(0);
        expect(readHammerCock(gun, cock.startSeconds * 0.9)).toBe(0);
    });

    it("draws it back over its stroke and has it cocked before the cycle ends", () => {
        const middle = readHammerCock(
            gun,
            cock.startSeconds + cock.strokeSeconds / 2,
        );
        expect(middle).toBeGreaterThan(0);
        expect(middle).toBeLessThan(1);
        expect(
            readHammerCock(gun, cock.startSeconds + cock.strokeSeconds),
        ).toBe(1);
        expect(cock.startSeconds + cock.strokeSeconds).toBeLessThanOrEqual(
            gun.cycleSeconds,
        );
    });

    it("leaves a double action's hammer down, its press cocking and dropping it at once", () => {
        const doubleAction = weaponData[WeaponId.DoubleActionRevolver];
        expect(doubleAction.cock).toBeUndefined();
        for (const seconds of [0, 0.2, Infinity])
            expect(readHammerCock(doubleAction, seconds)).toBe(0);
    });
});
