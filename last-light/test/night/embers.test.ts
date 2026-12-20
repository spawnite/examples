// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    createQuery,
    dealDamage,
    DevWorldTrait,
    findCharacter,
    HealthTrait,
    measureLength,
    readGameSeconds,
    requireAuthority,
    setTrait,
    teleport,
    TransformTrait,
    type Entity,
    type PlayerEntity,
    stepUntil,
} from "@spawnite/engine/core";
import {
    readWritableWorld,
    runAuthoritativeSystemForTest,
} from "@spawnite/engine/testing";
import { ShadeFlinchTrait } from "../../src/creatures/flinch";
import {
    EmberCarryTrait,
    EmberDropTrait,
    homeLifeSeconds,
    homeSpread,
} from "../../src/night/embers";
import { readLanternLights } from "../../src/night/lanterns";
import { BoostStep, readBoostScale } from "../../src/night/boost";
import { ShadeKind, ShadeTrait } from "../../src/night/shades";
import { SiegeShadeTrait, SiegeTrait } from "../../src/night/siege";
import {
    emberDrop,
    emberDropCount,
    emberHealShare,
    flare,
} from "../../src/night/table";
import { setNightKnobs } from "../../src/night/knobs";
import { type NightScene } from "./scene";
import { throwTestFlare } from "./throwTestFlare";
import { joinPlayer, openWardNight, tick } from "./wardNight";
import { readLightRadius } from "../../src/lantern/lantern";

//  The home night's ember drops, touch heals and flare.

vi.mock("../../src/lantern/valley", async (importOriginal) => {
    const valley =
        await importOriginal<typeof import("../../src/lantern/valley")>();
    return {
        ...valley,
        forestEdgeValley: { ...valley.forestEdgeValley, pine: { x: 0, z: 0 } },
    };
});

const sieges = createQuery(SiegeTrait);
const creatures = createQuery(SiegeShadeTrait, ShadeTrait, TransformTrait);
const drops = createQuery(EmberDropTrait, TransformTrait);

const readSiegeEntity = (night: NightScene) => {
    const siege = night.world.queryFirst(sieges);
    if (!siege) throw new Error("No siege.");
    return siege;
};
const readSiege = (night: NightScene) => {
    const record = readSiegeEntity(night).get(SiegeTrait);
    if (!record) throw new Error("No siege.");
    return record;
};
const radius = (night: NightScene) => readLanternLights(night.world)[0].radius;
const readDrops = (night: NightScene) => night.world.query(drops);
const readCarried = (night: NightScene, player: PlayerEntity) =>
    findCharacter(night.world, player)?.get(EmberCarryTrait)?.count ?? 0;

/** The night's first creature, as `kind`, standing at `x`, `z`. */
function placeCreature(
    night: NightScene,
    kind: ShadeKind,
    x: number,
    z: number,
) {
    const living = () =>
        night.world
            .query(creatures)
            .filter(
                (each) =>
                    each.isAlive() && (each.get(HealthTrait)?.current ?? 0) > 0,
            );
    stepUntil(night, () => living().length > 0, { maxSeconds: 60 });
    const [creature] = living();
    const authority = requireAuthority(night.world);
    const shade = creature.get(ShadeTrait);
    if (shade) setTrait(authority, creature, ShadeTrait, { ...shade, kind });
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => tick(night) },
        (step) => teleport(step, creature, { position: { x, y: 0, z } }),
    );
    return creature;
}

/** Kills `creature` and steps a tick. */
function kill(night: NightScene, creature: Entity) {
    dealDamage(requireAuthority(night.world), creature, { amount: 10_000 });
    tick(night);
}

/** Stands `player`'s character at `x`, `z` and steps a tick. */
function moveTo(night: NightScene, player: PlayerEntity, x: number, z: number) {
    const character = findCharacter(night.world, player);
    if (!character) throw new Error("No character.");
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => tick(night) },
        (step) => teleport(step, character, { position: { x, y: 0, z } }),
    );
    tick(night);
}

/** Lays the drops of one common killed at `x`, `z`, landed, with their
 *  whole life. */
function layDrop(night: NightScene, x: number, z: number) {
    const creature = placeCreature(night, ShadeKind.Shade, x, z);
    kill(night, creature);
    night.step(1.5);
    const laid = readDrops(night);
    expect(laid.length).toBeGreaterThan(0);
    return laid;
}

/** The spot of `drop`. */
function spotOf(drop: Entity) {
    const at = drop.get(TransformTrait)?.position;
    if (!at) throw new Error("No spot.");
    return { x: at.x, z: at.z };
}

describe("the ember drop", () => {
    it.each([
        [ShadeKind.Shade, emberDropCount.common],
        [ShadeKind.Caster, emberDropCount.thrower],
        [ShadeKind.Breaker, emberDropCount.heavy],
    ] as const)(
        "lays a %s's %i embers at the body",
        async (kind, count) => {
            const { night } = await openWardNight();
            const creature = placeCreature(night, kind, radius(night) + 6, 5);
            const body = spotOf(creature);
            kill(night, creature);
            const laid = readDrops(night);
            expect(laid).toHaveLength(count);
            for (const drop of laid) {
                const { x, z } = spotOf(drop);
                expect(measureLength(x - body.x, z - body.z)).toBeCloseTo(
                    count === 1 ? 0 : homeSpread,
                    4,
                );
                const record = drop.get(EmberDropTrait);
                expect(record?.fromX).toBeCloseTo(body.x, 4);
                expect(record?.fromZ).toBeCloseTo(body.z, 4);
                expect(record?.landsAtSeconds).toBeGreaterThan(
                    readGameSeconds(night.world),
                );
            }
        },
        60_000,
    );

    it("lies 600 s from its landing and goes without flashing", async () => {
        const { night } = await openWardNight();
        const [drop] = layDrop(night, radius(night) + 6, 0);
        const record = drop.get(EmberDropTrait);
        if (!record) throw new Error("No drop.");
        expect(record.goneAtSeconds - record.landsAtSeconds).toBeCloseTo(
            homeLifeSeconds,
        );
        expect(record.flashAtSeconds).toBe(record.goneAtSeconds);
        //  Age the drop while the wave is still being fought.
        const goneAtSeconds = readGameSeconds(night.world) + 1;
        setTrait(requireAuthority(night.world), drop, EmberDropTrait, {
            ...record,
            landsAtSeconds: goneAtSeconds - homeLifeSeconds,
            flashAtSeconds: goneAtSeconds,
            goneAtSeconds,
        });
        night.step(0.5);
        expect(drop.isAlive()).toBe(true);
        night.step(0.75);
        expect(drop.isAlive()).toBe(false);
    }, 60_000);

    it("keeps the room under its cap, the oldest drop going out first", async () => {
        const { night } = await openWardNight();
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => setNightKnobs(step, { embers: { roomCap: 3 } }),
        );
        const rim = radius(night);
        const heavy = placeCreature(night, ShadeKind.Breaker, rim + 20, 0);
        kill(night, heavy);
        const first = readDrops(night);
        expect(first).toHaveLength(3);
        night.step(1);
        const common = placeCreature(night, ShadeKind.Shade, -(rim + 20), 0);
        kill(night, common);
        const left = readDrops(night);
        expect(left).toHaveLength(3);
        //  The common's newest drop stays; one of the heavy's went out.
        expect(left.filter((drop) => first.includes(drop))).toHaveLength(2);
    }, 60_000);
});

describe("touching home embers", () => {
    it("heals on a roster member's touch inside the light, with a reach of 1.5 m", async () => {
        const {
            night,
            players: [ada],
        } = await openWardNight();
        const ben = joinPlayer(night, "ben", 8, 5);
        const [drop] = layDrop(night, 5, 5);
        const { x, z } = spotOf(drop);
        const record = readSiege(night);
        const flame = record.fullFlame / 2;
        setTrait(
            requireAuthority(night.world),
            readSiegeEntity(night),
            SiegeTrait,
            { ...record, flame },
        );
        moveTo(night, ada, x + 2, z);
        expect(drop.isAlive()).toBe(true);
        expect(readSiege(night).flame).toBe(flame);
        moveTo(night, ben, x - 1, z);
        expect(drop.isAlive()).toBe(true);
        expect(readSiege(night).flame).toBe(flame);
        moveTo(night, ada, x + emberDrop.pickupReach - 0.1, z);
        expect(drop.isAlive()).toBe(false);
        expect(readSiege(night).flame).toBe(
            flame + record.fullFlame * emberHealShare,
        );
        //  A held night pays its authored pot, so an ember adds to none.
        expect(readSiege(night)).not.toHaveProperty("pot");
        expect(readCarried(night, ada)).toBe(0);
    }, 60_000);

    it("heals a share of the flame before the boost on a night with the bigger flame", async () => {
        const {
            night,
            players: [ada],
        } = await openWardNight();
        const [drop] = layDrop(night, 5, 5);
        const { x, z } = spotOf(drop);
        const record = readSiege(night);
        const base = record.fullFlame;
        const full = base * readBoostScale(BoostStep.Flame).flame;
        setTrait(
            requireAuthority(night.world),
            readSiegeEntity(night),
            SiegeTrait,
            {
                ...record,
                boost: BoostStep.Flame,
                fullFlame: full,
                flame: full / 2,
            },
        );
        moveTo(night, ada, x, z);
        expect(drop.isAlive()).toBe(false);
        expect(readSiege(night).flame).toBeCloseTo(
            full / 2 + base * emberHealShare,
            5,
        );
    }, 60_000);

    it("heals on touch in a development room with lent reads", async () => {
        const {
            night,
            players: [ada],
        } = await openWardNight();
        readWritableWorld(night.world).add(DevWorldTrait);
        const [drop] = layDrop(night, radius(night) + 6, 0);
        const { x, z } = spotOf(drop);
        const record = readSiege(night);
        const flame = record.fullFlame / 2;
        setTrait(
            requireAuthority(night.world),
            readSiegeEntity(night),
            SiegeTrait,
            { ...record, flame },
        );
        moveTo(night, ada, x, z);
        expect(drop.isAlive()).toBe(false);
        expect(readSiege(night).flame).toBe(
            flame + record.fullFlame * emberHealShare,
        );
    }, 60_000);

    it("stops a touch heal at the full flame", async () => {
        const {
            night,
            players: [ada],
        } = await openWardNight();
        const [drop] = layDrop(night, radius(night) + 6, 0);
        const { x, z } = spotOf(drop);
        const record = readSiege(night);
        setTrait(
            requireAuthority(night.world),
            readSiegeEntity(night),
            SiegeTrait,
            {
                ...record,
                flame: record.fullFlame * (1 - emberHealShare / 2),
            },
        );
        moveTo(night, ada, x, z);
        expect(drop.isAlive()).toBe(false);
        expect(readSiege(night).flame).toBe(record.fullFlame);
    }, 60_000);
});

describe("a drop's landing", () => {
    it("never lands inside a neighbour's light over the band", async () => {
        //  The neighbour's light stands 6 m clear of this one's rim.
        const { night } = await openWardNight(1, [
            [0, 0],
            [2 * readLightRadius(1) + 6, 0],
        ]);
        const rim = radius(night);
        const neighbour = readLanternLights(night.world).find(
            (light) => light.x > 1,
        );
        if (!neighbour) throw new Error("No neighbour.");
        //  Heavies past the rim on the neighbour's side, so the band
        //  runs into its light.
        for (let round = 0; round < 3; round++) {
            const heavy = placeCreature(
                night,
                ShadeKind.Breaker,
                rim + 3,
                round - 1,
            );
            kill(night, heavy);
        }
        const thrown = readDrops(night);
        expect(thrown.length).toBeGreaterThan(0);
        for (const drop of thrown) {
            const { x, z } = spotOf(drop);
            expect(
                measureLength(x - neighbour.x, z - neighbour.z),
            ).toBeGreaterThan(neighbour.radius);
        }
    }, 60_000);
});

describe("the ward's flare", () => {
    it("flinches each creature within 6 m of the rim for 3 s, throwing none", async () => {
        const { night } = await openWardNight();
        const rim = radius(night);
        stepUntil(night, () => night.world.query(creatures).length > 1, {
            maxSeconds: 60,
        });
        const [near, far] = night.world.query(creatures);
        const place = (creature: Entity, x: number) =>
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => tick(night) },
                (step) =>
                    teleport(step, creature, {
                        position: { x, y: 0, z: 0 },
                    }),
            );
        place(near, rim + flare.reach - 1);
        place(far, -(rim + flare.reach + 3));
        const flares = readSiege(night).flares;
        const nearAt = near.get(TransformTrait)?.position.x;
        throwTestFlare(night);
        expect(readSiege(night).flares).toBe(flares - 1);
        const now = readGameSeconds(night.world);
        const until = near.get(ShadeFlinchTrait)?.untilAtSeconds ?? 0;
        expect(until - now).toBeCloseTo(flare.flinchSeconds, 1);
        expect(far.get(ShadeFlinchTrait)?.untilAtSeconds ?? -1).toBeLessThan(
            now,
        );
        //  Thrown nowhere: it stands where it stood.
        expect(near.get(TransformTrait)?.position.x).toBeCloseTo(
            nearAt ?? 0,
            0,
        );
    }, 60_000);
});
