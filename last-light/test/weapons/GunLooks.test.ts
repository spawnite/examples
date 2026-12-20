// @vitest-environment node
import { describe, expect, it } from "vitest";
import { HitMark } from "@spawnite/engine";
import { emberHit, emberWeakSpotHit } from "@spawnite/assets/sounds";
import { WeaponId, listFamily, weaponData } from "../../src/weapons/arms";
import { GunFamily } from "../../src/weapons/gunFamily";
import {
    gunMarks,
    gunTracer,
    gunTracers,
    hitSoundDelaySeconds,
    revolverTracer,
} from "../../src/weapons/GunLooks";
import { nightScreenExposure } from "../../src/scenes/forestLooks";

//  The engine's hit marker and tracers in the game's look: each mark's hit
//  sound waits past a gun's report and sits under its peak, and the streak
//  is a short dash of the flash's warm orange over 1, held through the
//  frame's exposure so it keeps its colour from noon to night.

describe("the guns' marker and tracers", () => {
    it("sounds a gun's hit, weak spot and kill under the report's peak, once its first 140 ms are over", () => {
        const marks = gunMarks;

        expect(hitSoundDelaySeconds).toBe(0.14);
        expect(
            Object.values(HitMark).map((mark) => [
                marks[mark]?.sounds,
                marks[mark]?.soundDelaySeconds,
                marks[mark]?.volume,
            ]),
        ).toEqual([
            [[emberHit], 0.14, 0.35],
            [[emberWeakSpotHit], 0.14, 0.3],
            [[emberHit], 0.14, 0.35],
        ]);
    });

    it("draws a weak spot in the gold its spark flares", () => {
        expect(gunMarks[HitMark.WeakSpot].color).toBe("#ffc83d");
    });

    it("holds every gun's streak through the frame's exposure, at the orange over 1 the revolver's streak takes at night", () => {
        expect(gunTracer.exposureWeight).toBe(0);
        expect(gunTracer.opacity).toBe(1);
        expect(gunTracer.color.r).toBeCloseTo(2.4 * nightScreenExposure, 9);
        expect(gunTracer.color.g).toBeCloseTo(0.6 * nightScreenExposure, 9);
        //  Its green under 1, so the screen keeps the orange of a hot
        //  round and never clips it to a pale yellow.
        expect(gunTracer.color.g).toBeLessThan(1);
    });

    it("draws every gun's streak as a thin, short dash along the shot, never a bar", () => {
        for (const look of [gunTracer, revolverTracer]) {
            expect(look.length).toBeLessThanOrEqual(6);
            expect(look.width).toBeLessThanOrEqual(0.015);
            expect(look.minWidthPixels).toBeLessThanOrEqual(2);
            expect(look.minWidthPixels).toBeGreaterThanOrEqual(1);
        }
    });

    it("draws every revolver's streak as a thin line of light ahead of its flash, and the long guns' in the gun's look", () => {
        expect(Object.keys(gunTracers).sort()).toEqual(
            listFamily(GunFamily.Revolver).sort(),
        );
        expect(gunTracers[WeaponId.Revolver]).toEqual(revolverTracer);
        expect(gunTracers[WeaponId.Rifle]).toBeUndefined();
        //  Its first frame at 30 a second, 33 ms, shows the dash's tail
        //  within the shot's first 6 m, so a page that sees the shooter
        //  and only the shot's first metres still sees it; a miss at the
        //  revolver's range lands within 200 ms, so it flies and never
        //  lingers.
        expect(
            revolverTracer.speed / 30 - revolverTracer.length,
        ).toBeLessThanOrEqual(6);
        for (const gun of listFamily(GunFamily.Revolver)) {
            const { range } = weaponData[gun].weapon;
            expect(revolverTracer.speed * 0.2).toBeGreaterThan(range);
        }
        expect(revolverTracer.ahead).toBeLessThan(2);
        //  A fade of three frames at 60 a second, and a line of light at
        //  every hour.
        expect(revolverTracer.fadeSeconds).toBeLessThanOrEqual(0.05);
        expect(revolverTracer.color).toBe(gunTracer.color);
        expect(revolverTracer.exposureWeight).toBe(0);
        expect(revolverTracer.width).toBeLessThan(gunTracer.width);
        //  The shooter's own camera draws none; every other page does.
        expect(revolverTracer.hiddenFromShooter).toBe(true);
    });
});
