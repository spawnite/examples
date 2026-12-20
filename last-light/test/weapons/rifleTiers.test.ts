// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    findFamilyGun,
    GunFamily,
    listFamily,
    isBoltCycled,
    LoadKind,
    readRoundItem,
    RoundKind,
    scopeLensDegrees,
    weaponData,
    WeaponId,
} from "../../src/weapons/arms";
import {
    GunAction,
    gunClip,
    readCyclePlay,
    readReloadPlay,
} from "../../src/weapons/gunClips";
import { measureTimeToKill } from "../../src/weapons/hand";
import { rifleFits } from "../../src/weapons/rifleFits";
import { pvpDamage } from "../../src/pvp/rule";
import { readCycleSounds } from "../../src/weapons/sounds";

//  The long gun is one rifle the player keeps and refits at the bench, four
//  tiers from the single shot to the heavy refit, each a
//  weapon of the rifle's family with its attachments carried up the line.

const tiers = [
    WeaponId.SingleShotRifle,
    WeaponId.RifledSingleShot,
    WeaponId.Rifle,
    WeaponId.HeartwoodRifle,
] as const;

describe("the rifle's tiers", () => {
    it("are one family in the bench's order, so the key draws the latest refit", () => {
        expect(listFamily(GunFamily.Rifle)).toEqual(tiers);
        expect(findFamilyGun(GunFamily.Rifle, () => true)).toBe(
            WeaponId.HeartwoodRifle,
        );
    });

    it("climbs in damage, rounds and bolt, every tier firing on its bolt", () => {
        const read = (gun: WeaponId) => {
            const { weapon, rounds, cycleSeconds } = weaponData[gun];
            return [weapon.damage, rounds.magazine, cycleSeconds] as const;
        };
        expect(read(WeaponId.SingleShotRifle)).toEqual([120, 3, 1.5]);
        expect(read(WeaponId.RifledSingleShot)).toEqual([120, 4, 1.35]);
        expect(read(WeaponId.Rifle)).toEqual([300, 5, 1.3]);
        expect(read(WeaponId.HeartwoodRifle)).toEqual([450, 6, 1.3]);
        for (const gun of tiers) {
            expect(weaponData[gun].weapon.shotsPerSecond, gun).toBeCloseTo(
                1 / weaponData[gun].cycleSeconds,
            );
            expect(isBoltCycled(gun), gun).toBe(true);
        }
    });

    it("loads every tier by a stripper clip from empty and a round at a time on a top-up", () => {
        const loads = tiers.map((gun) => weaponData[gun].rounds);
        expect(loads).toEqual([
            {
                magazine: 3,
                load: LoadKind.Clip,
                clipSeconds: 2.4,
                roundSeconds: 0.55,
            },
            {
                magazine: 4,
                load: LoadKind.Clip,
                clipSeconds: 2.3,
                roundSeconds: 0.45,
            },
            {
                magazine: 5,
                load: LoadKind.Clip,
                clipSeconds: 2.25,
                roundSeconds: 0.375,
            },
            {
                magazine: 6,
                load: LoadKind.Clip,
                clipSeconds: 2.25,
                roundSeconds: 0.375,
            },
        ]);
    });

    //  The approved cuts of the one-round reloads, 1.75 s and 1.35 s, hold
    //  as the wait for the next shot, the bolt. Each step to the magazine
    //  refit quickens the bolt, the clip and the top-up. The heavy refit
    //  keeps them and climbs by its sixth round, its damage, its scope and
    //  its brace.
    it("holds each tier's bolt at or under the approved cuts, and quickens up to the magazine refit", () => {
        expect(
            weaponData[WeaponId.SingleShotRifle].cycleSeconds,
        ).toBeLessThanOrEqual(1.75);
        expect(
            weaponData[WeaponId.RifledSingleShot].cycleSeconds,
        ).toBeLessThanOrEqual(1.35);
        const steps = (gun: WeaponId) => {
            const { cycleSeconds, rounds } = weaponData[gun];
            if (rounds.load !== LoadKind.Clip) throw new Error(gun);
            return [cycleSeconds, rounds.clipSeconds, rounds.roundSeconds];
        };
        for (let k = 1; k < tiers.length; k++) {
            const before = steps(tiers[k - 1]);
            const after = steps(tiers[k]);
            expect(weaponData[tiers[k]].rounds.magazine).toBeGreaterThan(
                weaponData[tiers[k - 1]].rounds.magazine,
            );
            for (const [index, seconds] of after.entries()) {
                if (k < 3)
                    expect(seconds, tiers[k]).toBeLessThan(before[index]);
                else expect(seconds, tiers[k]).toBe(before[index]);
            }
        }
    });

    it("tightens the aimed spread a third with the rifled barrel, and zooms and steadies at the heavy refit", () => {
        const aimed = (gun: WeaponId) =>
            weaponData[gun].spread.aimedRadians ?? 0;
        expect(aimed(WeaponId.RifledSingleShot)).toBeCloseTo(
            (aimed(WeaponId.SingleShotRifle) * 2) / 3,
            9,
        );
        for (const gun of tiers.slice(2))
            expect(aimed(gun)).toBeCloseTo(aimed(WeaponId.RifledSingleShot), 9);
        for (const gun of tiers) {
            const hasScope = gun === WeaponId.HeartwoodRifle;
            expect(weaponData[gun].aimLensDegrees, gun).toBe(
                hasScope ? scopeLensDegrees : undefined,
            );
            expect(weaponData[gun].recoil.returnShare, gun).toBe(
                hasScope ? 0.9 : 0.7,
            );
        }
    });

    it("loads the free round that never runs out, and the rifle's two crafted tiers", () => {
        for (const gun of tiers) {
            expect(readRoundItem(gun, RoundKind.Plain)).toBeNull();
            expect(readRoundItem(gun, RoundKind.Charcoal)).toBe(
                "rifle-charcoal-rounds",
            );
            expect(readRoundItem(gun, RoundKind.HeartCharcoal)).toBe(
                "rifle-heart-charcoal-rounds",
            );
        }
    });

    it("keeps the balance's times: a bolt between hits, a clip past the magazine", () => {
        expect(measureTimeToKill(WeaponId.SingleShotRifle, 2)).toBeCloseTo(1.5);
        expect(measureTimeToKill(WeaponId.SingleShotRifle, 3)).toBeCloseTo(3);
        //  The fourth hit waits on the clip after the third.
        expect(measureTimeToKill(WeaponId.SingleShotRifle, 4)).toBeCloseTo(
            3 + 2.4,
        );
        expect(measureTimeToKill(WeaponId.RifledSingleShot, 2)).toBeCloseTo(
            1.35,
        );
        expect(measureTimeToKill(WeaponId.Rifle, 3)).toBeCloseTo(2.6);
        //  Band 4's caster in three hits and its breaker in five, the
        //  magazine of six holding both, on the 1.3 s bolt.
        expect(measureTimeToKill(WeaponId.HeartwoodRifle, 3)).toBeCloseTo(2.6);
        expect(measureTimeToKill(WeaponId.HeartwoodRifle, 5)).toBeCloseTo(5.2);
    });

    it("deals 60 a hit against a player at every tier, as the rifle's PvP column stays", () => {
        expect(tiers.map((gun) => pvpDamage[gun])).toEqual([60, 60, 60, 60]);
    });
});

describe("the rifle's clips at each tier's own seconds", () => {
    it("plays the bolt-rifle's clips at the rate each tier's seconds need", () => {
        //  The magazine refits' clip reload and top-up, keyed for the bolt
        //  rifle's 3 s and 0.5 s, played a third faster.
        expect(readReloadPlay(WeaponId.Rifle, 0, 5)).toEqual({
            clip: gunClip(WeaponId.Rifle, GunAction.Reload),
            start: 0,
            speed: 3 / 2.25,
        });
        expect(readReloadPlay(WeaponId.HeartwoodRifle, 3, 2)).toEqual({
            clip: gunClip(WeaponId.Rifle, GunAction.TopUp),
            start: expect.closeTo(1.5, 9),
            speed: 0.5 / 0.375,
        });
        //  The first tier's clip of three, keyed for 3 s, in its own 2.4 s.
        expect(readReloadPlay(WeaponId.SingleShotRifle, 0, 3)).toEqual({
            clip: gunClip(WeaponId.Rifle, GunAction.Reload),
            start: 0,
            speed: 3 / 2.4,
        });
        expect(readReloadPlay(WeaponId.RifledSingleShot, 1, 3)?.speed).toBe(
            0.5 / 0.45,
        );
    });

    //  The animation thread's bounds for a clip played at another gun's
    //  seconds (2026-12-04): faster or slower than these reads wrong.
    it("plays every tier's reload, top-up and bolt within 0.8x to 1.4x of the keyed clip", () => {
        for (const gun of tiers) {
            const speeds = [
                readReloadPlay(gun, 0, weaponData[gun].rounds.magazine).speed ??
                    1,
                readReloadPlay(gun, 1, 1).speed ?? 1,
                readCyclePlay(gun)?.speed ?? 0,
            ];
            for (const speed of speeds) {
                expect(speed, gun).toBeGreaterThanOrEqual(0.8);
                expect(speed, gun).toBeLessThanOrEqual(1.4);
            }
        }
    });

    it("works the bolt after a shot at every tier, at each tier's own bolt", () => {
        expect(readCyclePlay(WeaponId.SingleShotRifle)).toEqual({
            clip: gunClip(WeaponId.Rifle, GunAction.Rechamber),
            speed: 1.3 / 1.5,
        });
        expect(readCyclePlay(WeaponId.RifledSingleShot)?.speed).toBeCloseTo(
            1.3 / 1.35,
        );
        expect(readCyclePlay(WeaponId.Rifle)).toEqual({
            clip: gunClip(WeaponId.Rifle, GunAction.Rechamber),
            speed: 1,
        });
        expect(readCyclePlay(WeaponId.HeartwoodRifle)).toEqual({
            clip: gunClip(WeaponId.Rifle, GunAction.Rechamber),
            speed: 1,
        });
        expect(readCyclePlay(WeaponId.Revolver)).toBeNull();
    });
});

describe("the rifle's looks", () => {
    it("adds parts up the path and swaps the barrel at the heavy refit", () => {
        const fitted = (gun: (typeof tiers)[number]) =>
            Object.entries(rifleFits[gun])
                .filter(([key, value]) => key !== "seam" && value === true)
                .map(([key]) => key)
                .sort();
        const parts = (...names: string[]) => names.sort();
        //  The charger bridge from the first tier, which every tier's
        //  stripper clip stands in.
        expect(fitted(WeaponId.SingleShotRifle)).toEqual(
            parts("chargerBridge"),
        );
        expect(fitted(WeaponId.RifledSingleShot)).toEqual(
            parts("chargerBridge", "loadingKit", "secondBand"),
        );
        expect(fitted(WeaponId.Rifle)).toEqual(
            parts("chargerBridge", "loadingKit", "secondBand", "magazine"),
        );
        expect(fitted(WeaponId.HeartwoodRifle)).toEqual(
            parts(
                "chargerBridge",
                "loadingKit",
                "magazine",
                "scope",
                "brace",
                "heavyBarrel",
            ),
        );
        //  The seam brightens up the path.
        const seams = tiers.map((gun) => rifleFits[gun].seam);
        for (let k = 1; k < seams.length; k++)
            expect(seams[k]).toBeGreaterThanOrEqual(seams[k - 1]);
        expect(seams[3]).toBeGreaterThan(seams[2]);
        expect(seams[2]).toBeGreaterThan(seams[0]);
    });
});

describe("the rifle's mechanism sounds", () => {
    it("opens and locks every tier's bolt within its own bolt, the heavy refit's at the magazine refit's times", () => {
        for (const gun of tiers) {
            const sounds = readCycleSounds(gun);
            expect(sounds, gun).toHaveLength(2);
            for (const sound of sounds)
                expect(sound.atSeconds, gun).toBeLessThan(
                    weaponData[gun].cycleSeconds,
                );
        }
        const [open, lock] = readCycleSounds(WeaponId.Rifle);
        const [heavyOpen, heavyLock] = readCycleSounds(WeaponId.HeartwoodRifle);
        expect(heavyOpen?.atSeconds).toBeCloseTo(open?.atSeconds ?? -1);
        expect(heavyLock?.atSeconds).toBeCloseTo(lock?.atSeconds ?? -1);
        expect(heavyLock?.atSeconds).toBeLessThan(
            weaponData[WeaponId.HeartwoodRifle].cycleSeconds,
        );
    });
});
