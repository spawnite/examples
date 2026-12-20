// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    dealDamage,
    HealthTrait,
    HitZonesTrait,
    requireAuthority,
    spawn,
    type Entity,
} from "@spawnite/engine/core";
import { weaponData, WeaponId } from "../../src/weapons/arms";
import {
    pvpDamage,
    PvpRefusal,
    pvpWeakSpotMultiplier,
    playerHeadZone,
} from "../../src/pvp/rule";
import { openDeep, type DeepScene } from "../deep/scene";

//  The game's hit rule on the knockout's meadow: no damage between players
//  where either stands in a claim's light or outside the wedge, and the PvP
//  column of the balance where a hit lands. The wedge is a stand-in, every
//  x from `wedgeStartX`, in place of the stub that keeps a PvE world's
//  whole map safe until the wedge's boundary lands.
const { wedgeStartX } = vi.hoisted(() => ({ wedgeStartX: 20 }));
vi.mock("../../src/pvp/zone", () => ({
    isInPvpZone: (at: { x: number }) => at.x >= wedgeStartX,
    isPastHomeLine: () => true,
}));

/** Ada and Bo in the wedge's dark, 6 m apart, and a lantern at
 *  (40, 25), whose level-1 light reaches 16 m round it. */
async function openDuel() {
    const deepScene = await openDeep();
    const ada = deepScene.join("ada", 30, 0);
    const bo = deepScene.join("bo", 36, 0);
    const lantern = deepScene.plant(40, 25, "cy");
    return { deepScene, ada, bo, lantern };
}

/** `to`'s health after `from`'s hit, to the whole number, since a claim's
 *  light heals a little each step, and the hit's refusal or null. */
function hit(
    deepScene: DeepScene,
    from: Entity,
    to: Entity,
    options: { amount: number; weapon?: WeaponId; zone?: string },
) {
    const refusal = dealDamage(requireAuthority(deepScene.world), to, {
        source: from,
        weapon: null,
        ...options,
        //  The hit deals what it names, at no zone scale.
        zone: options.zone ?? null,
        baseAmount: options.amount,
        appliedZoneScale: 1,
    });
    deepScene.step(0.1);
    const health = to.get(HealthTrait)?.current;
    return {
        refusal,
        health: health === undefined ? health : Math.round(health),
    };
}

describe("the PvP hit rule", () => {
    it("deals each gun's PvP damage on the body between two players in the wedge's dark", async () => {
        const { deepScene, ada, bo } = await openDuel();
        //  The design's PvP column: the start revolver 25, its double
        //  action 17, the rifle 60, whatever the PvE hit asked.
        expect(pvpDamage).toEqual({
            [WeaponId.Revolver]: 25,
            [WeaponId.DoubleActionRevolver]: 17,
            [WeaponId.BlackwoodRevolver]: 25,
            [WeaponId.HeartwoodRevolver]: 38,
            [WeaponId.SingleShotRifle]: 60,
            [WeaponId.RifledSingleShot]: 60,
            [WeaponId.Rifle]: 60,
            [WeaponId.HeartwoodRifle]: 60,
        });
        expect(
            hit(deepScene, ada.character, bo.character, {
                amount: 10,
                weapon: WeaponId.Revolver,
            }),
        ).toEqual({ refusal: null, health: 75 });
        expect(
            hit(deepScene, ada.character, bo.character, {
                amount: 20,
                weapon: WeaponId.DoubleActionRevolver,
            }),
        ).toEqual({ refusal: null, health: 58 });
        expect(
            hit(deepScene, ada.character, bo.character, {
                amount: 50,
                weapon: WeaponId.BlackwoodRevolver,
            }),
        ).toEqual({ refusal: null, health: 33 });
        //  A second duel at full health, past which the rifle's 60 would
        //  down Bo.
        const rifleDuel = await openDuel();
        expect(
            hit(
                rifleDuel.deepScene,
                rifleDuel.ada.character,
                rifleDuel.bo.character,
                { amount: 300, weapon: WeaponId.Rifle },
            ),
        ).toEqual({ refusal: null, health: 40 });
    });

    it("downs a player in four start-revolver hits, 2.4 s from the first, six double-action hits, 2 s, and the refits' four and three", () => {
        const hitsToDown = (gun: WeaponId) => Math.ceil(100 / pvpDamage[gun]);
        const seconds = (gun: WeaponId) =>
            (hitsToDown(gun) - 1) * weaponData[gun].cycleSeconds;
        expect(hitsToDown(WeaponId.Revolver)).toBe(4);
        expect(seconds(WeaponId.Revolver)).toBeCloseTo(2.4);
        expect(hitsToDown(WeaponId.DoubleActionRevolver)).toBe(6);
        expect(seconds(WeaponId.DoubleActionRevolver)).toBeCloseTo(2);
        //  The later tiers at the double action's 0.4 s: four blackwood
        //  hits in 1.2 s, three heartwood hits in 0.8 s, the column's
        //  top tier.
        expect(hitsToDown(WeaponId.BlackwoodRevolver)).toBe(4);
        expect(seconds(WeaponId.BlackwoodRevolver)).toBeCloseTo(1.2);
        expect(hitsToDown(WeaponId.HeartwoodRevolver)).toBe(3);
        expect(seconds(WeaponId.HeartwoodRevolver)).toBeCloseTo(0.8);
    });

    it("takes 1.5x on a player's head, the rifle's 90 the heaviest hit, so no gun downs a player in one", async () => {
        const { deepScene, ada, bo } = await openDuel();
        expect(pvpWeakSpotMultiplier).toBe(1.5);
        //  The head the rule reads is on every player's character.
        expect(bo.character.get(HitZonesTrait)).toEqual([playerHeadZone]);
        expect(
            hit(deepScene, ada.character, bo.character, {
                amount: 300 * playerHeadZone.multiplier,
                weapon: WeaponId.Rifle,
                zone: playerHeadZone.name,
            }),
        ).toEqual({ refusal: null, health: 10 });
    });

    it("refuses a hit on a player who stands in a claim's light", async () => {
        const { deepScene, ada, bo } = await openDuel();
        deepScene.moveTo(bo.character, 40, 20);
        expect(
            hit(deepScene, ada.character, bo.character, {
                amount: 20,
                weapon: WeaponId.Revolver,
            }),
        ).toEqual({ refusal: PvpRefusal.InLight, health: 100 });
    });

    it("refuses a hit from a player who stands in a claim's light, on one in the dark", async () => {
        const { deepScene, ada, bo } = await openDuel();
        deepScene.moveTo(ada.character, 36, 20);
        expect(
            hit(deepScene, ada.character, bo.character, {
                amount: 20,
                weapon: WeaponId.Revolver,
            }),
        ).toEqual({ refusal: PvpRefusal.InLight, health: 100 });
    });

    it("counts a dark lantern as no light", async () => {
        const { deepScene, ada, bo } = await openDuel();
        deepScene.plant(36, -8, "cy", { isLit: false });
        expect(
            hit(deepScene, ada.character, bo.character, {
                amount: 20,
                weapon: WeaponId.DoubleActionRevolver,
            }),
        ).toEqual({ refusal: null, health: 83 });
    });

    it("refuses a hit where either player stands outside the wedge, as the default world's whole map is", async () => {
        const { deepScene, ada, bo } = await openDuel();
        deepScene.moveTo(bo.character, wedgeStartX - 4, 0);
        expect(
            hit(deepScene, ada.character, bo.character, {
                amount: 20,
                weapon: WeaponId.Revolver,
            }),
        ).toEqual({ refusal: PvpRefusal.OutsidePvp, health: 100 });
        //  Bo's shot back from outside it is refused too.
        expect(
            hit(deepScene, bo.character, ada.character, {
                amount: 20,
                weapon: WeaponId.Revolver,
            }).refusal,
        ).toBe(PvpRefusal.OutsidePvp);
        expect(ada.character.get(HealthTrait)?.current).toBe(100);
    });

    it("leaves a creature's hit on a player in the light, and a player's own, as they were", async () => {
        const { deepScene, bo } = await openDuel();
        deepScene.moveTo(bo.character, 40, 20);
        const shade = spawn(requireAuthority(deepScene.world), {
            position: [40, 0, 18],
        });
        expect(hit(deepScene, shade, bo.character, { amount: 30 })).toEqual({
            refusal: null,
            health: 70,
        });
        expect(
            hit(deepScene, bo.character, bo.character, {
                amount: 20,
                weapon: WeaponId.Revolver,
            }),
        ).toEqual({ refusal: null, health: 50 });
    });
});
