// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    createQuery,
    dealDamage,
    emitEvent,
    HealthTrait,
    InteractedEvent,
    readControlled,
    readEach,
    readPlayerId,
    teleport,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { defineGame } from "@spawnite/engine";
import { countItem } from "@spawnite/engine/inventory";
import { pressInteract, readWritableWorld } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import { LandmarkGuardTrait } from "../../src/deep/traits";
import {
    CampChestOffersTrait,
    ChestAnsweredEvent,
    findCampChest,
    LandmarkChestTrait,
    standCampChest,
    type ChestAnswer,
} from "../../src/landmarks/chest";
import { landmarks } from "../../src/landmarks/landmarks.plugin";
import { ChestRefusal } from "../../src/landmarks/record";
import { readSiteState, SiteState } from "../../src/landmarks/siteStates";
import { burntCamps, type BurntCampSite } from "../../src/landmarks/sites";
import { readGroundHeight } from "../../src/night/ground";
import { interestRadius } from "../../src/room";

//  A guarded site's state on real pages under the game's interest
//  culling: a page far past the site reads its fight and its reset, since
//  the ledger has no place, while the chest and its offers reach only the
//  pages they belong to.

/** A camp beside the test room's spawn, inside its small map. */
const camp: BurntCampSite = {
    ...burntCamps[0],
    id: "test-camp",
    middle: { x: 20, z: 20 },
};

/** The game, with its room and the camp as its one site. */
const campGame = defineGame({
    name: game.name,
    start: game.start,
    room: game.room,
    worlds: game.worlds,
    plugins: game.plugins.map((plugin) =>
        plugin.name === "landmarks" ? landmarks({ sites: [camp] }) : plugin,
    ),
});

const guards = createQuery(LandmarkGuardTrait, HealthTrait);

/** The camp's standing guards. */
function readGuards(world: World): Entity[] {
    const found: Entity[] = [];
    readEach(world, guards, ([guard, health], entity) => {
        if (guard.site === camp.id && guard.slot >= 0 && health.current > 0)
            found.push(entity);
    });
    return found;
}

const pageChests = createQuery(LandmarkChestTrait);

/** The camp's chest as a page holds it, or null. */
function readPageChest(world: World): Entity | null {
    let found: Entity | null = null;
    readEach(world, pageChests, ([chest], entity) => {
        if (chest.site === camp.id) found = entity;
    });
    return found;
}

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

it("brings a site's fight and its reset to a page that never neared it", async () => {
    room = await startTestRoom({ game: campGame });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const bea = await opened.joinPage({ name: "Bea" });
    const [keeper] = readControlled(opened.world, ada.player);
    const [far] = readControlled(opened.world, bea.player);
    if (!keeper || !far) throw new Error("A page has no keeper.");
    const place = (step: AuthoritativeStep, body: Entity, x: number) => {
        const z = camp.middle.z;
        teleport(step, body, {
            position: { x, y: readGroundHeight(step.world, x, z) + 1, z },
        });
    };
    await opened.runAuthoritativeSystem((step) => {
        place(step, keeper, camp.middle.x + 30);
        //  Far past the 60 m interest radius, and the guards' 160 m.
        place(step, far, camp.middle.x - 200);
    });
    expect(interestRadius).toBe(60);
    await opened.playUntil(() => readGuards(opened.world).length === 2);
    const [first, second] = readGuards(opened.world);
    await opened.runAuthoritativeSystem((step) => {
        if (first) dealDamage(step, first, { amount: 1, source: keeper });
    });
    await opened.playUntil(
        () => readSiteState(bea.world, camp.id)?.state === SiteState.Fight,
    );
    await opened.runAuthoritativeSystem((step) => {
        for (const guard of [first, second])
            if (guard)
                dealDamage(step, guard, { amount: 1000, source: keeper });
    });
    await opened.playUntil(
        () => readSiteState(bea.world, camp.id)?.state === SiteState.Resetting,
    );
    //  The chest and Ada's offer of it reach Ada's page alone.
    await opened.playUntil(() => readPageChest(ada.world) !== null);
    await opened.playUntil(
        () =>
            ada
                .findPageEntity(ada.player)
                ?.get(CampChestOffersTrait)
                ?.sites.includes(camp.id) === true,
    );
    expect(readPageChest(bea.world)).toBeNull();
    //  Cy comes near, uncredited: Cy's page holds the chest and Ada, and
    //  never Ada's offers.
    const cy = await opened.joinPage({ name: "Cy" });
    const [near] = readControlled(opened.world, cy.player);
    if (!near) throw new Error("Cy's page has no keeper.");
    await opened.runAuthoritativeSystem((step) => {
        place(step, near, camp.middle.x + 32);
    });
    await opened.playUntil(
        () =>
            readPageChest(cy.world) !== null &&
            cy.findPageEntity(ada.player) !== null,
    );
    await opened.play(1);
    expect(cy.isTraitEverReceived(ada.player, CampChestOffersTrait)).toBe(
        false,
    );
    expect(ada.isTraitEverReceived(ada.player, CampChestOffersTrait)).toBe(
        true,
    );
    //  The wire carries the second to a few thousandths.
    expect(readSiteState(bea.world, camp.id)?.returnAtSeconds).toBeCloseTo(
        readSiteState(opened.world, camp.id)?.returnAtSeconds ?? 0,
        2,
    );
}, 60_000);

it("sends just one accepted chest cue to each credited page, and none on a refused repeat", async () => {
    room = await startTestRoom({ game: campGame });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    const bea = await opened.joinPage({ name: "Bea" });
    const [adaKeeper] = readControlled(opened.world, ada.player);
    const [beaKeeper] = readControlled(opened.world, bea.player);
    if (!adaKeeper || !beaKeeper) throw new Error("A page has no keeper.");
    await opened.runAuthoritativeSystem((step) => {
        standCampChest(step, camp, [
            readPlayerId(ada.player),
            readPlayerId(bea.player),
        ]);
        const chest = findCampChest(step.world, camp.id);
        const at = chest?.get(TransformTrait)?.position;
        if (!at) throw new Error("The camp has no chest.");
        teleport(step, adaKeeper, {
            position: { x: at.x + 1.1, y: at.y + 0.1, z: at.z },
        });
        teleport(step, beaKeeper, {
            position: { x: at.x - 1.1, y: at.y + 0.1, z: at.z },
        });
    });
    const chest = findCampChest(opened.world, camp.id);
    if (!chest) throw new Error("The room has no chest.");
    await opened.playUntil(
        () =>
            ada.findPageEntity(chest) !== null &&
            bea.findPageEntity(chest) !== null,
    );
    const allAnswers = (page: typeof ada) =>
        page.frames
            .flatMap((frame) => frame.events ?? [])
            .filter((event) => event.name === ChestAnsweredEvent.name)
            .map((event) => event.value as ChestAnswer);
    const answers = (page: typeof ada) =>
        allAnswers(page).filter((record) => record.tier !== "");
    const press = (keeper: Entity) =>
        pressInteract(readWritableWorld(opened.world), keeper, chest, {
            clicked: true,
        });
    press(adaKeeper);
    await opened.playUntil(() => answers(ada).length === 1);
    expect(answers(ada)).toEqual([
        expect.objectContaining({ tier: expect.any(String), refusal: "" }),
    ]);
    const adaShare = answers(ada)[0].stacks;
    expect(adaShare.length).toBeGreaterThan(0);
    for (const { item, count } of adaShare) {
        expect(countItem(adaKeeper, item)).toBe(count);
        expect(countItem(beaKeeper, item)).toBe(0);
    }
    expect(answers(bea)).toEqual([]);
    press(adaKeeper);
    // A duplicate interaction already accepted by the controller must
    // still be refused by the chest rule.
    await opened.runAuthoritativeSystem((step) => {
        emitEvent(step, InteractedEvent, { by: adaKeeper }, { entity: chest });
    });
    await opened.playUntil(() =>
        allAnswers(ada).some(
            (answer) => answer.refusal === ChestRefusal.OpenedThisClear,
        ),
    );
    press(beaKeeper);
    await opened.playUntil(() => answers(bea).length === 1);
    await opened.play(1);
    expect(answers(ada)).toHaveLength(1);
    expect(answers(bea)).toEqual([
        expect.objectContaining({ tier: expect.any(String), refusal: "" }),
    ]);
    for (const { item, count } of adaShare)
        expect(countItem(adaKeeper, item)).toBe(count);
    const beaShare = answers(bea)[0].stacks;
    expect(beaShare.length).toBeGreaterThan(0);
    for (const { item, count } of beaShare)
        expect(countItem(beaKeeper, item)).toBe(count);
}, 60_000);
