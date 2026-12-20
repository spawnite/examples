// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CastingTrait } from "@spawnite/engine/abilities";
import {
    dealDamage,
    HealthTrait,
    readInstigator,
    readTickRate,
    requireAuthority,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    readHeldEvents,
    readWritableWorld,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import { Band } from "../../src/gathering/bands";
import { Spark } from "../../src/lantern/sparks";
import { Material } from "../../src/gathering/resources";
import { sitePay } from "../../src/landmarks/pay";
import {
    findGuardian,
    findGuardianRecord,
    GuardianRecordTrait,
    GuardianStirredEvent,
} from "../../src/landmarks/guardian";
import {
    createGuardianRecord,
    judgeGuardianClear,
    readGuardianHealth,
} from "../../src/landmarks/guardianRule";
import { listGuardSlots } from "../../src/landmarks/guards";
import {
    isGuardedSite,
    chestKinds,
    ChestKind,
    placeInYard,
    SiteKind,
    type HeartSite,
} from "../../src/landmarks/sites";
import { guardianSlam, heartSlam } from "../../src/night/table";
import { ShadeKind, ShadeTrait } from "../../src/night/shades";
import { openDeepNight, type DeepNightScene } from "../deep/nightScene";

//  The heart on the meadow, by day: a guardian's site whose guardian is the
//  built one at band 4's health, with the heart's own slam, its guards of
//  four commons, a thrower and a heavy, and its return 15 min after its
//  fall.

/** A heart on the meadow's middle, its gate to the east. Its place in the
 *  valley is its row's in `src/landmarks/sites.ts`. */
const heart: HeartSite = {
    id: "test-heart",
    name: "The heart",
    kind: SiteKind.Heart,
    middle: { x: 0, z: 0 },
    gateBearing: 0,
    band: Band.Fourth,
    yardRadius: 22,
    clearing: { radius: 30, track: 40, trackHalfWidth: 8 },
    patrol: { radius: 24, shades: 4, walkSpeed: 1.4 },
    caster: { right: -9, ahead: 25 },
    heavy: { right: 9, ahead: 25 },
    chest: { right: 0, ahead: -3.6 },
    guardian: { right: 9, ahead: 0.5 },
};
const daySecond = 600;

/** The heart alone, with no guards, so a test reads its guardian's own
 *  blow. */
const bareHeart: HeartSite = {
    ...heart,
    patrol: { ...heart.patrol, shades: 0 },
    caster: null,
    heavy: null,
};

function requireGuardian(scene: DeepNightScene): Entity {
    const guardian = findGuardian(scene.world, heart.id);
    if (!guardian) throw new Error("no guardian stood at the heart");
    return guardian;
}

function hit(
    scene: DeepNightScene,
    guardian: Entity,
    joined: ReturnType<DeepNightScene["join"]>,
    amount: number,
) {
    dealDamage(requireAuthority(scene.world), guardian, {
        amount,
        instigator: readInstigator(scene.world, joined.character),
    });
    scene.step(1 / 30);
}

describe("the heart", () => {
    it("is a guarded site whose chest stands at its guardian's fall, the ring-4 fort's", () => {
        expect(isGuardedSite(heart)).toBe(true);
        expect(chestKinds[heart.kind]).toBe(ChestKind.Fort);
        expect(sitePay.fort[4].sure).toEqual([
            { item: Material.Ember, count: 60 },
        ]);
    });

    it("fields four commons, a thrower and a heavy as its guards", () => {
        expect(listGuardSlots(heart).map((slot) => slot.kind)).toEqual([
            ShadeKind.Shade,
            ShadeKind.Shade,
            ShadeKind.Shade,
            ShadeKind.Shade,
            ShadeKind.Caster,
            ShadeKind.Breaker,
        ]);
    });

    it("stands the warden at 60,000 for one player, and resizes it by the forts' party scale", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [bareHeart],
        });
        const ada = scene.join("ada", 0, 60);
        const bea = scene.join("bea", 0, 62);
        scene.step(1);
        const guardian = requireGuardian(scene);
        expect(guardian.get(ShadeTrait)?.kind).toBe(ShadeKind.Warden);
        expect(guardian.get(HealthTrait)).toEqual({
            current: 60_000,
            maximum: 60_000,
        });
        hit(scene, guardian, ada, 100);
        hit(scene, guardian, bea, 100);
        expect(guardian.get(HealthTrait)?.maximum).toBe(
            readGuardianHealth(4, 2),
        );
        expect(readGuardianHealth(4, 2)).toBe(90_000);
    }, 30_000);

    it("slams a player within 3.5 m for 50 after its 1.2 s tell, standing still through it", async () => {
        expect(heartSlam).toEqual({ ...guardianSlam, damage: 50 });
        const scene = await openDeepNight({
            second: daySecond,
            sites: [bareHeart],
        });
        //  2.5 m from the warden's post, inside its slam.
        const post = placeInYard(heart, heart.guardian);
        const ada = scene.join("ada", post.x - 2.5, post.z);
        scene.step(0.2);
        const guardian = requireGuardian(scene);
        let ticks = 0;
        while (!guardian.has(CastingTrait) && ticks++ < 30 * 10)
            scene.step(1 / 30);
        expect(guardian.get(CastingTrait)?.ability).toBe("heart-slam");
        const from = guardian.get(TransformTrait)!.position.clone();
        scene.moveTo(ada.character, post.x - 2.5, post.z);
        scene.step(heartSlam.windUpSeconds - 0.2);
        const at = guardian.get(TransformTrait)!.position;
        expect(Math.hypot(at.x - from.x, at.z - from.z)).toBeLessThan(0.05);
        expect(ada.character.get(HealthTrait)?.current).toBe(100);
        scene.step(0.4);
        expect(ada.character.get(HealthTrait)?.current).toBe(50);
    }, 30_000);

    it("comes to a player who struck it at the chest on the hollow's lip, and slams them there", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [bareHeart],
        });
        //  A player who struck it backs into the hollow to its chest.
        const lip = placeInYard(heart, heart.chest);
        const ada = scene.join("ada", lip.x, lip.z);
        scene.step(0.2);
        hit(scene, requireGuardian(scene), ada, 1);
        let ticks = 0;
        while (
            (ada.character.get(HealthTrait)?.current ?? 0) === 100 &&
            ticks++ < 30 * 30
        ) {
            scene.moveTo(ada.character, lip.x, lip.z);
            scene.step(1 / 30);
        }
        expect(ada.character.get(HealthTrait)?.current).toBe(50);
    }, 60_000);

    it("stands again 15 min after its fall, its tell running once 10 s before", async () => {
        const scene = await openDeepNight({
            second: daySecond,
            sites: [bareHeart],
        });
        const ada = scene.join("ada", 0, 20);
        scene.step(1);
        hit(scene, requireGuardian(scene), ada, 1_000_000);
        scene.step(1);
        expect(findGuardian(scene.world, heart.id)).toBeNull();
        const fell =
            findGuardianRecord(scene.world, heart.id)?.get(GuardianRecordTrait)
                ?.fellAtSeconds ?? 0;
        expect(fell).toBeGreaterThan(0);
        const writable = readWritableWorld(scene.world);
        //  Each tell the step emits, over `seconds` a tick at a time,
        //  read after each tick, which holds that tick's events alone.
        const tickRate = readTickRate(scene.world);
        const countTells = (seconds: number) => {
            let count = 0;
            for (let tick = 0; tick < Math.round(seconds * tickRate); tick++) {
                scene.step(1 / tickRate);
                count += readHeldEvents(
                    scene.world,
                    GuardianStirredEvent,
                ).length;
            }
            return count;
        };
        //  The warning shows 10 s before the return, once.
        setUnixSeconds(writable, fell + 900 - 12);
        expect(countTells(1.5)).toBe(0);
        expect(findGuardian(scene.world, heart.id)).toBeNull();
        setUnixSeconds(writable, fell + 900 - 10);
        expect(countTells(3)).toBe(1);
        expect(findGuardian(scene.world, heart.id)).toBeNull();
        setUnixSeconds(writable, fell + 900);
        scene.step(1);
        expect(findGuardian(scene.world, heart.id)).not.toBeNull();
    }, 30_000);

    it("pays a band-4 spark on a group's first clear, and a later one only to a group whose next rise needs it", () => {
        const first = judgeGuardianClear(createGuardianRecord(heart.id), {
            nowSeconds: 1000,
            band: 4,
            credits: [{ player: "ada", group: "g1" }],
            groups: [{ group: "g1", level: 10, sparks: [] }],
        });
        expect(first.sparks).toEqual([{ group: "g1", spark: Spark.BandFour }]);
        //  Level 10 rises to 11 on a band-4 spark: none held, one paid.
        const later = judgeGuardianClear(first.record, {
            nowSeconds: 4000,
            band: 4,
            credits: [{ player: "ada", group: "g1" }],
            groups: [{ group: "g1", level: 10, sparks: [] }],
        });
        expect(later.sparks).toEqual([{ group: "g1", spark: Spark.BandFour }]);
        const held = judgeGuardianClear(first.record, {
            nowSeconds: 4000,
            band: 4,
            credits: [{ player: "ada", group: "g1" }],
            groups: [{ group: "g1", level: 10, sparks: [Spark.BandFour] }],
        });
        expect(held.sparks).toEqual([]);
    });
});
