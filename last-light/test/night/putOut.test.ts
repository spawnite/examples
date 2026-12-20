// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    createQuery,
    readGameplayLight,
    readTickIndex,
    readUnixSeconds,
    readWorldTick,
    Relevance,
    requireAuthority,
    spawn,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { setTraitForTest, WorldRole } from "@spawnite/engine/testing";
import {
    cycleSeconds,
    nightSeconds,
    readNightClock,
} from "../../src/night/clock";
import { LanternTrait } from "../../src/lantern/lantern";
import { GroupTrait } from "../../src/group/group";
import { readLanternLights } from "../../src/night/lanterns";
import { readLightField } from "../../src/night/night.plugin";
import {
    readFoughtWards,
    SiegeRosterTrait,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import { readClaimLights } from "../../src/pvp/light";
import { readLandmarkSites, readPostLights } from "../../src/landmarks/sites";
import { readMapPicture } from "../../src/map/mapPicture";
import { openNight, type NightScene } from "./scene";

//  The siege records the night's step visits while `visits.isOn`: each
//  walk's visit of a siege's entity by `readEach` or `findEntity`, and
//  each `entity.get(SiegeTrait)` outside one, so every route a reader may
//  take to a record is counted once.
const visits = vi.hoisted(() => ({
    isOn: false,
    count: 0,
    depth: 0,
    trait: undefined as unknown,
}));

vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    type Call = (...args: unknown[]) => unknown;
    /** `call` counted as a visit when `entity` holds a siege's record, and
     *  the reads of that record inside it left uncounted. */
    const visit = (entity: unknown, call: () => unknown) => {
        const held = entity as { has: (trait: unknown) => boolean };
        if (!visits.trait || !held.has(visits.trait)) return call();
        visits.count++;
        visits.depth++;
        try {
            return call();
        } finally {
            visits.depth--;
        }
    };
    /** `walk` with each call of its callback, its third argument,
     *  counted on the entity the callback is handed at `entityAt`. */
    const counted =
        (walk: Call, entityAt: number): Call =>
        (...args) => {
            const callback = args[2] as Call | undefined;
            if (visits.isOn && callback)
                args[2] = (...given: unknown[]) =>
                    visit(given[entityAt], () => callback(...given));
            return walk(...args);
        };
    //  The engine's read of one field, counted as `get` is.
    const readField = ((...args: unknown[]) => {
        if (visits.isOn && visits.depth === 0 && args[1] === visits.trait)
            visits.count++;
        return (core.readField as Call)(...args);
    }) as typeof core.readField;
    return {
        ...core,
        readField,
        readEach: counted(core.readEach as Call, 1) as typeof core.readEach,
        findEntity: counted(
            core.findEntity as Call,
            0,
        ) as typeof core.findEntity,
    };
});

//  These cases run on the engine's 100 m meadow, whose valley has the Pine
//  at its middle, as the night's watchers and the bench read it.
vi.mock("../../src/lantern/valley", async (importOriginal) => {
    const valley =
        await importOriginal<typeof import("../../src/lantern/valley")>();
    return {
        ...valley,
        forestEdgeValley: { ...valley.forestEdgeValley, pine: { x: 0, z: 0 } },
    };
});

const nightStart = cycleSeconds - nightSeconds;
const lanterns = createQuery(LanternTrait);
const sieges = createQuery(SiegeTrait);

//  A hundred lanterns 9 m apart on the meadow, as the hundred bench stands
//  a hundred sieges.
const grid = Array.from(
    { length: 100 },
    (_, index) =>
        [(index % 10) * 9 - 40.5, Math.floor(index / 10) * 9 - 40.5] as const,
);

//  The stages the mixed set cycles through, once a lantern: lost, held,
//  retreated and running.
const cycle = [
    SiegeStage.Lost,
    SiegeStage.Held,
    SiegeStage.Retreat,
    SiegeStage.Ready,
    SiegeStage.Wave,
    SiegeStage.Gap,
    SiegeStage.Lost,
    SiegeStage.Retreat,
];

/** A siege record of `lantern` at `stage`, as a page holds one: no roster,
 *  so no step advances it, and every page holds it. A night to level 4,
 *  so a lost one rests its bell, ended now where it ended. */
function spawnRecord(
    world: NightScene["world"],
    lantern: Entity,
    stage: SiegeStage,
) {
    const isEnded =
        stage === SiegeStage.Lost ||
        stage === SiegeStage.Held ||
        stage === SiegeStage.Retreat;
    return spawn(requireAuthority(world), {
        relevance: Relevance.Always,
        traits: [
            SiegeTrait({
                lantern,
                stage,
                night: 1,
                level: 4,
                endedAtSeconds: isEnded ? readUnixSeconds(world) : -1,
            }),
        ],
    });
}

/** The night opened on 100 lanterns and 100 sieges: a tenth of the
 *  lanterns with none, a tenth with two of which one is lost, the rest one
 *  each through `cycle`. */
async function openMixed(): Promise<NightScene> {
    const night = await openNight({
        second: nightStart + 1,
        lanterns: grid,
        role: WorldRole.Room,
    });
    night.world.query(lanterns).forEach((lantern, index) => {
        if (index % 10 === 0) return;
        if (index % 10 === 1) {
            spawnRecord(night.world, lantern, SiegeStage.Lost);
            spawnRecord(night.world, lantern, SiegeStage.Held);
            return;
        }
        spawnRecord(night.world, lantern, cycle[index % cycle.length]);
    });
    return night;
}

/** Whether a ward night's waves are fought at `lantern`, by a scan of
 *  every siege. */
function isWardFoughtByScan(world: World, lantern: Entity) {
    return world.query(sieges).some((siege) => {
        const record = siege.get(SiegeTrait);
        return (
            record?.lantern === lantern &&
            (record.stage === SiegeStage.Wave ||
                record.stage === SiegeStage.Gap)
        );
    });
}

/** Each lit lantern's entity on `world`: a rest puts none out. */
function readScanBurning(world: World) {
    return readLanternLights(world)
        .filter((light) => light.isLit)
        .map((light) => light.entity);
}

/** Each hoisted reader's answer on `world` beside the scan's. */
function expectScanAnswers(world: World) {
    const lights = readLanternLights(world);
    const fought = readFoughtWards(world, new Set());
    for (const light of lights) {
        expect(fought.has(light.entity)).toBe(
            isWardFoughtByScan(world, light.entity),
        );
    }
    const burning = readScanBurning(world);
    const clock = readNightClock(world);
    if (!clock) throw new Error("No night clock.");
    expect(
        readLightField(world, clock).lights.map(
            (light) => (light as { entity?: Entity }).entity,
        ),
    ).toEqual(burning);
    //  The claims' lights: every lit lantern, a lost night's among them,
    //  then the road posts'.
    const claims = readClaimLights(world);
    expect(
        claims
            .slice(0, burning.length)
            .map((light) => ("entity" in light ? light.entity : undefined)),
    ).toEqual(burning);
    expect(claims.slice(burning.length)).toEqual(
        readPostLights(readLandmarkSites(world)),
    );
    expect(
        readMapPicture(world, "ada").lanterns.map((land) => land.isLit),
    ).toEqual(lights.map((light) => light.isLit));
}

//  koota's entity methods, which every entity number reads through.
const entityMethods = Number.prototype as unknown as {
    get: (this: number, trait: unknown) => unknown;
};

/** The siege records `night` visits over `seconds` of steps, as `visits`
 *  counts them. */
function countSiegeReads(night: NightScene, seconds: number) {
    const get = entityMethods.get;
    const spy = vi.spyOn(entityMethods, "get").mockImplementation(function (
        this: number,
        trait: unknown,
    ) {
        if (trait === SiegeTrait && visits.depth === 0) visits.count++;
        return get.call(this, trait);
    });
    visits.trait = SiegeTrait;
    visits.count = 0;
    visits.isOn = true;
    const from = readTickIndex(readWorldTick(night.world));
    try {
        night.step(seconds);
    } finally {
        visits.isOn = false;
        spy.mockRestore();
    }
    const ticks = readTickIndex(readWorldTick(night.world)) - from;
    const reads = visits.count;
    return { reads, ticks, perTick: reads / ticks };
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe("what a lost night leaves lit", () => {
    it("answers as the scan does for every lantern, on the room and on a page, a siege lost this step among them, and keeps each one's light, claim and map light on", async () => {
        const night = await openMixed();
        expect(night.world.query(sieges)).toHaveLength(100);
        night.step(1 / 30);
        const lit = night.world.query(lanterns);
        //  The nights in a wave or a gap, and none held or lost.
        expect(readFoughtWards(night.world, new Set()).size).toBe(20);
        expectScanAnswers(night.world);
        //  Each kept light stays on, a lost night's lantern's too.
        for (const lantern of lit)
            expect(readGameplayLight(lantern)?.radius).toBeGreaterThan(0);
        const page = await night.joinPage();
        page.receive();
        expect(page.world.query(sieges)).toHaveLength(100);
        expectScanAnswers(page.world);
        //  A siege lost now reads lost at once in every reader, with no
        //  step between, since no reader keeps its set past its pass.
        const running = night.world
            .query(sieges)
            .find((siege) => siege.get(SiegeTrait)?.stage === SiegeStage.Wave);
        const record = running?.get(SiegeTrait);
        if (!running || !record) throw new Error("No running siege.");
        setTraitForTest(running, SiegeTrait, {
            ...record,
            stage: SiegeStage.Lost,
            endedAtSeconds: readUnixSeconds(night.world),
        });
        expectScanAnswers(night.world);
    }, 30_000);

    it("keeps a siege's light on in the step its flame runs dry, for the night's lights after the sieges", async () => {
        const night = await openMixed();
        night.step(1 / 30);
        const lantern = night.world.query(lanterns)[0];
        expect(readGameplayLight(lantern)?.radius).toBeGreaterThan(0);
        //  A fought siege whose flame is spent: the sieges' pass ends it
        //  lost, and the kept lights, which run after it, read it.
        spawn(requireAuthority(night.world), {
            relevance: Relevance.Always,
            traits: [
                SiegeTrait({
                    lantern,
                    stage: SiegeStage.Wave,
                    night: 1,
                    level: 4,
                    flame: 0,
                }),
                SiegeRosterTrait({ activity: {}, staker: "" }),
            ],
        });
        night.step(1 / 30);
        expect(readGameplayLight(lantern)?.radius).toBeGreaterThan(0);
    }, 30_000);

    it("reads each siege record a handful of times a step on 100 lanterns and 100 sieges, not once a lantern a reader", async () => {
        const night = await openMixed();
        night.step(1 / 30);
        const { reads, ticks, perTick } = countSiegeReads(night, 1);
        console.info(
            `siege records read: ${reads} in ${ticks} ticks, ${perTick} a tick`,
        );
        //  One walk of the 100 a pass, for each pass that reads many
        //  lanterns: ten, and the home night's arena, downs and heal.
        expect(perTick).toBeLessThanOrEqual(1_300);
        //  At least one walk of the 100, so a counter that counts
        //  nothing fails.
        expect(perTick).toBeGreaterThanOrEqual(100);
    }, 30_000);

    it("starts a siege at each lit lantern whose bell rang tonight and has none, walking the sieges once", async () => {
        const night = await openMixed();
        night.step(1 / 30);
        const number = 1;
        const rung = night.world.query(lanterns);
        for (const lantern of rung) {
            const group = lantern.get(LanternTrait)?.group;
            if (group)
                setTraitForTest(group, GroupTrait, (record) => ({
                    ...record,
                    bellNight: number,
                }));
        }
        //  Each record above is of night 1, so the lanterns with none
        //  are the ones a bell starts a siege at, but the first, whose
        //  first bell's own dusk stands over it, of any night.
        spawn(requireAuthority(night.world), {
            relevance: Relevance.Always,
            traits: [
                SiegeTrait({
                    lantern: rung[0],
                    stage: SiegeStage.Held,
                    night: 7,
                    duskAtSeconds: 0,
                }),
            ],
        });
        const held = night.world.query(sieges).length;
        const { reads, ticks, perTick } = countSiegeReads(night, 1 / 30);
        const started = night.world
            .query(sieges)
            .slice(held)
            .map((siege) => siege.get(SiegeTrait)?.lantern);
        expect(started).toEqual(
            rung.filter((_, index) => index % 10 === 0 && index > 0),
        );
        console.info(
            `siege records read as the bells ring: ${reads} in ${ticks} ticks`,
        );
        //  The night tick's walks, the bells' one walk, and the reads of
        //  the nine sieges the bells start.
        expect(perTick).toBeLessThanOrEqual(2_000);
        expect(perTick).toBeGreaterThanOrEqual(100);
    }, 30_000);
});
