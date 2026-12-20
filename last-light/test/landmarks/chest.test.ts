// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    CommandStatus,
    createQuery,
    dealDamage,
    HealthTrait,
    readEach,
    readPlayerId,
    readTickIndex,
    readWorldTick,
    requireAuthority,
    TransformTrait,
    writeCommand,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    addInventory,
    addItem,
    countItem,
    removeItem,
} from "@spawnite/engine/inventory";
import {
    addPlayer,
    pressInteract,
    readHeldEvents,
    readWritableWorld,
    setTraitForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import {
    CampChestTrait,
    ChestAnsweredEvent,
    findCampChest,
    findLandmarkChest,
    isChestOffered,
    readCampChestShare,
} from "../../src/landmarks/chest";
import { ChestRefusal, LandmarkTrait } from "../../src/landmarks/record";
import { Material } from "../../src/gathering/resources";
import {
    burntCamps,
    guardReturn,
    placeInYard,
    bandOneFort,
    sulfurWorkings,
    type BurntCampSite,
    type SulfurWorkingSite,
    type WatchFortSite,
    type CampChestSite,
} from "../../src/landmarks/sites";
import { LandmarkGuardTrait } from "../../src/deep/traits";
import { findKnockoutSite, readChasingSites } from "../../src/landmarks/guards";
import { findGuardian } from "../../src/landmarks/guardian";
import { DeepShadeState, DeepShadeTrait } from "../../src/deep/population";
import { deep } from "../../src/deep/deep.plugin";
import { openDeep, type DeepScene } from "../deep/scene";
import { pastLine, wedgeMiddleDegrees } from "../pastLine";

//  A camp's chest on the knockout's meadow: it stands at the clear, opens
//  once for each credited player with the player's own roll of its ring's
//  row, refuses a full bag and leaves the same prize, scales its
//  materials in the PvP zone, and goes at its guards' return. A sulfur
//  working stands none.

/** The first burnt camp, moved onto the meadow, its gate to the east. */
const camp: BurntCampSite = {
    ...burntCamps[0],
    middle: { x: 25, z: 25 },
    gateBearing: 0,
};
const campChestAt = placeInYard(camp, camp.chest);

const guardQuery = createQuery(LandmarkGuardTrait, HealthTrait);

/** The camp's standing guards, by slot. */
function readCampGuards(world: World, site: string = camp.id): Entity[] {
    const found: [number, Entity][] = [];
    readEach(world, guardQuery, ([guard, health], entity) => {
        if (guard.site === site && guard.slot >= 0 && health.current > 0)
            found.push([guard.slot, entity]);
    });
    return found.sort((a, b) => a[0] - b[0]).map(([, entity]) => entity);
}

/** A blow of `amount` on `guard` by `by`'s character, a step taken. */
function strike(
    deepScene: DeepScene,
    guard: Entity | undefined,
    by: Entity,
    amount: number,
) {
    if (!guard) throw new Error("no guard");
    dealDamage(requireAuthority(deepScene.world), guard, {
        amount,
        source: by,
    });
    deepScene.step(0.1);
}

/** `character` stood at the camp's chest and its E pressed, a step taken. */
function searchCamp(
    deepScene: DeepScene,
    character: Entity,
    site: CampChestSite = camp,
) {
    const at = placeInYard(site, site.chest);
    deepScene.moveTo(character, at.x + 1, at.z);
    const chest = findCampChest(deepScene.world, site.id);
    if (!chest) throw new Error("no camp chest stands");
    pressInteract(readWritableWorld(deepScene.world), character, chest, {
        clicked: true,
    });
    deepScene.step(1 / 60);
    return readHeldEvents(deepScene.world, ChestAnsweredEvent).at(-1);
}

/** The full health of one of the camp's guards. */
function readGuardHealth(deepScene: DeepScene) {
    const health = readCampGuards(deepScene.world)[0]?.get(HealthTrait);
    if (!health) throw new Error("no guard");
    return health.maximum;
}

describe("a camp's chest", () => {
    it("offers a returning player their existing chest share on the refresh tick", async () => {
        const scene = await openDeep({ sites: [camp], tickRate: 20 });
        const { world } = scene;
        const writable = readWritableWorld(world);
        const first = scene.join("ada", camp.middle.x, 30);
        const account = readPlayerId(first.player);
        scene.step(1);
        for (const guard of readCampGuards(world))
            strike(scene, guard, first.character, 1000);
        const chest = findCampChest(world, camp.id);
        if (!chest) throw new Error("no camp chest stands");
        expect(isChestOffered(world, first.character, camp.id)).toBe(true);
        scene.leave(first.player);

        const tick = readTickIndex(readWorldTick(world));
        const untilBoundary = (20 - (tick % 20)) % 20;
        scene.step((untilBoundary + 1) / 20);
        const character = spawnBareCharacter(writable, {
            position: { x: campChestAt.x + 1, y: 0.5, z: campChestAt.z },
            facing: 0,
            health: { current: 100, maximum: 100 },
        });
        addInventory(requireAuthority(writable), character, 16);
        addPlayer(writable, { name: "ada", account, controlled: character });
        expect(isChestOffered(world, character, camp.id)).toBe(false);

        scene.step(19 / 20);
        expect(isChestOffered(world, character, camp.id)).toBe(false);
        scene.step(1 / 20);
        expect(isChestOffered(world, character, camp.id)).toBe(true);
        pressInteract(writable, character, chest, { clicked: true });
        scene.step(1 / 20);
        expect(readHeldEvents(world, ChestAnsweredEvent).at(-1)).toMatchObject({
            refusal: "",
        });
    });

    it("stands at its spot when the last guard falls, and not before", async () => {
        const deepScene = await openDeep({ sites: [camp] });
        const { character } = deepScene.join("ada", camp.middle.x, 30);
        deepScene.step(1);
        const guards = readCampGuards(deepScene.world);
        expect(guards).toHaveLength(2);
        strike(deepScene, guards[0], character, 1000);
        expect(findCampChest(deepScene.world, camp.id)).toBeNull();
        strike(deepScene, guards[1], character, 1000);
        const chest = findCampChest(deepScene.world, camp.id);
        const at = chest?.get(TransformTrait)?.position;
        if (!at) throw new Error("no camp chest stands");
        expect(Math.hypot(at.x - campChestAt.x, at.z - campChestAt.z)).toBe(0);
        //  It keeps no record in the world's save.
        expect(chest?.has(LandmarkTrait)).toBe(false);
    });

    it("opens once for each credited player for the player's own roll of its ring's row, and holds nothing for a late tag", async () => {
        const deepScene = await openDeep({ sites: [camp] });
        const ada = deepScene.join("ada", camp.middle.x, 30);
        const bo = deepScene.join("bo", camp.middle.x + 2, 30);
        const cy = deepScene.join("cy", camp.middle.x - 2, 30);
        deepScene.step(1);
        const health = readGuardHealth(deepScene);
        const [first, second] = readCampGuards(deepScene.world);
        strike(deepScene, first, ada.character, 1000);
        //  Bo takes 15% of the guards' health, Cy 2.5%.
        strike(deepScene, second, bo.character, health * 0.3);
        strike(deepScene, second, cy.character, health * 0.05);
        strike(deepScene, second, ada.character, 1000);
        const seed = findCampChest(deepScene.world, camp.id)?.get(
            CampChestTrait,
        )?.seed;
        if (seed === undefined) throw new Error("no camp chest stands");
        for (const opener of [ada, bo]) {
            expect(
                isChestOffered(deepScene.world, opener.character, camp.id),
            ).toBe(true);
            const { stacks } = readCampChestShare(
                deepScene.world,
                camp,
                seed,
                readPlayerId(opener.player),
            );
            //  The ring's floor in every share.
            expect(stacks[0]).toEqual({ item: Material.Ember, count: 8 });
            const answer = searchCamp(deepScene, opener.character);
            expect(answer).toMatchObject({ refusal: "", stacks });
            for (const { item, count } of stacks)
                expect(countItem(opener.character, item)).toBe(count);
            //  Once this clear: nothing more for the opener.
            deepScene.step(1);
            expect(
                isChestOffered(deepScene.world, opener.character, camp.id),
            ).toBe(false);
            expect(searchCamp(deepScene, opener.character)).toBeUndefined();
        }
        expect(isChestOffered(deepScene.world, cy.character, camp.id)).toBe(
            false,
        );
        expect(searchCamp(deepScene, cy.character)).toBeUndefined();
        expect(countItem(cy.character, Material.Ember)).toBe(0);
    });

    it("credits a revive by a player who landed a hit on the camp's guards", async () => {
        const deepScene = await openDeep({ sites: [camp] });
        const ada = deepScene.join("ada", camp.middle.x, 30);
        const bo = deepScene.join("bo", camp.middle.x + 1, 30);
        deepScene.step(1);
        const [first, second] = readCampGuards(deepScene.world);
        strike(deepScene, first, ada.character, 1);
        deepScene.knockOut(bo.character);
        expect(deepScene.ask(ada.player, "revive")?.status).toBe(
            CommandStatus.Accepted,
        );
        strike(deepScene, first, bo.character, 1000);
        strike(deepScene, second, bo.character, 1000);
        expect(isChestOffered(deepScene.world, ada.character, camp.id)).toBe(
            true,
        );
    });

    it.each([
        ["a blow of no guard's", false],
        ["the camp's own guard", true],
    ])(
        "credits a revive in the step the last guard falls, as one before it, the player downed by %s",
        async (_by, isGuardKnockout) => {
            const deepScene = await openDeep({ sites: [camp] });
            const ada = deepScene.join("ada", camp.middle.x, 30);
            const bo = deepScene.join("bo", camp.middle.x + 1, 30);
            const cy = deepScene.join("cy", camp.middle.x - 1, 30);
            deepScene.step(1);
            const [first, second] = readCampGuards(deepScene.world);
            strike(deepScene, first, ada.character, 1);
            if (isGuardKnockout) {
                dealDamage(requireAuthority(deepScene.world), bo.character, {
                    amount: 100,
                    source: second,
                });
                deepScene.step(0.1);
            } else deepScene.knockOut(bo.character);
            //  Ada's revive and Cy's two kills land in one step.
            const authority = requireAuthority(deepScene.world);
            writeCommand(authority, ada.player, {
                command: deep.commands.revive,
                payload: {},
            });
            for (const guard of [first, second])
                dealDamage(authority, guard ?? first, {
                    amount: 1000,
                    source: cy.character,
                });
            deepScene.step(0.1);
            expect(findCampChest(deepScene.world, camp.id)).not.toBeNull();
            expect(
                isChestOffered(deepScene.world, ada.character, camp.id),
            ).toBe(true);
        },
    );

    it("credits a revive in a chase before anyone's hit, once the reviver hits", async () => {
        const deepScene = await openDeep({ sites: [camp] });
        const ada = deepScene.join("ada", camp.middle.x, 30);
        const bo = deepScene.join("bo", camp.middle.x + 1, 30);
        deepScene.step(1);
        const [first, second] = readCampGuards(deepScene.world);
        deepScene.knockOut(bo.character);
        //  A guard chases, as the Deep's hunt sets it on a noticed player;
        //  the scene's meadow has no hunt of its own.
        const shade = first?.get(DeepShadeTrait);
        if (!first || !shade) throw new Error("no guard");
        setTraitForTest(first, DeepShadeTrait, {
            ...shade,
            state: DeepShadeState.Chasing,
        });
        expect(readChasingSites(deepScene.world).has(camp.id)).toBe(true);
        expect(deepScene.ask(ada.player, "revive")?.status).toBe(
            CommandStatus.Accepted,
        );
        strike(deepScene, first, ada.character, 1);
        strike(deepScene, first, bo.character, 1000);
        strike(deepScene, second, bo.character, 1000);
        expect(isChestOffered(deepScene.world, ada.character, camp.id)).toBe(
            true,
        );
    });

    it("counts no revive beside a camp whose guards stand calm, unfought", async () => {
        const deepScene = await openDeep({ sites: [camp] });
        //  45 m off the camp's middle, within a revive's 60 m.
        const ada = deepScene.join("ada", camp.middle.x - 45, camp.middle.z);
        const bo = deepScene.join("bo", camp.middle.x - 45, camp.middle.z + 1);
        deepScene.step(1);
        expect(readChasingSites(deepScene.world).has(camp.id)).toBe(false);
        deepScene.knockOut(bo.character);
        expect(deepScene.ask(ada.player, "revive")?.status).toBe(
            CommandStatus.Accepted,
        );
        const [first, second] = readCampGuards(deepScene.world);
        strike(deepScene, first, ada.character, 1);
        strike(deepScene, first, bo.character, 1000);
        strike(deepScene, second, bo.character, 1000);
        expect(isChestOffered(deepScene.world, ada.character, camp.id)).toBe(
            false,
        );
    });

    it("gives a revive between two fights to the nearer one alone", async () => {
        const near = camp;
        const far: BurntCampSite = {
            ...burntCamps[1],
            middle: { x: -25, z: 25 },
            gateBearing: 0,
        };
        const deepScene = await openDeep({ sites: [near, far] });
        //  15 m from the near camp's middle, 35 m from the far one's.
        const ada = deepScene.join("ada", 10, 25);
        const bo = deepScene.join("bo", 11, 25);
        deepScene.step(1);
        const nearGuards = readCampGuards(deepScene.world, near.id);
        const farGuards = readCampGuards(deepScene.world, far.id);
        strike(deepScene, nearGuards[0], bo.character, 1);
        strike(deepScene, farGuards[0], bo.character, 1);
        deepScene.knockOut(bo.character);
        expect(deepScene.ask(ada.player, "revive")?.status).toBe(
            CommandStatus.Accepted,
        );
        for (const guards of [nearGuards, farGuards]) {
            strike(deepScene, guards[0], ada.character, 1);
            for (const guard of guards)
                strike(deepScene, guard, bo.character, 1000);
        }
        expect(isChestOffered(deepScene.world, ada.character, near.id)).toBe(
            true,
        );
        expect(isChestOffered(deepScene.world, ada.character, far.id)).toBe(
            false,
        );
    });

    it("gives a revive to the fight whose guard downed the player, though another is nearer", async () => {
        const near = camp;
        const far: BurntCampSite = {
            ...burntCamps[1],
            middle: { x: -25, z: 25 },
            gateBearing: 0,
        };
        const deepScene = await openDeep({ sites: [near, far] });
        const ada = deepScene.join("ada", 10, 25);
        const bo = deepScene.join("bo", 11, 25);
        deepScene.step(1);
        const nearGuards = readCampGuards(deepScene.world, near.id);
        const farGuards = readCampGuards(deepScene.world, far.id);
        strike(deepScene, nearGuards[0], bo.character, 1);
        strike(deepScene, farGuards[0], bo.character, 1);
        //  The far camp's guard downs Bo.
        dealDamage(requireAuthority(deepScene.world), bo.character, {
            amount: 100,
            source: farGuards[0],
        });
        deepScene.step(0.1);
        expect(deepScene.ask(ada.player, "revive")?.status).toBe(
            CommandStatus.Accepted,
        );
        for (const guards of [nearGuards, farGuards]) {
            strike(deepScene, guards[0], ada.character, 1);
            for (const guard of guards)
                strike(deepScene, guard, bo.character, 1000);
        }
        expect(isChestOffered(deepScene.world, ada.character, far.id)).toBe(
            true,
        );
        expect(isChestOffered(deepScene.world, ada.character, near.id)).toBe(
            false,
        );
    });

    it("gives a revive to the fight whose guard downed the player though that fight was not yet under way, and none to a nearer fight", async () => {
        const fought = camp;
        const downer: BurntCampSite = {
            ...burntCamps[1],
            middle: { x: -25, z: 25 },
            gateBearing: 0,
        };
        const deepScene = await openDeep({ sites: [fought, downer] });
        const ada = deepScene.join("ada", 10, 25);
        const bo = deepScene.join("bo", 11, 25);
        deepScene.step(1);
        const foughtGuards = readCampGuards(deepScene.world, fought.id);
        const downerGuards = readCampGuards(deepScene.world, downer.id);
        strike(deepScene, foughtGuards[0], ada.character, 1);
        //  The other camp's guard downs Bo, its fight not under way: no
        //  hit on its guards, none of them chasing.
        dealDamage(requireAuthority(deepScene.world), bo.character, {
            amount: 100,
            source: downerGuards[0],
        });
        deepScene.step(0.1);
        expect(deepScene.ask(ada.player, "revive")?.status).toBe(
            CommandStatus.Accepted,
        );
        strike(deepScene, downerGuards[0], ada.character, 1);
        for (const guards of [foughtGuards, downerGuards])
            for (const guard of guards)
                strike(deepScene, guard, bo.character, 1000);
        expect(isChestOffered(deepScene.world, ada.character, downer.id)).toBe(
            true,
        );
        expect(isChestOffered(deepScene.world, ada.character, fought.id)).toBe(
            false,
        );
    });

    it("gives a revive to the fight whose guard downed the player past the fallback's reach", async () => {
        const deepScene = await openDeep({ sites: [camp] });
        const ada = deepScene.join("ada", camp.middle.x, 30);
        const bo = deepScene.join("bo", camp.middle.x + 1, 30);
        deepScene.step(1);
        const [first, second] = readCampGuards(deepScene.world);
        strike(deepScene, first, ada.character, 1);
        //  A caster's brand can down a player past 60 m from the yard.
        deepScene.moveTo(bo.character, -40, -20);
        deepScene.moveTo(ada.character, -39, -20);
        dealDamage(requireAuthority(deepScene.world), bo.character, {
            amount: 100,
            source: first,
        });
        deepScene.step(0.1);
        expect(deepScene.ask(ada.player, "revive")?.status).toBe(
            CommandStatus.Accepted,
        );
        strike(deepScene, first, bo.character, 1000);
        strike(deepScene, second, bo.character, 1000);
        expect(isChestOffered(deepScene.world, ada.character, camp.id)).toBe(
            true,
        );
    });

    it("counts no revive past the fallback's reach where no guard downed the player", async () => {
        const deepScene = await openDeep({ sites: [camp] });
        const ada = deepScene.join("ada", camp.middle.x, 30);
        const bo = deepScene.join("bo", camp.middle.x + 1, 30);
        deepScene.step(1);
        const [first, second] = readCampGuards(deepScene.world);
        strike(deepScene, first, ada.character, 1);
        deepScene.moveTo(bo.character, -40, -20);
        deepScene.moveTo(ada.character, -39, -20);
        deepScene.knockOut(bo.character);
        expect(deepScene.ask(ada.player, "revive")?.status).toBe(
            CommandStatus.Accepted,
        );
        strike(deepScene, first, bo.character, 1000);
        strike(deepScene, second, bo.character, 1000);
        expect(isChestOffered(deepScene.world, ada.character, camp.id)).toBe(
            false,
        );
    });

    it("forgets a guard's knockout once the player gives up or leaves, the fight still under way", async () => {
        const deepScene = await openDeep({ sites: [camp] });
        const ada = deepScene.join("ada", camp.middle.x, 30);
        const bo = deepScene.join("bo", camp.middle.x + 1, 30);
        deepScene.step(1);
        const [first] = readCampGuards(deepScene.world);
        strike(deepScene, first, ada.character, 1);
        for (const { character } of [ada, bo])
            dealDamage(requireAuthority(deepScene.world), character, {
                amount: 100,
                source: first,
            });
        deepScene.step(0.1);
        const adaId = readPlayerId(ada.player);
        const boId = readPlayerId(bo.player);
        expect(findKnockoutSite(deepScene.world, adaId)).toBe(camp.id);
        expect(findKnockoutSite(deepScene.world, boId)).toBe(camp.id);
        deepScene.ask(ada.player, "giveUp");
        deepScene.step(1);
        expect(findKnockoutSite(deepScene.world, adaId)).toBeUndefined();
        expect(findKnockoutSite(deepScene.world, boId)).toBe(camp.id);
        deepScene.leave(bo.player);
        deepScene.step(1);
        expect(findKnockoutSite(deepScene.world, boId)).toBeUndefined();
    });

    it("gives a revive to the nearer fight where a blow of no guard's downed the player after another fight's guard struck", async () => {
        const near = camp;
        const far: BurntCampSite = {
            ...burntCamps[1],
            middle: { x: -25, z: 25 },
            gateBearing: 0,
        };
        const deepScene = await openDeep({ sites: [near, far] });
        const ada = deepScene.join("ada", 10, 25);
        const bo = deepScene.join("bo", 11, 25);
        deepScene.step(1);
        const nearGuards = readCampGuards(deepScene.world, near.id);
        const farGuards = readCampGuards(deepScene.world, far.id);
        strike(deepScene, nearGuards[0], bo.character, 1);
        strike(deepScene, farGuards[0], bo.character, 1);
        //  The far camp's guard chips Bo, then a blow of no guard's downs
        //  Bo.
        dealDamage(requireAuthority(deepScene.world), bo.character, {
            amount: 1,
            source: farGuards[0],
        });
        deepScene.step(0.1);
        deepScene.knockOut(bo.character);
        expect(deepScene.ask(ada.player, "revive")?.status).toBe(
            CommandStatus.Accepted,
        );
        for (const guards of [nearGuards, farGuards]) {
            strike(deepScene, guards[0], ada.character, 1);
            for (const guard of guards)
                strike(deepScene, guard, bo.character, 1000);
        }
        expect(isChestOffered(deepScene.world, ada.character, near.id)).toBe(
            true,
        );
        expect(isChestOffered(deepScene.world, ada.character, far.id)).toBe(
            false,
        );
    });

    it("counts a revive nowhere once the fight whose guard downed the player has cleared, neither in its guards' next fight nor a nearer one", async () => {
        const near = camp;
        const far: BurntCampSite = {
            ...burntCamps[1],
            middle: { x: -25, z: 25 },
            gateBearing: 0,
        };
        const deepScene = await openDeep({ sites: [near, far] });
        const ada = deepScene.join("ada", 10, 25);
        const bo = deepScene.join("bo", 11, 25);
        const cy = deepScene.join("cy", 12, 25);
        deepScene.step(1);
        const nearGuards = readCampGuards(deepScene.world, near.id);
        strike(deepScene, nearGuards[0], bo.character, 1);
        //  The far camp's guard downs Bo, then Cy clears the far camp.
        const [farGuard] = readCampGuards(deepScene.world, far.id);
        dealDamage(requireAuthority(deepScene.world), bo.character, {
            amount: 100,
            source: farGuard,
        });
        deepScene.step(0.1);
        for (const guard of readCampGuards(deepScene.world, far.id))
            strike(deepScene, guard, cy.character, 1000);
        //  Its guards return, 5 minutes on with players within its wake
        //  reach, and Cy starts their next fight.
        deepScene.jumpUnix(guardReturn.mostSeconds);
        deepScene.step(1);
        deepScene.step(6);
        const [returned] = readCampGuards(deepScene.world, far.id);
        strike(deepScene, returned, cy.character, 1);
        expect(deepScene.ask(ada.player, "revive")?.status).toBe(
            CommandStatus.Accepted,
        );
        strike(deepScene, nearGuards[0], ada.character, 1);
        strike(deepScene, returned, ada.character, 1);
        for (const guard of nearGuards)
            strike(deepScene, guard, cy.character, 1000);
        for (const guard of readCampGuards(deepScene.world, far.id))
            strike(deepScene, guard, cy.character, 1000);
        //  Both chests stand for Cy, and neither for Ada.
        for (const site of [near, far])
            expect(isChestOffered(deepScene.world, cy.character, site.id)).toBe(
                true,
            );
        expect(isChestOffered(deepScene.world, ada.character, near.id)).toBe(
            false,
        );
        expect(isChestOffered(deepScene.world, ada.character, far.id)).toBe(
            false,
        );
    }, 30_000);

    it("counts no revive toward a fort whose guardian alone chases, its watch unfought", async () => {
        const fort: WatchFortSite = {
            ...bandOneFort,
            middle: { x: -25, z: 25 },
            gateBearing: 0,
        };
        const deepScene = await openDeep({ sites: [camp, fort] });
        //  20 m from the fort's middle, 30 m from the camp's.
        const ada = deepScene.join("ada", -5, 25);
        const bo = deepScene.join("bo", -4, 25);
        deepScene.step(1);
        const campGuards = readCampGuards(deepScene.world);
        strike(deepScene, campGuards[0], bo.character, 1);
        //  The fort's guardian chases; its watch stands unfought.
        const guardian = findGuardian(deepScene.world, fort.id);
        const shade = guardian?.get(DeepShadeTrait);
        if (!guardian || !shade) throw new Error("no guardian");
        setTraitForTest(guardian, DeepShadeTrait, {
            ...shade,
            state: DeepShadeState.Chasing,
        });
        deepScene.knockOut(bo.character);
        expect(deepScene.ask(ada.player, "revive")?.status).toBe(
            CommandStatus.Accepted,
        );
        strike(deepScene, campGuards[0], ada.character, 1);
        for (const guard of campGuards)
            strike(deepScene, guard, bo.character, 1000);
        expect(isChestOffered(deepScene.world, ada.character, camp.id)).toBe(
            true,
        );
    });

    it("stands none at a sulfur working's clear, which pays its veins", async () => {
        const working: SulfurWorkingSite = {
            ...sulfurWorkings[0],
            middle: { x: -25, z: 25 },
        };
        const deepScene = await openDeep({ sites: [working] });
        const { character } = deepScene.join("ada", working.middle.x, 0);
        deepScene.step(1);
        const guards = readCampGuards(deepScene.world, working.id);
        expect(guards.length).toBeGreaterThan(0);
        for (const guard of guards) strike(deepScene, guard, character, 1000);
        expect(findCampChest(deepScene.world, working.id)).toBeNull();
        expect(findLandmarkChest(deepScene.world, working.id)).toBeNull();
        expect(isChestOffered(deepScene.world, character, working.id)).toBe(
            false,
        );
    });

    it("refuses a full bag and leaves the same prize for the next press", async () => {
        const deepScene = await openDeep({ sites: [camp] });
        const { player, character } = deepScene.join("ada", camp.middle.x, 30);
        deepScene.step(1);
        for (const guard of readCampGuards(deepScene.world))
            strike(deepScene, guard, character, 1000);
        const seed =
            findCampChest(deepScene.world, camp.id)?.get(CampChestTrait)
                ?.seed ?? -1;
        const share = readCampChestShare(
            deepScene.world,
            camp,
            seed,
            readPlayerId(player),
        );
        const writer = requireAuthority(deepScene.world);
        //  Every slot taken by an ore stack the share never holds.
        while (
            addItem(writer, character, { item: Material.Ore, count: 999 }) > 0
        );
        expect(searchCamp(deepScene, character)).toMatchObject({
            refusal: ChestRefusal.BagFull,
        });
        expect(countItem(character, Material.Ember)).toBe(0);
        removeItem(writer, character, {
            item: Material.Ore,
            count: countItem(character, Material.Ore),
        });
        deepScene.step(1);
        expect(searchCamp(deepScene, character)).toMatchObject({
            refusal: "",
            stacks: share.stacks,
        });
    });

    it("scales its materials 2.5 times in the PvP zone and never a supply, the roll's odds unchanged", async () => {
        const deepScene = await openDeep({ sites: [camp] });
        const inZone: BurntCampSite = {
            ...camp,
            middle: pastLine(wedgeMiddleDegrees, 60),
        };
        //  The first seed in 10,000 whose roll draws what `isWanted` asks.
        const findSeed = (
            isWanted: (stacks: readonly { item: string }[]) => boolean,
        ) => {
            for (let seed = 0; seed < 10_000; seed++)
                if (
                    isWanted(
                        readCampChestShare(deepScene.world, camp, seed, "ada")
                            .stacks,
                    )
                )
                    return seed;
            throw new Error("no seed in 10,000 draws it");
        };
        const isMaterial = (item: string) =>
            (Object.values(Material) as string[]).includes(item);
        //  A bandage or hot rounds beside the floor: the supply keeps its
        //  count.
        const supplySeed = findSeed((stacks) =>
            stacks.some((each) => !isMaterial(each.item)),
        );
        const outside = readCampChestShare(
            deepScene.world,
            camp,
            supplySeed,
            "ada",
        );
        const inside = readCampChestShare(
            deepScene.world,
            inZone,
            supplySeed,
            "ada",
        );
        expect(inside.tier).toBe(outside.tier);
        expect(inside.stacks.map((each) => each.item)).toEqual(
            outside.stacks.map((each) => each.item),
        );
        expect(inside.stacks[0]).toEqual({ item: Material.Ember, count: 20 });
        expect(inside.stacks[1]).toEqual(outside.stacks[1]);
        //  Wood or sulfur beside the floor: 2.5 times, a part of one
        //  rounded by its share.
        const rawSeed = findSeed((stacks) =>
            stacks.some(
                (each) => each.item !== Material.Ember && isMaterial(each.item),
            ),
        );
        const [, rawOutside] = readCampChestShare(
            deepScene.world,
            camp,
            rawSeed,
            "ada",
        ).stacks;
        const [, rawInside] = readCampChestShare(
            deepScene.world,
            inZone,
            rawSeed,
            "ada",
        ).stacks;
        expect(rawInside?.item).toBe(rawOutside?.item);
        const scaled = (rawOutside?.count ?? 0) * 2.5;
        expect([Math.floor(scaled), Math.ceil(scaled)]).toContain(
            rawInside?.count,
        );
        //  An odd count still comes from the scaled range: 23 sulfur gives 57 on some rolls
        //  and 58 on others.
        const rounded = new Set<number>();
        for (let seed = 0; seed < 10_000 && rounded.size < 2; seed++) {
            const readSulfur = (site: BurntCampSite) =>
                readCampChestShare(
                    deepScene.world,
                    site,
                    seed,
                    "ada",
                ).stacks.find((each) => each.item === Material.Sulfur)?.count;
            if (readSulfur(camp) !== 23) continue;
            rounded.add(readSulfur(inZone) ?? 0);
        }
        expect([...rounded].sort((a, b) => a - b)).toEqual([57, 58]);
    });

    it("goes when its guards return, its share untaken", async () => {
        const deepScene = await openDeep({ sites: [camp] });
        const { character } = deepScene.join("ada", camp.middle.x, 30);
        deepScene.step(1);
        for (const guard of readCampGuards(deepScene.world))
            strike(deepScene, guard, character, 1000);
        expect(findCampChest(deepScene.world, camp.id)).not.toBeNull();
        //  Out of the yard and within its wake reach, so the 5 minutes.
        deepScene.moveTo(character, camp.middle.x, camp.middle.z + 40);
        deepScene.jumpUnix(guardReturn.mostSeconds + 5);
        //  The bark, then the guards 5 s on.
        deepScene.step(1);
        expect(findCampChest(deepScene.world, camp.id)).not.toBeNull();
        deepScene.step(6);
        expect(readCampGuards(deepScene.world)).toHaveLength(2);
        expect(findCampChest(deepScene.world, camp.id)).toBeNull();
    });
});
