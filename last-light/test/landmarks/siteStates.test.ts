// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { WritableWorld } from "@spawnite/engine/testing";
import {
    createQuery,
    dealDamage,
    HealthTrait,
    readEach,
    readTickIndex,
    readUnixSeconds,
    readWorldTick,
    requireAuthority,
    spawn,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { guardCell, LandmarkGuardTrait } from "../../src/deep/traits";

import { deepBodyBound, DeepShadeTrait } from "../../src/deep/population";
import {
    findGuardian,
    findGuardianRecord,
    GuardianRecordTrait,
} from "../../src/landmarks/guardian";
import { readGuardianReturnSeconds } from "../../src/landmarks/guardianRule";
import {
    findLandmarkWatch,
    guardBarkSeconds,
    LandmarkWatchTrait,
} from "../../src/landmarks/guards";
import {
    readSiteState,
    SiteState,
    SiteStatesTrait,
} from "../../src/landmarks/siteStates";
import {
    bandOneFort,
    burntCamps,
    guardReturn,
    heart,
    sulfurWorkings,
    type BurntCampSite,
    type HeartSite,
    type WatchFortSite,
} from "../../src/landmarks/sites";
import { describeSiteMark, listSiteCardNotes } from "../../src/map/siteMark";
import { openDeep, type DeepScene } from "../deep/scene";
import { openDeepNight } from "../deep/nightScene";

//  The room's ledger of each guarded site's state, which every page holds
//  for the map: ready, in a fight from the first hit on its guards,
//  resetting from its clear to its guards' return, and a fort's
//  guardian's return.

/** The first burnt camp, moved onto the meadow, its gate to the east. */
const camp: BurntCampSite = {
    ...burntCamps[0],
    middle: { x: 25, z: 25 },
    gateBearing: 0,
};

/** The lookout, moved onto the meadow's other side. */
const fort: WatchFortSite = {
    ...bandOneFort,
    middle: { x: -40, z: -40 },
    gateBearing: 0,
};

/** The heart, moved onto the meadow where the lookout stands. */
const heartSite: HeartSite = {
    ...heart,
    middle: fort.middle,
    gateBearing: 0,
};

const working = { ...sulfurWorkings[0], middle: camp.middle, gateBearing: 0 };

const guardQuery = createQuery(LandmarkGuardTrait, HealthTrait);

/** The standing guards of `site`, by slot, its guardian left out. */
function readGuards(world: World, site: string): Entity[] {
    const found: [number, Entity][] = [];
    readEach(world, guardQuery, ([guard, health], entity) => {
        if (guard.site === site && guard.slot >= 0 && health.current > 0)
            found.push([guard.slot, entity]);
    });
    return found.sort((a, b) => a[0] - b[0]).map(([, entity]) => entity);
}

/** A blow of `amount` on `guard` by `by`, a step taken. */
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
    deepScene.step(0.6);
}

describe("the site states' ledger", () => {
    it("reads ready, then in a fight from the first hit, then resetting to the guards' return, then ready", async () => {
        const deepScene = await openDeep({ sites: [camp] });
        const { character } = deepScene.join("ada", camp.middle.x, 30);
        deepScene.step(1);
        expect(readSiteState(deepScene.world, camp.id)).toBeNull();
        const [first, second] = readGuards(deepScene.world, camp.id);
        strike(deepScene, first, character, 1);
        expect(readSiteState(deepScene.world, camp.id)?.state).toBe(
            SiteState.Fight,
        );
        strike(deepScene, first, character, 1000);
        strike(deepScene, second, character, 1000);
        const clearedAt =
            findLandmarkWatch(deepScene.world, camp.id)?.get(LandmarkWatchTrait)
                ?.clearedAtSeconds ?? -1;
        expect(readSiteState(deepScene.world, camp.id)).toMatchObject({
            state: SiteState.Resetting,
        });
        //  She stays in the yard: at most 5 minutes.
        expect(readSiteState(deepScene.world, camp.id)?.returnAtSeconds).toBe(
            clearedAt + guardReturn.mostSeconds,
        );
        //  Past it, the bark names a return 5 s on, then the guards stand.
        deepScene.jumpUnix(guardReturn.mostSeconds + 1);
        deepScene.step(1);
        expect(readSiteState(deepScene.world, camp.id)?.state).toBe(
            SiteState.Resetting,
        );
        deepScene.step(6);
        expect(readSiteState(deepScene.world, camp.id)).toBeNull();
    });

    it("is one entity every page holds, written only on a change", async () => {
        const deepScene = await openDeep({ sites: [camp] });
        const { character } = deepScene.join("ada", camp.middle.x, 30);
        deepScene.step(1);
        strike(
            deepScene,
            readGuards(deepScene.world, camp.id)[0],
            character,
            1,
        );
        const ledgers: Entity[] = [];
        readEach(deepScene.world, createQuery(SiteStatesTrait), (_, entity) => {
            ledgers.push(entity);
        });
        expect(ledgers).toHaveLength(1);
        const before = ledgers[0].get(SiteStatesTrait)?.entries;
        deepScene.step(2);
        expect(ledgers[0].get(SiteStatesTrait)?.entries).toBe(before);
    });

    it.each([
        ["a fort's", fort],
        ["the heart's", heartSite],
    ])(
        "keeps %s guardian's return in the ledger until it actually stands",
        async (_, fort) => {
            const scene = await openDeep({ sites: [fort] });
            const { character } = scene.join("ada", fort.middle.x, -20);
            scene.step(1);
            strike(
                scene,
                findGuardian(scene.world, fort.id) ?? undefined,
                character,
                1_000_000,
            );
            const due =
                readSiteState(scene.world, fort.id)?.guardianAtSeconds ?? -1;
            expect(due).toBeGreaterThan(0);
            scene.moveTo(character, 49, 49);
            scene.jumpUnix(readGuardianReturnSeconds(fort.band) + 1);
            scene.step(1);
            expect(findGuardian(scene.world, fort.id)).toBeNull();
            expect(readSiteState(scene.world, fort.id)?.guardianAtSeconds).toBe(
                due,
            );
            scene.moveTo(character, fort.middle.x, -20);
            scene.step(1);
            expect(findGuardian(scene.world, fort.id)).not.toBeNull();
            expect(
                readSiteState(scene.world, fort.id)?.guardianAtSeconds ?? -1,
            ).toBe(-1);
            expect(
                findGuardianRecord(scene.world, fort.id)?.get(
                    GuardianRecordTrait,
                )?.fellAtSeconds,
            ).toBe(due - readGuardianReturnSeconds(fort.band));
            scene.moveTo(character, 49, 49);
            scene.step(1);
            expect(findGuardian(scene.world, fort.id)).toBeNull();
            expect(
                readSiteState(scene.world, fort.id)?.guardianAtSeconds ?? -1,
            ).toBe(-1);
        },
    );

    it("carries a fort's guardian's return while it is down", async () => {
        const deepScene = await openDeep({ sites: [fort] });
        const { character } = deepScene.join("ada", fort.middle.x, -20);
        deepScene.step(1);
        const guardian = findGuardian(deepScene.world, fort.id);
        if (!guardian) throw new Error("no guardian");
        dealDamage(requireAuthority(deepScene.world), guardian, {
            amount: 1_000_000,
            source: character,
        });
        deepScene.step(1);
        const fellAt =
            findGuardianRecord(deepScene.world, fort.id)?.get(
                GuardianRecordTrait,
            )?.fellAtSeconds ?? -1;
        expect(fellAt).toBeGreaterThan(0);
        expect(readSiteState(deepScene.world, fort.id)?.guardianAtSeconds).toBe(
            fellAt + readGuardianReturnSeconds(fort.band),
        );
    });

    it("keeps a cleared watch's return through its guardian's fight, which the card reads beside it", async () => {
        const deepScene = await openDeep({ sites: [fort] });
        const { character } = deepScene.join("ada", fort.middle.x, -20);
        deepScene.step(1);
        for (const guard of readGuards(deepScene.world, fort.id))
            strike(deepScene, guard, character, 1000);
        const watch = findLandmarkWatch(deepScene.world, fort.id)?.get(
            LandmarkWatchTrait,
        );
        expect(watch?.clearedAtSeconds).toBeGreaterThan(0);
        const guardian = findGuardian(deepScene.world, fort.id);
        strike(deepScene, guardian ?? undefined, character, 1);
        const entry = readSiteState(deepScene.world, fort.id);
        expect(entry?.state).toBe(SiteState.Fight);
        expect(entry?.returnAtSeconds).toBeGreaterThan(
            readUnixSeconds(deepScene.world),
        );
        const mark = describeSiteMark(
            fort,
            entry,
            readUnixSeconds(deepScene.world),
        );
        expect(mark?.state).toBe("In a fight: join it");
        //  Under a help signal's state, the card keeps both.
        expect(listSiteCardNotes(mark, true)).toEqual([
            "In a fight: join it",
            expect.stringMatching(/^Guards back in \d+:\d\d$/),
        ]);
    });
});

describe("a site's mark while its watch waits on the room's bound", () => {
    function fillRoom(world: WritableWorld) {
        const writer = requireAuthority(world);
        for (let left = deepBodyBound; left > 0; left--)
            spawn(writer, {
                traits: [
                    DeepShadeTrait({ cell: guardCell }),
                    HealthTrait({ current: 1, maximum: 1 }),
                ],
            });
    }

    it("publishes a held patrol one tick after the patrol pass", async () => {
        const scene = await openDeepNight({
            second: 600,
            sites: [camp],
            tickRate: 20,
        });
        const { world } = scene;
        const { character } = scene.join("ada", -45, -45);
        fillRoom(world);
        const tick = readTickIndex(readWorldTick(world));
        const untilPatrol = (20 - (tick % 20)) % 20;
        if (untilPatrol > 0) scene.step(untilPatrol / 20);
        expect(readSiteState(world, camp.id)).toBeNull();

        scene.moveTo(character, camp.middle.x, 30);
        expect(
            findLandmarkWatch(world, camp.id)?.get(LandmarkWatchTrait)
                ?.isHeldByBound,
        ).toBe(true);
        expect(readSiteState(world, camp.id)).toBeNull();

        scene.step(1 / 20);
        expect(readSiteState(world, camp.id)?.state).toBe(
            SiteState.PatrolReturning,
        );
    });

    it.each([
        { site: camp, line: "Patrol returning" },
        { site: working, line: "Guards waiting" },
    ])(
        "reads $line with no countdown on the first wake",
        async ({ site, line }) => {
            const deepScene = await openDeep({ sites: [site] });
            fillRoom(deepScene.world);
            deepScene.join("ada", site.middle.x, 30);
            deepScene.step(1);
            expect(readGuards(deepScene.world, site.id)).toEqual([]);
            const entry = readSiteState(deepScene.world, site.id);
            expect(entry).toMatchObject({
                state: SiteState.PatrolReturning,
                returnAtSeconds: -1,
            });
            expect(
                describeSiteMark(site, entry, readUnixSeconds(deepScene.world)),
            ).toEqual({
                state: line,
                tone: "dark",
                notes: [],
            });
        },
    );

    it("reads Guards waiting with no countdown when a working's return is due", async () => {
        const deepScene = await openDeep({ sites: [working] });
        const { character } = deepScene.join("ada", working.middle.x, 30);
        deepScene.step(1);
        const guards = readGuards(deepScene.world, working.id);
        expect(guards).toHaveLength(working.posts.length);
        for (const guard of guards) strike(deepScene, guard, character, 1000);
        expect(readSiteState(deepScene.world, working.id)?.state).toBe(
            SiteState.Resetting,
        );
        fillRoom(deepScene.world);
        deepScene.jumpUnix(guardReturn.mostSeconds + 1);
        deepScene.step(1);
        deepScene.step(guardBarkSeconds + 1);
        expect(readGuards(deepScene.world, working.id)).toEqual([]);
        const entry = readSiteState(deepScene.world, working.id);
        expect(entry).toMatchObject({
            state: SiteState.PatrolReturning,
            returnAtSeconds: -1,
        });
        expect(
            describeSiteMark(working, entry, readUnixSeconds(deepScene.world)),
        ).toEqual({
            state: "Guards waiting",
            tone: "dark",
            notes: [],
        });
    });
});
