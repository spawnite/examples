// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    apexGt,
    CarSkin,
    findCarSkin,
    isSkinStartFireShown,
    nightTide,
    readBackfire,
    readSkinPlumeColor,
    readSkinPlumeCore,
    readSkinPlumeKind,
} from "../../../src/views/carEffects/carSkins";

//  What each sold skin adds to its car's effects: Night Tide's turquoise
//  jet and the foam lines its wake leaves, and Apex GT's twin afterburners,
//  their backfire and their trails. The stock car keeps its own.

describe("a car's skin", () => {
    it("is read from its model's key, the stock car's for any other", () => {
        expect(findCarSkin("rally-buggy-night-tide")).toBe(CarSkin.NightTide);
        expect(findCarSkin("rally-buggy-apex-gt")).toBe(CarSkin.ApexGt);
        expect(findCarSkin("rally-buggy")).toBe(CarSkin.Stock);
        expect(findCarSkin("anything")).toBe(CarSkin.Stock);
    });

    it("keeps the side's plume on the stock car and burns Night Tide's water the same on both sides", () => {
        expect(readSkinPlumeColor(CarSkin.Stock)).toBeNull();
        expect(readSkinPlumeCore(CarSkin.Stock)).toBeUndefined();
        expect(readSkinPlumeCore(CarSkin.NightTide)).toBe(nightTide.core);
        expect(readSkinPlumeColor(CarSkin.NightTide)).toBe(nightTide.plume);
    });

    it("burns Predator's lime sheath round a pale green core on either team", () => {
        const sheath = readSkinPlumeColor(CarSkin.ApexGt);
        const core = readSkinPlumeCore(CarSkin.ApexGt);
        if (!sheath || !core) throw new Error("No Predator plume.");
        for (const color of [sheath, core]) {
            expect(color.g).toBeGreaterThan(color.r);
            expect(color.r).toBeGreaterThan(color.b);
        }
        expect(core.b).toBeGreaterThan(sheath.b);
        expect(
            sheath
                .clone()
                .multiplyScalar(1 / sheath.g)
                .getHex(),
        ).toBe(0xa4ff18);
    });

    it("fires the orange start cone of burning gas on the stock car alone, as a skin burns its own colour from the first frame", () => {
        expect(isSkinStartFireShown(CarSkin.Stock)).toBe(true);
        expect(isSkinStartFireShown(CarSkin.NightTide)).toBe(false);
        expect(isSkinStartFireShown(CarSkin.ApexGt)).toBe(false);
    });

    it("burns the stock flame on the stock car, water on Night Tide and afterburners on Apex GT", () => {
        expect(readSkinPlumeKind(CarSkin.Stock)).toBe("flame");
        expect(readSkinPlumeKind(CarSkin.NightTide)).toBe("stream");
        expect(readSkinPlumeKind(CarSkin.ApexGt)).toBe("afterburner");
    });

    it("keeps Night Tide's water a sea green round a near-white core, never a neon cyan", () => {
        const { plume, core } = nightTide;
        //  Green and blue near even, and deep: a neon cyan is bright.
        expect(Math.abs(plume.g - plume.b)).toBeLessThan(0.1);
        expect(plume.g).toBeLessThan(0.5);
        expect(Math.min(core.r, core.g, core.b)).toBeGreaterThan(0.75);
    });
});

describe("Apex GT's afterburners", () => {
    it("keep the attached flare about one outlet wide through a turn", () => {
        // The stock plume is 55 cm long. Each collar is 11.6 cm across.
        expect(0.55 * apexGt.plumeScale.along).toBeCloseTo(0.116, 1);
        expect(apexGt.plumeScale.across).toBeLessThan(1);
    });

    it("swell at once as the boost lights and settle within a few frames", () => {
        expect(readBackfire(-0.01)).toBe(0);
        expect(readBackfire(0)).toBe(1);
        expect(readBackfire(apexGt.backfire.seconds / 2)).toBeLessThan(0.5);
        expect(readBackfire(apexGt.backfire.seconds)).toBe(0);
        expect(apexGt.backfire.seconds).toBeLessThanOrEqual(0.15);
    });

    it("leave trails in the world for under a second", () => {
        expect(apexGt.trail.lifeSeconds).toBeGreaterThanOrEqual(0.5);
        expect(apexGt.trail.lifeSeconds).toBeLessThan(1);
    });
});
