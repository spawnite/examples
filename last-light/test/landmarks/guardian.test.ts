// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CastingTrait } from "@spawnite/engine/abilities";
import {
    box,
    ChaseTrait,
    CharacterCapsuleTrait,
    dealDamage,
    destroy,
    HealthTrait,
    NavMeshMoveRefusal,
    NavMeshMoveTrait,
    readGameSeconds,
    readInstigator,
    readPlayerId,
    readTickRate,
    readTrait,
    readUnixSeconds,
    requireAuthority,
    spawn,
    teleport,
    TransformTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    dropPlayer,
    pressInteract,
    readHeldEvents,
    readWritableWorld,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import { countItem } from "@spawnite/engine/inventory";
import { HealItem } from "../../src/deep/heals";
import { Material } from "../../src/gathering/resources";
import { Band } from "../../src/gathering/bands";
import {
    ChestAnsweredEvent,
    findCampChest,
    isChestOffered,
} from "../../src/landmarks/chest";
import { GroupTrait } from "../../src/group/group";
import { Spark } from "../../src/lantern/sparks";
import {
    findGuardian,
    findGuardianRecord,
    GuardianRecordTrait,
    GuardianToldTrait,
    GuardianTrait,
} from "../../src/landmarks/guardian";
import {
    guardianTellSeconds,
    readGuardianReturnSeconds,
} from "../../src/landmarks/guardianRule";
import {
    placeInYard,
    watchpost,
    type WatchFortSite,
} from "../../src/landmarks/sites";
import { guardianSlam } from "../../src/night/table";
import { ShadeKind, ShadeTrait, shadeCapsules } from "../../src/night/shades";
import { openDeepNight, type DeepNightScene } from "../deep/nightScene";
import { describeSiteMark } from "../../src/map/siteMark";
import { deep } from "../../src/deep/deep.plugin";
import {
    countDeepBodies,
    deepBodyBound,
    DeepShadeState,
    DeepShadeTrait,
} from "../../src/deep/population";
import { guardCell, LandmarkGuardTrait } from "../../src/deep/traits";
import {
    findLandmarkWatch,
    LandmarkWatchTrait,
} from "../../src/landmarks/guards";
import { readSiteState, SiteState } from "../../src/landmarks/siteStates";
import {
    isSiteAskWaiting,
    readSiteReserve,
} from "../../src/landmarks/siteRoom";
import { spawnTestGroup } from "../group/fixtures";

//  A watch fort's guardian on the meadow, by day: it stands as a player
//  nears at its band's health, resizes keeping its fraction as players
//  join its fight, slams round it after its tell, pays its clear's spark
//  to every crediting group and stands its chest for every crediting
//  player, and stands again 5 or 10 minutes after its fall with a crowd
//  standing near, its chest gone.

/** A band-1 fort on the meadow's middle, its gate to the east. */
const fort: WatchFortSite = {
    ...watchpost,
    id: "test-fort",
    middle: { x: 0, z: 0 },
    gateBearing: 0,
    band: Band.First,
    patrol: { radius: 7.5, shades: 2, walkSpeed: 1.2 },
    caster: null,
    guardian: { right: 0, ahead: 0 },
};
const daySecond = 600;

async function openFort(site: WatchFortSite = fort) {
    return openDeepNight({ second: daySecond, sites: [site] });
}

function requireGuardian(scene: DeepNightScene, site = fort): Entity {
    const guardian = findGuardian(scene.world, site.id);
    if (!guardian) throw new Error("no guardian stood");
    return guardian;
}

/** `joined`'s character stood at the fort's chest and its E pressed, a
 *  step taken: the answer it heard, if any. */
function search(
    scene: DeepNightScene,
    joined: ReturnType<DeepNightScene["join"]>,
    site = fort,
) {
    const at = placeInYard(site, site.chest);
    scene.moveTo(joined.character, at.x + 1, at.z);
    const chest = findCampChest(scene.world, site.id);
    if (!chest) throw new Error("no fort chest stands");
    pressInteract(readWritableWorld(scene.world), joined.character, chest, {
        clicked: true,
    });
    scene.step(1 / 60);
    return readHeldEvents(scene.world, ChestAnsweredEvent).at(-1);
}

/** A hit on `guardian` by the player behind `character`. */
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

/** The fort's standing guards, its guardian left out. */
function readFortGuards(scene: DeepNightScene, site = fort): Entity[] {
    return [...scene.world.query(LandmarkGuardTrait)].filter((entity) => {
        const guard = entity.get(LandmarkGuardTrait);
        return guard?.site === site.id && guard.slot >= 0;
    });
}

/** Fills the room's bound with bodies that owe no cell and field no hunt,
 *  as other players' camps fill it. */
function fillRoom(scene: DeepNightScene) {
    const writer = requireAuthority(scene.world);
    const free = deepBodyBound - countDeepBodies(scene.world);
    return Array.from({ length: free }, () =>
        spawn(writer, {
            traits: [
                DeepShadeTrait({ cell: guardCell }),
                HealthTrait({ current: 1, maximum: 1 }),
            ],
        }),
    );
}

describe("a fort's guardian", () => {
    it("stands as a player nears, the heavy's body at its scale and its band's health for one", async () => {
        const scene = await openFort();
        scene.join("ada", 0, 60);
        scene.step(1);
        const guardian = requireGuardian(scene);
        expect(guardian.get(ShadeTrait)?.kind).toBe(ShadeKind.Guardian);
        expect(guardian.get(HealthTrait)).toEqual({
            current: 2000,
            maximum: 2000,
        });
        expect(guardian.get(CharacterCapsuleTrait)?.radius).toBe(
            shadeCapsules[ShadeKind.Guardian].radius,
        );
        expect(shadeCapsules[ShadeKind.Guardian].radius).toBeGreaterThan(
            shadeCapsules[ShadeKind.Breaker].radius,
        );
    });

    it("resizes its health keeping its fraction as the count rises, and never lowers it", async () => {
        const scene = await openFort();
        const ada = scene.join("ada", 0, 60);
        const bea = scene.join("bea", 0, 62);
        scene.step(1);
        const guardian = requireGuardian(scene);
        hit(scene, guardian, ada, 500);
        expect(guardian.get(HealthTrait)).toEqual({
            current: 1500,
            maximum: 2000,
        });
        hit(scene, guardian, bea, 300);
        //  1200 of 2000 is 60%, kept over 3000.
        expect(guardian.get(HealthTrait)).toEqual({
            current: 1800,
            maximum: 3000,
        });
        //  31 s on, ada alone hits it: the count holds at 2.
        setUnixSeconds(
            readWritableWorld(scene.world),
            readUnixSeconds(scene.world) + 31,
        );
        hit(scene, guardian, ada, 100);
        expect(guardian.get(HealthTrait)?.maximum).toBe(3000);
    }, 30_000);

    it("slams a player within 3.5 m for 35 after its 1.2 s tell", async () => {
        const scene = await openFort();
        const ada = scene.join("ada", 2.5, 0);
        scene.step(0.2);
        const guardian = requireGuardian(scene);
        let ticks = 0;
        while (!guardian.has(CastingTrait) && ticks++ < 30 * 10)
            scene.step(1 / 30);
        expect(guardian.get(CastingTrait)?.ability).toBe("guardian-slam");
        scene.moveTo(ada.character, 2.5, 0);
        scene.step(guardianSlam.windUpSeconds - 0.2);
        expect(ada.character.get(HealthTrait)?.current).toBe(100);
        scene.step(0.4);
        expect(ada.character.get(HealthTrait)?.current).toBe(
            100 - guardianSlam.damage,
        );
    }, 30_000);

    it("stands still from its slam's wind-up to its strike, so the ring stays where it rose", async () => {
        const scene = await openFort();
        const ada = scene.join("ada", 2.5, 0);
        scene.step(0.1);
        const guardian = requireGuardian(scene);
        let ticks = 0;
        while (!guardian.has(CastingTrait) && ticks++ < 30 * 5)
            scene.step(1 / 30);
        expect(guardian.has(CastingTrait)).toBe(true);
        const from = guardian.get(TransformTrait)!.position.clone();
        //  She runs off as it rears: it stays put through the tell.
        scene.moveTo(ada.character, 9, 0);
        scene.step(guardianSlam.windUpSeconds - 0.15);
        const at = guardian.get(TransformTrait)!.position;
        expect(Math.hypot(at.x - from.x, at.z - from.z)).toBeLessThan(0.05);
        expect(ada.character.get(HealthTrait)?.current).toBe(100);
    }, 30_000);

    it("winds its slam up only once a player stands within its reach", async () => {
        const scene = await openFort();
        //  Inside its 25 m notice by the lamp, outside its slam's ring.
        const ada = scene.join("ada", 7.5, 0);
        scene.step(0.1);
        const guardian = requireGuardian(scene);
        let casts = 0;
        for (let tick = 0; tick < 30 * 4; tick++) {
            scene.step(1 / 30);
            if (!guardian.has(CastingTrait)) continue;
            casts++;
            const from = guardian.get(TransformTrait)!.position;
            const at = ada.character.get(TransformTrait)!.position;
            expect(
                Math.hypot(at.x - from.x, at.z - from.z),
            ).toBeLessThanOrEqual(guardianSlam.radius);
            break;
        }
        expect(casts).toBe(1);
    }, 30_000);

    it("takes a hit or a strike that takes no health as no touch: no fighter, no resize, no hunt", async () => {
        const scene = await openFort();
        //  Past its 25 m notice by the lamp, both.
        const ada = scene.join("ada", 30, 0);
        const bea = scene.join("bea", -30, 0);
        scene.step(1);
        const guardian = requireGuardian(scene);
        //  No health taken from the idle guardian: it stays idle.
        hit(scene, guardian, bea, 0);
        scene.step(0.5);
        expect(guardian.get(DeepShadeTrait)?.state).toBe(DeepShadeState.Idle);
        expect(guardian.get(GuardianTrait)?.fight.fighters).toBe(0);
        hit(scene, guardian, ada, 500);
        expect(guardian.get(HealthTrait)).toEqual({
            current: 1500,
            maximum: 2000,
        });
        //  Bea's tag and the guardian's strike on her that takes nothing
        //  count her as no fighter, so its health keeps one's scale.
        hit(scene, guardian, bea, 0);
        dealDamage(requireAuthority(scene.world), bea.character, {
            amount: 0,
            source: guardian,
        });
        scene.step(1 / 30);
        expect(guardian.get(HealthTrait)?.maximum).toBe(2000);
        expect(guardian.get(GuardianTrait)?.credit.fighters).toHaveLength(1);
    }, 30_000);

    it("hunts a player who hits it from past its notice", async () => {
        const scene = await openFort();
        //  It notices a player by the lamp at 25 m: she stands at 30 m,
        //  as a long gun would.
        const ada = scene.join("ada", 30, 0);
        scene.step(1);
        const guardian = requireGuardian(scene);
        expect(guardian.get(DeepShadeTrait)?.state).toBe(DeepShadeState.Idle);
        hit(scene, guardian, ada, 50);
        scene.step(0.5);
        expect(guardian.get(DeepShadeTrait)?.state).toBe(
            DeepShadeState.Chasing,
        );
        expect(guardian.get(ChaseTrait)?.target).toBe(ada.character);
    }, 30_000);

    it("counts a player it slammed once it first takes damage", async () => {
        const scene = await openFort();
        const ada = scene.join("ada", 2.5, 0);
        const bea = scene.join("bea", 0, 60);
        scene.step(0.2);
        const guardian = requireGuardian(scene);
        let ticks = 0;
        while (
            (ada.character.get(HealthTrait)?.current ?? 100) === 100 &&
            ticks++ < 30 * 5
        ) {
            scene.moveTo(ada.character, 2.5, 0);
        }
        expect(ada.character.get(HealthTrait)?.current).toBe(
            100 - guardianSlam.damage,
        );
        //  Hit by it alone, she is not yet counted.
        expect(guardian.get(HealthTrait)?.maximum).toBe(2000);
        hit(scene, guardian, bea, 100);
        expect(guardian.get(HealthTrait)?.maximum).toBe(3000);
    }, 30_000);

    it("stands at full health for one player, its fight empty, once it gives up", async () => {
        const scene = await openFort();
        const ada = scene.join("ada", 6, 0);
        const bea = scene.join("bea", 0, 60);
        scene.step(0.2);
        const guardian = requireGuardian(scene);
        hit(scene, guardian, ada, 400);
        hit(scene, guardian, bea, 400);
        expect(guardian.get(HealthTrait)?.maximum).toBe(3000);
        //  Both run past its leash and its notice, and 30 s pass.
        scene.moveTo(ada.character, 100, 0);
        scene.moveTo(bea.character, 0, 100);
        setUnixSeconds(
            readWritableWorld(scene.world),
            readUnixSeconds(scene.world) + 31,
        );
        scene.step(4);
        expect(guardian.get(HealthTrait)).toEqual({
            current: 2000,
            maximum: 2000,
        });
        expect(guardian.get(GuardianTrait)?.fight.touches).toEqual([]);
    }, 30_000);

    it("returns to its post with a reset fight when a visible player leads it into a narrow gap", async () => {
        const scene = await openFort();
        const writer = requireAuthority(scene.world);
        for (const z of [-10.9, 10.9])
            spawn(writer, {
                position: [7, 0, z],
                collider: { shape: box({ size: [1, 4, 20] }) },
            });
        // The short approach fits the Guardian but keeps it facing the gap.
        for (const z of [-2.02, 2.02])
            spawn(writer, {
                position: [4.75, 0, z],
                collider: { shape: box({ size: [3.5, 4, 0.3] }) },
            });
        const ada = scene.join("ada", 12, 0);
        scene.step(0.5);
        const guardian = requireGuardian(scene);
        const den = guardian.get(DeepShadeTrait)!.den;
        const post = guardian.get(TransformTrait)!.position.clone();
        scene.moveTo(guardian, 3, 0);
        hit(scene, guardian, ada, 400);
        expect(guardian.get(HealthTrait)?.current).toBe(1600);

        const isPressed = () =>
            readTrait(guardian, NavMeshMoveTrait)?.refusal ===
            NavMeshMoveRefusal.NoClearance;
        for (let tick = 0; tick < 90 && !isPressed(); tick++)
            scene.step(1 / 30);
        expect(isPressed()).toBe(true);
        const pressedAt = guardian.get(TransformTrait)!.position.x;
        expect(pressedAt - post.x).toBeGreaterThan(1);

        // The player strafes in sight on the far side of the gap.
        const until = readGameSeconds(scene.world) + 4.5;
        const instigator = readInstigator(scene.world, ada.character);
        const stepSeconds = 1 / readTickRate(scene.world);
        for (
            let tick = 0;
            readGameSeconds(scene.world) < until &&
            guardian.get(DeepShadeTrait)?.state === DeepShadeState.Chasing;
            tick++
        ) {
            expect(
                dealDamage(writer, guardian, { amount: 1, instigator }),
            ).toBeNull();
            teleport(writer, ada.character, {
                position: { x: 12, y: 0.5, z: Math.sin(tick / 6) * 0.15 },
                keepVelocity: false,
            });
            scene.step(stepSeconds);
        }
        expect(guardian.get(ChaseTrait)?.target).toBe(den);
        expect(guardian.get(HealthTrait)).toEqual({
            current: 2000,
            maximum: 2000,
        });
        expect(guardian.get(GuardianTrait)?.fight.touches).toEqual([]);
        expect(guardian.get(GuardianTrait)?.credit.fighters).toEqual([]);

        scene.moveTo(ada.character, 30, 0);
        scene.step(2);
        expect(guardian.get(TransformTrait)!.position.x).toBeLessThan(
            pressedAt - 1,
        );
    }, 30_000);

    it("pays its first clear a spark to each crediting group, and keeps the fall", async () => {
        const scene = await openFort();
        const writable = readWritableWorld(scene.world);
        const groupA = spawnTestGroup(writable, {
            leader: "ada",
            level: 3,
        });
        const groupB = spawnTestGroup(writable, {
            leader: "bea",
            level: 3,
        });
        const ada = scene.join("ada", 0, 60);
        const bea = scene.join("bea", 0, 62);
        expect(readPlayerId(ada.player)).toBe("ada");
        scene.step(1);
        const guardian = requireGuardian(scene);
        //  Past a tenth of its health for the two of them, the camp's rule.
        hit(scene, guardian, ada, 400);
        hit(scene, guardian, bea, 10_000);
        scene.step(0.5);
        expect(groupA.get(GroupTrait)?.sparks).toEqual([Spark.BandOne]);
        expect(groupB.get(GroupTrait)?.sparks).toEqual([Spark.BandOne]);
        //  No gather minutes at the fall: the chest holds each share.
        expect(countItem(ada.character, Material.Ember)).toBe(0);
        const holder = findGuardianRecord(scene.world, fort.id);
        const record = holder?.get(GuardianRecordTrait);
        expect(record?.fellAtSeconds).toBeGreaterThan(
            readUnixSeconds(scene.world) - 1,
        );
        expect(record?.clearedGroups).toHaveLength(2);
    }, 30_000);

    it("stands its chest at the fall for each crediting player: three ring-1 camps' embers and a bandage below the tonic's level, once each", async () => {
        const scene = await openFort();
        const writable = readWritableWorld(scene.world);
        spawnTestGroup(writable, { leader: "ada", level: 3 });
        const ada = scene.join("ada", 0, 60);
        const bea = scene.join("bea", 0, 62);
        scene.step(1);
        const guardian = requireGuardian(scene);
        hit(scene, guardian, ada, 10_000);
        scene.step(0.5);
        expect(isChestOffered(scene.world, ada.character, fort.id)).toBe(true);
        //  Bea never touched it: no share.
        expect(isChestOffered(scene.world, bea.character, fort.id)).toBe(false);
        expect(search(scene, ada)).toMatchObject({
            refusal: "",
            stacks: [
                { item: Material.Ember, count: 24 },
                { item: HealItem.Bandage, count: 1 },
            ],
        });
        expect(countItem(ada.character, Material.Ember)).toBe(24);
        expect(countItem(ada.character, HealItem.Bandage)).toBe(1);
        scene.step(1);
        expect(isChestOffered(scene.world, ada.character, fort.id)).toBe(false);
    }, 30_000);

    it("credits the group of a player who hit it and left before its fall", async () => {
        const scene = await openFort();
        const writable = readWritableWorld(scene.world);
        const groupA = spawnTestGroup(writable, {
            leader: "ada",
            level: 3,
        });
        spawnTestGroup(writable, { leader: "bea", level: 3 });
        const ada = scene.join("ada", 0, 60);
        const bea = scene.join("bea", 0, 62);
        scene.step(1);
        const guardian = requireGuardian(scene);
        hit(scene, guardian, ada, 400);
        dropPlayer(scene.world, ada.player);
        scene.step(0.5);
        hit(scene, guardian, bea, 10_000);
        scene.step(0.5);
        expect(groupA.get(GroupTrait)?.sparks).toEqual([Spark.BandOne]);
    }, 30_000);

    it("credits by the camp's rule: a tenth of its health, never a chip under it, and never a last hit alone", async () => {
        const scene = await openFort();
        const writable = readWritableWorld(scene.world);
        const groupA = spawnTestGroup(writable, { leader: "ada", level: 3 });
        const groupB = spawnTestGroup(writable, { leader: "bea", level: 3 });
        const groupC = spawnTestGroup(writable, { leader: "cal", level: 3 });
        const ada = scene.join("ada", 0, 60);
        const bea = scene.join("bea", 0, 62);
        const cal = scene.join("cal", 0, 64);
        scene.step(1);
        const guardian = requireGuardian(scene);
        //  Ada chips under a tenth, Bea takes all but the last 5 points,
        //  and Cal lands the last hit.
        hit(scene, guardian, ada, 100);
        const left = guardian.get(HealthTrait)?.current ?? 0;
        hit(scene, guardian, bea, left - 5);
        hit(scene, guardian, cal, 10_000);
        scene.step(0.5);
        expect(groupA.get(GroupTrait)?.sparks).toEqual([]);
        expect(groupB.get(GroupTrait)?.sparks).toEqual([Spark.BandOne]);
        expect(groupC.get(GroupTrait)?.sparks).toEqual([]);
        expect(isChestOffered(scene.world, bea.character, fort.id)).toBe(true);
        expect(isChestOffered(scene.world, ada.character, fort.id)).toBe(false);
        expect(isChestOffered(scene.world, cal.character, fort.id)).toBe(false);
    }, 30_000);

    it("credits a hit against the health the guardian had when it landed, so the crowd that joins after dilutes nobody", async () => {
        const scene = await openFort();
        const writable = readWritableWorld(scene.world);
        const groupA = spawnTestGroup(writable, { leader: "ada", level: 3 });
        const ada = scene.join("ada", 0, 20);
        scene.step(1);
        const guardian = requireGuardian(scene);
        const alone = guardian.get(HealthTrait)?.maximum ?? 0;
        //  An eighth of one player's health, then seven more join.
        hit(scene, guardian, ada, alone / 8);
        const crowd = ["bea", "cal", "dan", "eve", "fay", "gus", "hal"].map(
            (name, index) => scene.join(name, index - 3, 22),
        );
        scene.step(0.5);
        for (const joined of crowd) hit(scene, guardian, joined, 1);
        expect(guardian.get(HealthTrait)?.maximum).toBeGreaterThan(4 * alone);
        hit(scene, guardian, crowd[0], 1_000_000);
        scene.step(0.5);
        expect(groupA.get(GroupTrait)?.sparks).toEqual([Spark.BandOne]);
        expect(isChestOffered(scene.world, ada.character, fort.id)).toBe(true);
    }, 30_000);

    it("credits two hits of one step against the health each landed on, before either's resize", async () => {
        const scene = await openFort();
        const ada = scene.join("ada", 0, 20);
        scene.step(1);
        const guardian = requireGuardian(scene);
        const alone = guardian.get(HealthTrait)?.maximum ?? 0;
        hit(scene, guardian, ada, alone / 8);
        const bea = scene.join("bea", -1, 22);
        const cal = scene.join("cal", 1, 22);
        scene.step(0.5);
        //  Bea's hit adds a fighter, which resizes the guardian, before the
        //  room reads Cal's hit of the same step: a tenth and a little of
        //  the health both landed on.
        const writer = requireAuthority(scene.world);
        dealDamage(writer, guardian, {
            amount: 1,
            instigator: readInstigator(scene.world, bea.character),
        });
        dealDamage(writer, guardian, {
            amount: alone * 0.11,
            instigator: readInstigator(scene.world, cal.character),
        });
        scene.step(1 / 30);
        expect(guardian.get(HealthTrait)?.maximum).toBeGreaterThan(alone);
        hit(scene, guardian, ada, 1_000_000);
        scene.step(0.5);
        expect(isChestOffered(scene.world, cal.character, fort.id)).toBe(true);
        expect(isChestOffered(scene.world, bea.character, fort.id)).toBe(false);
    }, 30_000);

    it("stands no chest for a fall no player earned", async () => {
        const scene = await openFort();
        scene.join("ada", 0, 60);
        scene.step(1);
        dealDamage(requireAuthority(scene.world), requireGuardian(scene), {
            amount: 1_000_000,
        });
        scene.step(0.5);
        expect(findGuardian(scene.world, fort.id)).toBeNull();
        expect(findCampChest(scene.world, fort.id)).toBeNull();
    }, 30_000);

    it("reads Patrol returning while the room's bound has a body for its watch and none for it, and stands it once it has", async () => {
        const scene = await openFort();
        const writer = requireAuthority(scene.world);
        //  Room for the watch's two commons alone.
        const fillers = Array.from({ length: deepBodyBound - 2 }, () =>
            spawn(writer, {
                traits: [
                    DeepShadeTrait({ cell: guardCell }),
                    HealthTrait({ current: 1, maximum: 1 }),
                ],
            }),
        );
        scene.join("ada", 0, 60);
        scene.step(1);
        expect(findGuardian(scene.world, fort.id)).toBeNull();
        expect(readSiteState(scene.world, fort.id)?.state).toBe(
            SiteState.PatrolReturning,
        );
        for (const filler of fillers.slice(0, 2)) destroy(writer, filler);
        scene.step(1);
        expect(findGuardian(scene.world, fort.id)).not.toBeNull();
        expect(readSiteState(scene.world, fort.id)).toBeNull();
    }, 30_000);

    it("keeps its watch waiting beside its guardian when its player steps back inside the sleep reach, so its card never reads the guardian alone", async () => {
        //  40 m south of the meadow's middle, so a player stands 89 m off.
        const site: WatchFortSite = { ...fort, middle: { x: 0, z: -40 } };
        const scene = await openFort(site);
        const writer = requireAuthority(scene.world);
        const fillers = fillRoom(scene);
        const ada = scene.join("ada", 0, -20);
        scene.step(1);
        scene.moveTo(ada.character, 0, 49);
        scene.step(1);
        const entry = readSiteState(scene.world, site.id);
        expect(entry?.state).toBe(SiteState.PatrolReturning);
        expect(entry?.isGuardianWaiting).toBeFalsy();
        expect(
            describeSiteMark(site, entry, readUnixSeconds(scene.world))?.state,
        ).toBe("Patrol returning");
        //  A body frees: no guardian stands without its watch.
        destroy(writer, fillers[0]);
        scene.step(1);
        expect(findGuardian(scene.world, site.id)).toBeNull();
        for (const filler of fillers.slice(1, 3)) destroy(writer, filler);
        scene.step(1);
        expect(readFortGuards(scene, site)).toHaveLength(2);
        expect(findGuardian(scene.world, site.id)).not.toBeNull();
    }, 30_000);

    it("drops its watch's held reach with its guardian's withdrawn ask, so a player back at 89 m within a pass wakes neither", async () => {
        //  40 m south of the meadow's middle, so a player stands 89 m off.
        const site: WatchFortSite = { ...fort, middle: { x: 0, z: -40 } };
        const scene = await openFort(site);
        fillRoom(scene);
        const ada = scene.join("ada", 0, -20);
        scene.step(1);
        expect(isSiteAskWaiting(scene.world, `guardian:${site.id}`)).toBe(true);
        //  Ada leaves for one pass, unwarned, and Bea comes to 89 m.
        scene.leave(ada.player);
        scene.step(0.5);
        expect(isSiteAskWaiting(scene.world, `guardian:${site.id}`)).toBe(
            false,
        );
        scene.join("bea", 0, 49);
        scene.step(0.5);
        expect(isSiteAskWaiting(scene.world, `guards:${site.id}`)).toBe(false);
        expect(readSiteReserve(scene.world)).toBe(0);
    }, 30_000);

    it("keeps its watch's own countdown while only its guardian waits for the room's bound", async () => {
        const scene = await openFort();
        const writable = readWritableWorld(scene.world);
        const writer = requireAuthority(scene.world);
        const ada = scene.join("ada", 0, 40);
        scene.step(1);
        hit(scene, requireGuardian(scene), ada, 1_000_000);
        scene.step(1);
        const fell =
            findGuardianRecord(scene.world, fort.id)?.get(GuardianRecordTrait)
                ?.fellAtSeconds ?? 0;
        const due = fell + readGuardianReturnSeconds(Band.First);
        //  Its watch falls 30 s before its guardian's return: its own
        //  timer runs past it.
        setUnixSeconds(writable, due - 30);
        scene.step(1);
        for (const guard of readFortGuards(scene))
            dealDamage(writer, guard, { amount: 1_000_000 });
        scene.step(1);
        const watchAt = readSiteState(scene.world, fort.id)?.returnAtSeconds;
        expect(watchAt).toBeGreaterThan(due);
        fillRoom(scene);
        setUnixSeconds(writable, due);
        scene.step(1);
        expect(findGuardian(scene.world, fort.id)).toBeNull();
        const entry = readSiteState(scene.world, fort.id);
        expect(entry).toEqual({
            site: fort.id,
            state: SiteState.PatrolReturning,
            returnAtSeconds: watchAt,
            guardianAtSeconds: due,
            isGuardianWaiting: true,
        });
        //  Its card says the guardian, not the patrol, is coming back,
        //  beside its watch's own countdown.
        expect(
            describeSiteMark(fort, entry, readUnixSeconds(scene.world)),
        ).toMatchObject({
            state: "Guardian returning",
            notes: [expect.stringMatching(/^Guards back in /)],
        });
    }, 30_000);

    for (const [by, isGuardianKnockout] of [
        ["a blow of no guardian's", false],
        ["the guardian itself", true],
    ] as const)
        it(`credits a revive only in the fight of the guardian that knocked the revived player out, here ${by}`, async () => {
            const scene = await openFort();
            const writable = readWritableWorld(scene.world);
            const groupA = spawnTestGroup(writable, {
                leader: "ada",
                level: 3,
            });
            const ada = scene.join("ada", 0, 60);
            const bea = scene.join("bea", 0, 61);
            const cyd = scene.join("cyd", 0, 64);
            scene.step(1);
            const guardian = requireGuardian(scene);
            //  Both chip it under a tenth, so a revive is Ada's only way in.
            hit(scene, guardian, ada, 10);
            hit(scene, guardian, bea, 10);
            dealDamage(requireAuthority(scene.world), bea.character, {
                amount: 1000,
                ...(isGuardianKnockout && { source: guardian }),
            });
            scene.step(0.1);
            writeCommand(requireAuthority(scene.world), ada.player, {
                command: deep.commands.revive,
                payload: {},
            });
            scene.step(0.5);
            hit(scene, guardian, cyd, 1_000_000);
            scene.step(0.5);
            expect(groupA.get(GroupTrait)?.sparks).toEqual(
                isGuardianKnockout ? [Spark.BandOne] : [],
            );
        }, 30_000);

    it("credits a revive in the step its guardian falls", async () => {
        const scene = await openFort();
        const writable = readWritableWorld(scene.world);
        const groupA = spawnTestGroup(writable, { leader: "ada", level: 3 });
        const ada = scene.join("ada", 0, 60);
        const bea = scene.join("bea", 0, 61);
        const cyd = scene.join("cyd", 0, 64);
        scene.step(1);
        const guardian = requireGuardian(scene);
        hit(scene, guardian, ada, 10);
        dealDamage(requireAuthority(scene.world), bea.character, {
            amount: 1000,
            source: guardian,
        });
        scene.step(0.1);
        writeCommand(requireAuthority(scene.world), ada.player, {
            command: deep.commands.revive,
            payload: {},
        });
        dealDamage(requireAuthority(scene.world), guardian, {
            amount: 1_000_000,
            instigator: readInstigator(scene.world, cyd.character),
        });
        scene.step(1 / 30);
        scene.step(0.5);
        expect(groupA.get(GroupTrait)?.sparks).toEqual([Spark.BandOne]);
    }, 30_000);

    it("credits no revive of a knockout from a fight its guardian gave up", async () => {
        const scene = await openFort();
        const writable = readWritableWorld(scene.world);
        const groupA = spawnTestGroup(writable, { leader: "ada", level: 3 });
        const ada = scene.join("ada", 0, 60);
        const bea = scene.join("bea", 0, 61);
        const cyd = scene.join("cyd", 0, 64);
        scene.step(1);
        const guardian = requireGuardian(scene);
        hit(scene, guardian, ada, 10);
        dealDamage(requireAuthority(scene.world), bea.character, {
            amount: 1000,
            source: guardian,
        });
        scene.step(0.1);
        //  Every fighter steps past its leash and its notice, and it gives
        //  up: the knockout ends with that fight.
        scene.moveTo(ada.character, 100, 0);
        scene.moveTo(bea.character, 0, 100);
        scene.moveTo(cyd.character, -100, 0);
        setUnixSeconds(writable, readUnixSeconds(scene.world) + 31);
        scene.step(16);
        expect(guardian.get(GuardianTrait)?.fight.touches).toEqual([]);
        //  The next attempt: Ada chips it and revives Bea, and Cyd fells it.
        scene.moveTo(ada.character, 0, 60);
        scene.moveTo(bea.character, 0, 61);
        scene.moveTo(cyd.character, 0, 64);
        hit(scene, guardian, ada, 10);
        writeCommand(requireAuthority(scene.world), ada.player, {
            command: deep.commands.revive,
            payload: {},
        });
        scene.step(0.5);
        hit(scene, guardian, cyd, 1_000_000);
        scene.step(0.5);
        expect(groupA.get(GroupTrait)?.sparks).toEqual([]);
    }, 30_000);

    it("credits a revive of its own knockout to no watch's fight beside it", async () => {
        const scene = await openFort();
        const ada = scene.join("ada", 0, 30);
        const bea = scene.join("bea", 0, 31);
        scene.step(1);
        const guardian = requireGuardian(scene);
        //  Ada joins the watch's fight.
        const [common] = readFortGuards(scene);
        dealDamage(requireAuthority(scene.world), common, {
            amount: 1,
            instigator: readInstigator(scene.world, ada.character),
        });
        scene.step(1 / 30);
        dealDamage(requireAuthority(scene.world), bea.character, {
            amount: 1000,
            source: guardian,
        });
        scene.step(0.1);
        writeCommand(requireAuthority(scene.world), ada.player, {
            command: deep.commands.revive,
            payload: {},
        });
        scene.step(0.5);
        const fight = findLandmarkWatch(scene.world, fort.id)?.get(
            LandmarkWatchTrait,
        )?.fight;
        const fighter = fight?.fighters.find(
            (each) => each.player === readPlayerId(ada.player),
        );
        expect(fighter?.hits).toBeGreaterThan(0);
        expect(fighter?.revives).toBe(0);
    }, 30_000);

    it("stands its watch ahead of its told guardian when a player comes back to 90 m after the watch slept, so the guardian never stands alone", async () => {
        //  40 m south of the meadow's middle, so a player stands 89 m off.
        const site: WatchFortSite = { ...fort, middle: { x: 0, z: -40 } };
        const scene = await openFort(site);
        const writable = readWritableWorld(scene.world);
        const writer = requireAuthority(scene.world);
        const ada = scene.join("ada", 0, -20);
        scene.step(1);
        hit(scene, requireGuardian(scene, site), ada, 1_000_000);
        scene.step(1);
        const fell =
            findGuardianRecord(scene.world, site.id)?.get(GuardianRecordTrait)
                ?.fellAtSeconds ?? 0;
        const due = fell + readGuardianReturnSeconds(Band.First);
        //  Ada hears the tell 75 m out beside its standing watch, then
        //  leaves, and the watch sleeps.
        scene.moveTo(ada.character, 0, 35);
        setUnixSeconds(writable, due - guardianTellSeconds + 1);
        scene.step(1);
        expect(
            findGuardianRecord(scene.world, site.id)?.get(GuardianToldTrait)
                ?.returnAtSeconds,
        ).toBe(due);
        expect(readFortGuards(scene, site)).toHaveLength(2);
        scene.leave(ada.player);
        scene.step(1);
        expect(readFortGuards(scene, site)).toHaveLength(0);
        //  Bea comes to 89 m after the return, one body free.
        setUnixSeconds(writable, due + 1);
        const fillers = fillRoom(scene);
        destroy(writer, fillers[0]);
        scene.join("bea", 0, 49);
        scene.step(1);
        expect(findGuardian(scene.world, site.id)).toBeNull();
        const entry = readSiteState(scene.world, site.id);
        expect(entry?.state).toBe(SiteState.PatrolReturning);
        expect(entry?.isGuardianWaiting).toBeFalsy();
        //  Room for both: the watch and its guardian stand.
        for (const filler of fillers.slice(1, 3)) destroy(writer, filler);
        scene.step(1);
        expect(readFortGuards(scene, site)).toHaveLength(2);
        expect(findGuardian(scene.world, site.id)).not.toBeNull();
    }, 30_000);

    it("stands at its return for a player its tell reached who stepped back to 90 m, and never on a player", async () => {
        //  40 m south of the meadow's middle, so a player stands 90 m off.
        const site: WatchFortSite = { ...fort, middle: { x: 0, z: -40 } };
        const scene = await openFort(site);
        const writable = readWritableWorld(scene.world);
        const ada = scene.join("ada", 0, -20);
        const bea = scene.join("bea", 0, -20);
        scene.step(1);
        hit(scene, requireGuardian(scene, site), ada, 1_000_000);
        scene.step(1);
        const fell =
            findGuardianRecord(scene.world, site.id)?.get(GuardianRecordTrait)
                ?.fellAtSeconds ?? 0;
        const due = fell + readGuardianReturnSeconds(Band.First);
        //  Ada hears the tell 75 m out, then steps back to 90 m.
        scene.moveTo(ada.character, 0, 35);
        scene.leave(bea.player);
        setUnixSeconds(writable, due - guardianTellSeconds + 1);
        scene.step(1);
        const holder = findGuardianRecord(scene.world, site.id);
        expect(holder?.get(GuardianToldTrait)?.returnAtSeconds).toBe(due);
        scene.moveTo(ada.character, 0, 50);
        setUnixSeconds(writable, due);
        scene.step(1);
        expect(findGuardian(scene.world, site.id)).not.toBeNull();
        //  Its next return finds a player on its post: it stands clear.
        hit(scene, requireGuardian(scene, site), ada, 1_000_000);
        scene.step(1);
        const post = placeInYard(site, site.guardian);
        scene.moveTo(ada.character, post.x, post.z);
        const next =
            (findGuardianRecord(scene.world, site.id)?.get(GuardianRecordTrait)
                ?.fellAtSeconds ?? 0) + readGuardianReturnSeconds(Band.First);
        setUnixSeconds(writable, next);
        scene.step(1);
        const at = requireGuardian(scene, site).get(TransformTrait)?.position;
        const feet = ada.character.get(TransformTrait)?.position;
        expect(
            Math.hypot(
                (at?.x ?? 0) - (feet?.x ?? 0),
                (at?.z ?? 0) - (feet?.z ?? 0),
            ),
        ).toBeGreaterThanOrEqual(3);
    }, 30_000);

    it("keeps its chest, open to its shares, while its due guardian waits on the room's bound, and takes it as the guardian stands", async () => {
        const scene = await openFort();
        const writable = readWritableWorld(scene.world);
        const ada = scene.join("ada", 0, 20);
        const bea = scene.join("bea", 3, 20);
        scene.step(1);
        const guardian = requireGuardian(scene);
        hit(scene, guardian, ada, 600);
        hit(scene, guardian, bea, 1_000_000);
        scene.step(1);
        expect(findCampChest(scene.world, fort.id)).not.toBeNull();
        const fell =
            findGuardianRecord(scene.world, fort.id)?.get(GuardianRecordTrait)
                ?.fellAtSeconds ?? 0;
        const fillers = fillRoom(scene);
        setUnixSeconds(writable, fell + readGuardianReturnSeconds(Band.First));
        scene.step(1);
        expect(findGuardian(scene.world, fort.id)).toBeNull();
        expect(findCampChest(scene.world, fort.id)).not.toBeNull();
        expect(search(scene, ada)).toMatchObject({ refusal: "" });
        for (const filler of fillers)
            destroy(requireAuthority(scene.world), filler);
        scene.step(1);
        expect(findGuardian(scene.world, fort.id)).not.toBeNull();
        expect(findCampChest(scene.world, fort.id)).toBeNull();
    }, 30_000);

    for (const [band, returnSeconds] of [
        [Band.First, 300],
        [Band.Second, 600],
    ] as const)
        it(`stands again ${returnSeconds / 60} min after its fall in band ${band}, with a crowd near and a 10 s tell`, async () => {
            const site = { ...fort, band };
            const scene = await openFort(site);
            const ada = scene.join("ada", 0, 20);
            scene.join("bea", 3, 20);
            scene.join("cyd", -3, 20);
            scene.step(1);
            hit(scene, requireGuardian(scene, site), ada, 1_000_000);
            scene.step(1);
            expect(findGuardian(scene.world, site.id)).toBeNull();
            expect(findCampChest(scene.world, site.id)).not.toBeNull();
            const fell =
                findGuardianRecord(scene.world, site.id)?.get(
                    GuardianRecordTrait,
                )?.fellAtSeconds ?? 0;
            const writable = readWritableWorld(scene.world);
            const holder = findGuardianRecord(scene.world, site.id);
            const told = () =>
                holder?.get(GuardianToldTrait)?.returnAtSeconds ?? -1;
            setUnixSeconds(
                writable,
                fell + returnSeconds - guardianTellSeconds - 2,
            );
            scene.step(1);
            expect(told()).toBe(-1);
            setUnixSeconds(
                writable,
                fell + returnSeconds - guardianTellSeconds + 1,
            );
            scene.step(1);
            expect(told()).toBe(fell + returnSeconds);
            expect(findGuardian(scene.world, site.id)).toBeNull();
            expect(findCampChest(scene.world, site.id)).not.toBeNull();
            setUnixSeconds(writable, fell + returnSeconds);
            scene.step(1);
            expect(findGuardian(scene.world, site.id)).not.toBeNull();
            expect(findCampChest(scene.world, site.id)).toBeNull();
        }, 30_000);
});
