// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Quaternion, Vector3 } from "three";
import {
    ChaseTrait,
    addOrSetTrait,
    box,
    createQuery,
    DamagedEvent,
    dealDamage,
    definePrefab,
    DevWorldTrait,
    DownedTrait,
    Faction,
    findCharacterCenter,
    HealthTrait,
    HitZonesTrait,
    measureLength,
    readGameSeconds,
    readTickRate,
    Refusal,
    requireAuthority,
    setTrait,
    spawn,
    TargetableTrait,
    teleport,
    TransformTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    AbilityProjectileTrait,
    cancelCast,
    checkTarget,
    CastingTrait,
    SpellLandedEvent,
} from "@spawnite/engine/abilities";
import { addItem } from "@spawnite/engine/inventory";
import {
    readHeldEvents,
    readWritableWorld,
    WorldRole,
} from "@spawnite/engine/testing";
import { weapons } from "@spawnite/engine/weapons";
import { ShadeFlinchTrait } from "../../src/creatures/flinch";
import { pineThrowerBrand } from "../../src/night/claw";
import { EmberCarryTrait, EmberDropTrait } from "../../src/night/embers";
import { readGroundHeight } from "../../src/night/ground";
import {
    HomeWallTrait,
    measureStrikeReach,
    ShadeKind,
    ShadeTrait,
} from "../../src/night/shades";
import {
    BiteKind,
    SiegeRosterTrait,
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import {
    PineEnd,
    PineEventTrait,
    PineJoinHintEvent,
} from "../../src/pine/eventTrait";
import {
    blowDamage,
    blowSeconds,
    emberDrop,
    emberDropCount,
    flameBiter,
} from "../../src/night/table";
import { WardRefusal } from "../../src/night/wardRule";
import { gameValley } from "../../src/lantern/valley";
import { endPine, readPineAnchor } from "../../src/pine/event";
import { pineDarkRadius, pineDeadlineSeconds } from "../../src/pine/rules";
import { WeaponId, weaponData } from "../../src/weapons/arms";
import { readGunInHand } from "../../src/weapons/rules";
import { GunPoseTrait, isGunDrawnAt } from "../../src/weapons/gunPoses";
import { type NightScene } from "../night/scene";
import { loadEmptyGun, selectGun } from "../weapons/inHand";
import {
    joinPlayers,
    openPine,
    readPost,
    requireSiege,
    ring,
    runStep,
    type Joined,
} from "./pineScene";

//  Exercise Pine combat, healing, drops and brands against players in
//  and out of the fight. Home-night cases use their own rules.

const creatures = createQuery(SiegeShadeTrait, ShadeTrait, TransformTrait);
const drops = createQuery(EmberDropTrait, TransformTrait);
const builtWall = definePrefab("pineWardTestWall", {
    collider: { shape: box({ size: [0.4, 4, 6] }) },
});

const tick = (night: NightScene) => night.step(1 / readTickRate(night.world));

function tickUntil(night: NightScene, seconds: number, isThere: () => boolean) {
    const ticks = Math.ceil(seconds * readTickRate(night.world));
    for (let index = 0; index < ticks; index++) {
        if (isThere()) return;
        tick(night);
    }
    expect(isThere(), `Condition after ${seconds} s`).toBe(true);
}

function readSiege(siege: Entity) {
    const record = siege.get(SiegeTrait);
    if (!record) throw new Error("No siege.");
    return record;
}

function place(night: NightScene, entity: Entity, x: number, z: number) {
    const y = readGroundHeight(night.world, x, z);
    runStep(night, (step) => teleport(step, entity, { position: { x, y, z } }));
    tick(night);
}

function spotOf(entity: Entity) {
    const position = entity.get(TransformTrait)?.position;
    if (!position) throw new Error("No position.");
    return position.clone();
}

/** Opens the first wave with just the creatures a case needs on the field. */
interface FightOptions {
    kind?: ShadeKind;
    count?: number;
    role?: WorldRole;
    isFlameBiter?: boolean;
}

async function openFight({
    kind = ShadeKind.Shade,
    count = 1,
    role,
    isFlameBiter = false,
}: FightOptions = {}) {
    const night = await openPine({ role });
    const [ada] = joinPlayers(night, ["ada"]);
    ring(night, ada);
    const siege = requireSiege(night);
    const authority = requireAuthority(night.world);
    const hunters = kind === ShadeKind.Shade && !isFlameBiter ? count : 0;
    setTrait(authority, siege, SiegeTrait, {
        ...readSiege(siege),
        huntersPlanned: hunters,
        shadesLeft: hunters,
        bitersLeft: isFlameBiter ? count : 0,
        castersLeft: kind === ShadeKind.Caster ? count : 0,
        breakersLeft: 0,
        threatsPlanned: count - hunters,
        spawnAtSeconds: 0,
        releaseAtSeconds: 0,
    });
    const readCreatures = () =>
        night.world
            .query(creatures)
            .filter(
                (creature) => creature.get(SiegeShadeTrait)?.siege === siege,
            );
    tickUntil(night, 10, () => readCreatures().length === count);
    //  One common remains due so the wave stays open after a test kill.
    setTrait(authority, siege, SiegeTrait, {
        ...readSiege(siege),
        shadesLeft: 1,
        spawnAtSeconds: readGameSeconds(night.world) + pineDeadlineSeconds,
    });
    const ward = readPineAnchor(night.world, readPost(night));
    return { night, ada, siege, ward, standing: readCreatures() };
}

function flinch(night: NightScene, common: Entity, seconds: number) {
    const until = readGameSeconds(night.world) + seconds;
    addOrSetTrait(requireAuthority(night.world), common, ShadeFlinchTrait, {
        untilAtSeconds: until,
        restAtSeconds: until,
        slowedAtSeconds: -1,
    });
}

function kill(night: NightScene, creature: Entity) {
    dealDamage(requireAuthority(night.world), creature, { amount: 10_000 });
    tick(night);
}

interface RevolverShot {
    creature: Entity;
    rise: number;
}

function fireRevolverAt(
    night: NightScene,
    shooter: Joined,
    { creature, rise }: RevolverShot,
) {
    const { player, character } = shooter;
    if (readGunInHand(character) !== WeaponId.Revolver) {
        selectGun(night.world, shooter, WeaponId.Revolver);
        tick(night);
    }
    if (loadEmptyGun(night.world, shooter, WeaponId.Revolver)) tick(night);
    tickUntil(night, 2, () =>
        isGunDrawnAt(
            character.get(GunPoseTrait),
            WeaponId.Revolver,
            readGameSeconds(night.world),
        ),
    );
    const from = spotOf(character);
    from.y += 1.6;
    const point = spotOf(creature);
    point.y += rise;
    writeCommand(requireAuthority(night.world), player, {
        command: weapons.commands.fire,
        payload: {
            weapon: WeaponId.Revolver,
            from,
            toward: point.sub(from).normalize(),
            throughCrosshair: true,
            resolved: false,
        },
        entity: character,
    });
    night.step(weaponData[WeaponId.Revolver].cycleSeconds);
}

describe("the Pine's fight", () => {
    it("bites the tree after a wind-up, and starts a fresh wind-up after a flinch", async () => {
        const {
            night,
            siege,
            ward,
            standing: [biter],
        } = await openFight({ isFlameBiter: true });
        const blowAt = () =>
            biter.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1;
        place(night, biter, ward.x + 3, ward.z);
        tickUntil(night, 3, () => blowAt() >= 0);
        const before = readSiege(siege).flame;
        tickUntil(night, 3, () => readSiege(siege).flame < before);
        expect(before - readSiege(siege).flame).toBeCloseTo(
            flameBiter.bitePoints,
        );
        expect(readSiege(siege).bites[BiteKind.FlameBiter]?.count).toBe(1);

        flinch(night, biter, 0.5);
        const flame = readSiege(siege).flame;
        tick(night);
        expect(blowAt()).toBe(-1);
        night.step(0.6);
        expect(blowAt()).toBeGreaterThan(readGameSeconds(night.world));
        expect(readSiege(siege).flame).toBe(flame);
        tickUntil(night, 3, () => readSiege(siege).flame < flame);
    }, 60_000);

    it("ends the night and its event on one step when the creatures drain the flame out", async () => {
        const {
            night,
            siege,
            ward,
            standing: [biter],
        } = await openFight({ isFlameBiter: true });
        place(night, biter, ward.x + 3, ward.z);
        tickUntil(
            night,
            3,
            () => (biter.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1) >= 0,
        );
        setTrait(requireAuthority(night.world), siege, SiegeTrait, {
            ...readSiege(siege),
            flame: 0.01,
        });
        for (let index = 0; index < 2 * readTickRate(night.world); index++) {
            tick(night);
            expect(readSiege(siege).stage === SiegeStage.Lost).toBe(
                siege.get(PineEventTrait)?.end === PineEnd.Lost,
            );
        }
        expect(readSiege(siege).stage).toBe(SiegeStage.Lost);
    }, 60_000);

    it("lets revolver shots strike the body and chest of a hunter inside the light", async () => {
        const {
            night,
            ada,
            ward,
            standing: [common],
        } = await openFight();
        const authority = requireAuthority(night.world);
        addItem(authority, ada.character, {
            item: WeaponId.Revolver,
            count: 1,
        });
        setTrait(authority, common, HealthTrait, {
            current: 100,
            maximum: 100,
        });
        place(night, ada.character, ward.x + 6, ward.z + 6);
        flinch(night, common, 6);
        place(night, common, ward.x + 10, ward.z + 6);
        for (const rise of [0.65, 1.2]) {
            const before = common.get(HealthTrait)?.current ?? 0;
            fireRevolverAt(night, ada, { creature: common, rise });
            expect(common.get(HealthTrait)?.current, `${rise} m`).toBeLessThan(
                before,
            );
        }
    }, 60_000);

    it("lets a Pine common stand and strike inside the plaza light", async () => {
        const {
            night,
            ada,
            ward,
            standing: [common],
        } = await openFight();
        const attack = () =>
            dealDamage(requireAuthority(night.world), ada.character, {
                amount: 1,
                source: common,
            });
        expect(attack()).toBeNull();
        place(night, ada.character, ward.x + ward.radius + 5, ward.z);
        expect(attack()).toBeNull();

        //  The flinch stops the chase while it stands inside the light.
        flinch(night, common, 4);
        place(night, common, ward.x + ward.radius - 1, ward.z);
        const distance = () => {
            const at = spotOf(common);
            return measureLength(at.x - ward.x, at.z - ward.z);
        };
        expect(distance()).toBeLessThan(ward.radius);
        night.step(2);
        expect(distance()).toBeLessThan(ward.radius);
    }, 60_000);

    it("refuses its creatures' blows on a player outside its dark, and lands them on one who steps in", async () => {
        const {
            night,
            ada,
            ward,
            standing: [common],
        } = await openFight();
        const attack = () =>
            dealDamage(requireAuthority(night.world), ada.character, {
                amount: 1,
                source: common,
            });
        //  The ordinary stand's distance, 1 m past the dark.
        place(night, ada.character, ward.x + pineDarkRadius + 1, ward.z);
        night.step(5.1);
        expect(attack()).toBe(WardRefusal.OffNight);
        place(night, ada.character, ward.x + pineDarkRadius - 1, ward.z);
        expect(attack()).toBeNull();
    }, 60_000);

    it("refuses a newcomer's hit on a Pine creature until the newcomer enters the dark", async () => {
        const {
            night,
            ada,
            ward,
            siege,
            standing: [common],
        } = await openFight({ role: WorldRole.Room });
        const [bea] = joinPlayers(night, ["bea"]);
        const authority = requireAuthority(night.world);
        teleport(authority, bea.character, {
            position: {
                x: ward.x + pineDarkRadius + 1,
                y: spotOf(bea.character).y,
                z: ward.z,
            },
        });
        const newcomer = await night.joinPage({ player: bea.player });
        const defender = await night.joinPage({ player: ada.player });
        const hit = () =>
            dealDamage(authority, common, {
                amount: 1,
                source: bea.character,
            });
        const before = common.get(HealthTrait)?.current;
        hit();
        tick(night);
        expect(common.get(HealthTrait)?.current).toBe(before);
        expect(siege.get(SiegeRosterTrait)?.activity.bea).toBeUndefined();
        const hints = () =>
            readHeldEvents(night.world, PineJoinHintEvent, {
                entity: bea.player,
            });
        expect(hints()).toHaveLength(1);
        newcomer.receive();
        defender.receive();
        expect(readHeldEvents(newcomer.world, PineJoinHintEvent)).toHaveLength(
            1,
        );
        expect(readHeldEvents(defender.world, PineJoinHintEvent)).toHaveLength(
            0,
        );
        night.step(0.2);
        hit();
        tick(night);
        expect(hints()).toHaveLength(0);
        place(night, bea.character, ward.x + pineDarkRadius - 1, ward.z);
        expect(hit()).toBeNull();
        place(night, bea.character, ward.x + pineDarkRadius + 1, ward.z);
        expect(hit()).toBeNull();
        night.step(5.1);
        const after = common.get(HealthTrait)?.current;
        hit();
        expect(common.get(HealthTrait)?.current).toBe(after);
    }, 60_000);

    it("holds the plaza's healing during the fight and restores it after the end", async () => {
        const tree = gameValley.pine;
        // The event's light goes at the end. A fixture claim overlaps the
        // post so the same spot is lit after the event stops holding heals.
        const night = await openPine({ lanterns: [[tree.x + 4, tree.z]] });
        const [ada] = joinPlayers(night, ["ada"]);
        ring(night, ada);
        const siege = requireSiege(night);
        dealDamage(requireAuthority(night.world), ada.character, {
            amount: 40,
        });
        const hurt = ada.character.get(HealthTrait)?.current ?? 0;
        night.step(5);
        expect(ada.character.get(HealthTrait)?.current).toBe(hurt);
        runStep(night, (step) =>
            endPine(step, siege, readPost(night), PineEnd.Lost, []),
        );
        night.step(5);
        //  The light's 2 a second (src/deep/healing.ts): about 10 in 5 s.
        expect(ada.character.get(HealthTrait)?.current ?? 0).toBeGreaterThan(
            hurt + 8,
        );
    }, 60_000);

    it("throws a kill's ember past the rim and leaves it for 45 s with its last 10 s flashing", async () => {
        const {
            night,
            ward,
            standing: [common],
        } = await openFight();
        const body = spotOf(common);
        kill(night, common);
        const laid = night.world.query(drops);
        expect(laid).toHaveLength(emberDropCount.common);
        const [drop] = laid;
        const at = spotOf(drop);
        const pastRim =
            measureLength(at.x - ward.x, at.z - ward.z) - ward.radius;
        expect(pastRim).toBeGreaterThanOrEqual(emberDrop.minPastRim - 1e-6);
        expect(pastRim).toBeLessThanOrEqual(emberDrop.maxPastRim + 1e-6);
        const bearing = Math.atan2(body.z - ward.z, body.x - ward.x);
        const landing = Math.atan2(at.z - ward.z, at.x - ward.x);
        expect(
            Math.abs(
                Math.atan2(
                    Math.sin(landing - bearing),
                    Math.cos(landing - bearing),
                ),
            ),
        ).toBeLessThan(0.26);
        const record = drop.get(EmberDropTrait);
        if (!record) throw new Error("No drop.");
        expect(record.fromX).toBeCloseTo(body.x, 4);
        expect(record.fromZ).toBeCloseTo(body.z, 4);
        expect(record.landsAtSeconds).toBeGreaterThan(
            readGameSeconds(night.world),
        );
        expect(record.goneAtSeconds - record.landsAtSeconds).toBeCloseTo(
            emberDrop.lifeSeconds,
        );
        expect(record.goneAtSeconds - record.flashAtSeconds).toBeCloseTo(
            emberDrop.flashSeconds,
        );
        night.step(record.goneAtSeconds - readGameSeconds(night.world) - 1);
        expect(drop.isAlive()).toBe(true);
        night.step(1.5);
        expect(drop.isAlive()).toBe(false);
    }, 60_000);

    it("carries 3 embers and banks them on crossing into the ward", async () => {
        const {
            night,
            ada,
            siege,
            ward,
            standing: [first, second],
        } = await openFight({ count: 2 });
        const authority = requireAuthority(night.world);
        const shade = first.get(ShadeTrait);
        if (!shade) throw new Error("No creature.");
        setTrait(authority, first, ShadeTrait, {
            ...shade,
            kind: ShadeKind.Breaker,
        });
        dealDamage(authority, first, { amount: 10_000 });
        kill(night, second);
        night.step(1.5);
        const laid = night.world.query(drops);
        expect(laid).toHaveLength(emberDropCount.common + emberDropCount.heavy);
        const record = readSiege(siege);
        const flame = record.fullFlame / 2;
        setTrait(authority, siege, SiegeTrait, { ...record, flame });

        // All four lie in reach just outside the light.
        const outside = ward.x + ward.radius + 4;
        runStep(night, (step) => {
            for (const drop of laid)
                teleport(step, drop, {
                    position: { x: outside, y: ward.y, z: ward.z },
                });
        });
        place(night, ada.character, outside, ward.z);
        expect(ada.character.get(EmberCarryTrait)).toMatchObject({
            siege,
            count: emberDrop.carry,
        });
        expect(night.world.query(drops)).toHaveLength(
            laid.length - emberDrop.carry,
        );
        expect(readSiege(siege)?.flame).toBe(flame);
        place(night, ada.character, ward.x + ward.radius - 2, ward.z);
        expect(ada.character.has(EmberCarryTrait)).toBe(false);
        expect(readSiege(siege)?.flame).toBe(
            flame + emberDrop.carry * emberDrop.flame,
        );
        //  A banked ember heals the flame and fills no pot.
        expect(readSiege(siege)).not.toHaveProperty("pot");
        expect(
            (siege.get(SiegeRosterTrait)?.activity.ada?.waves ?? 0) > 0,
        ).toBe(true);
    }, 60_000);

    it("drops the carrier's pocket at a knockout with a fresh 45 s", async () => {
        const {
            night,
            ada,
            standing: [common],
        } = await openFight();
        readWritableWorld(night.world).add(DevWorldTrait);
        kill(night, common);
        night.step(1.5);
        const [drop] = night.world.query(drops);
        const at = spotOf(drop);
        place(night, ada.character, at.x, at.z);
        expect(ada.character.get(EmberCarryTrait)?.count).toBe(1);
        night.step(2);
        const body = spotOf(ada.character);
        kill(night, ada.character);
        //  The embers' step after the knockout drops the pocket.
        night.step(0.5);
        expect(ada.character.has(DownedTrait)).toBe(true);
        expect(ada.character.has(EmberCarryTrait)).toBe(false);
        const [fallen] = night.world.query(drops);
        const dropped = spotOf(fallen);
        expect(
            measureLength(dropped.x - body.x, dropped.z - body.z),
        ).toBeLessThan(1);
        const record = fallen.get(EmberDropTrait);
        if (!record) throw new Error("No pocket drop.");
        expect(record.goneAtSeconds - record.landsAtSeconds).toBeCloseTo(
            emberDrop.lifeSeconds,
        );
        //  Dropped within the half second stepped since the knockout.
        const left = record.goneAtSeconds - readGameSeconds(night.world);
        expect(left).toBeLessThanOrEqual(emberDrop.lifeSeconds);
        expect(left).toBeGreaterThan(emberDrop.lifeSeconds - 0.6);
    }, 60_000);

    it("brands a defender at its full 3D reach when a nearer elevated defender is out of reach", async () => {
        const {
            night,
            ada,
            ward,
            standing: [thrower],
        } = await openFight({ kind: ShadeKind.Caster });
        const [bo] = joinPlayers(night, ["bo"]);
        const from = {
            x: Math.round(ward.x + 12),
            y: ward.y + 12,
            z: Math.round(ward.z + 6),
        };
        const range = measureStrikeReach(ShadeKind.Caster);
        runStep(night, (step) => cancelCast(step, thrower));
        const authority = requireAuthority(night.world);
        teleport(authority, thrower, { position: from });
        teleport(authority, ada.character, {
            position: { ...from, x: from.x + range - 0.2, y: from.y + 4 },
        });
        teleport(authority, bo.character, {
            position: { ...from, x: from.x + range },
        });
        const targetCheck = { range, sight: true, hostile: true };
        expect(
            checkTarget(night.world, thrower, ada.character, targetCheck),
        ).toBe(Refusal.OutOfRange);
        expect(
            checkTarget(night.world, thrower, bo.character, targetCheck),
        ).toBeUndefined();
        tick(night);
        expect(thrower.get(CastingTrait)?.target).toBe(bo.character);
    }, 60_000);

    it("throws a flat 20 brand at a player in the light, which misses after a sidestep and stops at a wall", async () => {
        const {
            night,
            ada: { character },
            ward,
            standing: [thrower],
        } = await openFight({ kind: ShadeKind.Caster });
        const fromRoad = spotOf(thrower);
        const out = measureLength(fromRoad.x - ward.x, fromRoad.z - ward.z);
        const x = (fromRoad.x - ward.x) / out;
        const z = (fromRoad.z - ward.z) / out;
        const target = ward.radius - 4;
        place(night, character, ward.x + x * target, ward.z + z * target);
        place(
            night,
            thrower,
            ward.x + x * (target + 12),
            ward.z + z * (target + 12),
        );
        const feet = spotOf(character);
        const middle = findCharacterCenter(character, new Vector3());
        if (!middle) throw new Error("No character centre.");
        addOrSetTrait(requireAuthority(night.world), character, HitZonesTrait, [
            {
                name: "head",
                multiplier: 1.5,
                at: { x: 0, y: middle.y - feet.y, z: 0 },
                radius: 0.3,
            },
        ]);
        const health = () => character.get(HealthTrait)?.current ?? 0;
        const isThrowing = () =>
            thrower.get(CastingTrait)?.target === character;
        const full = health();
        tickUntil(night, 30, isThrowing);
        tickUntil(night, 4, () => health() < full);
        const afterHit = full - blowDamage.thrower;
        expect(health()).toBe(afterHit);
        expect(
            readHeldEvents(night.world, DamagedEvent, { entity: character })
                .filter((record) => record.weapon === pineThrowerBrand.name)
                .map(({ amount, zone }) => ({ amount, zone })),
        ).toEqual([{ amount: blowDamage.thrower, zone: "head" }]);

        tickUntil(night, 8, isThrowing);
        const standingAt = spotOf(character);
        place(night, character, standingAt.x - z * 4, standingAt.z + x * 4);
        night.step(blowSeconds.thrower.windUp + 2);
        expect(health()).toBe(afterHit);

        const brands = () => night.world.query(AbilityProjectileTrait);
        tickUntil(night, 8, () => brands().length > 0);
        const from = spotOf(brands()[0]);
        const to = spotOf(character);
        const way = to.clone().sub(from).setY(0).normalize();
        const wallAt = to.clone().addScaledVector(way, -2);
        const wall = spawn(requireAuthority(night.world), builtWall, {
            position: [wallAt.x, to.y + 1, wallAt.z],
            rotation: new Quaternion().setFromAxisAngle(
                new Vector3(0, 1, 0),
                Math.atan2(way.x, way.z) + Math.PI / 2,
            ),
            traits: [
                HomeWallTrait,
                TargetableTrait({ faction: Faction.Friendly }),
            ],
        });
        tickUntil(night, 3, () => brands().length === 0);
        expect(wall.isAlive()).toBe(true);
        expect(health()).toBe(afterHit);
    }, 60_000);

    it("drains no flame when its defenders stand behind cover or outside brand reach, and closes on one", async () => {
        const {
            night,
            ada,
            ward,
            siege,
            standing: [thrower],
        } = await openFight({ kind: ShadeKind.Caster });
        const [bo] = joinPlayers(night, ["bo"]);
        const x = ward.x + ward.radius + 10;
        const y = readGroundHeight(night.world, x, ward.z);
        place(night, ada.character, x + 15, ward.z + 30);
        runStep(night, (step) => {
            cancelCast(step, thrower);
            teleport(step, thrower, { position: { x, y, z: ward.z } });
            teleport(step, bo.character, {
                position: { x: x + 6, y, z: ward.z },
            });
            spawn(step, builtWall, { position: [x + 3, y + 1, ward.z] });
        });
        const before = readSiege(siege).flame;
        night.step(8);
        expect(readSiege(siege).flame).toBe(before);
        expect([ada.character, bo.character]).toContain(
            thrower.get(ChaseTrait)?.target,
        );
    }, 60_000);

    it("takes nothing from a player past its dark whom a brand meets after the defender it was thrown at steps aside", async () => {
        const {
            night,
            ada,
            ward,
            standing: [thrower],
        } = await openFight({ kind: ShadeKind.Caster });
        const [bea] = joinPlayers(night, ["bea"]);
        const fromRoad = spotOf(thrower);
        const out = measureLength(fromRoad.x - ward.x, fromRoad.z - ward.z);
        const x = (fromRoad.x - ward.x) / out;
        const z = (fromRoad.z - ward.z) / out;
        //  On one line out from the Pine: the thrower, Ada in the dark and
        //  Bea 3 m past its edge, within the brand's flight.
        const at = (metres: number) =>
            [ward.x + x * metres, ward.z + z * metres] as const;
        const [beaX, beaZ] = at(pineDarkRadius + 3);
        teleport(requireAuthority(night.world), bea.character, {
            position: {
                x: beaX,
                y: readGroundHeight(night.world, beaX, beaZ),
                z: beaZ,
            },
        });
        place(night, ada.character, ...at(pineDarkRadius - 3));
        place(night, thrower, ...at(pineDarkRadius - 15));
        const health = () => bea.character.get(HealthTrait)?.current ?? 0;
        const full = health();
        tickUntil(
            night,
            30,
            () => thrower.get(CastingTrait)?.target === ada.character,
        );
        //  The brand's aim is fixed at the wind-up's start: Ada's sidestep
        //  leaves Bea on its line.
        const standingAt = spotOf(ada.character);
        place(night, ada.character, standingAt.x - z * 4, standingAt.z + x * 4);
        //  The brand follows its original aim without striking Bea.
        const landings = () =>
            readHeldEvents(night.world, SpellLandedEvent, { entity: thrower });
        tickUntil(
            night,
            blowSeconds.thrower.windUp + 3,
            () => landings().length > 0,
        );
        const [{ hit }] = landings();
        expect(hit).not.toBe(bea.character);
        expect(health()).toBe(full);
    }, 60_000);

    it.each([
        { isInside: false, expected: 100 },
        { isInside: true, expected: 80 },
    ])(
        "keeps a Pine brand's targeting after its caster falls (inside: $isInside)",
        async ({ isInside, expected }) => {
            const {
                night,
                ada,
                ward,
                standing: [thrower],
            } = await openFight({ kind: ShadeKind.Caster });
            const [bea] = joinPlayers(night, ["bea"]);
            const fromRoad = spotOf(thrower);
            const out = measureLength(fromRoad.x - ward.x, fromRoad.z - ward.z);
            const x = (fromRoad.x - ward.x) / out;
            const z = (fromRoad.z - ward.z) / out;
            const at = (metres: number) =>
                [ward.x + x * metres, ward.z + z * metres] as const;
            const [beaX, beaZ] = at(pineDarkRadius + (isInside ? -1 : 3));
            teleport(requireAuthority(night.world), bea.character, {
                position: {
                    x: beaX,
                    y: readGroundHeight(night.world, beaX, beaZ),
                    z: beaZ,
                },
            });
            place(night, ada.character, ...at(pineDarkRadius - 3));
            place(night, thrower, ...at(pineDarkRadius - 19));
            const flying = createQuery(AbilityProjectileTrait);
            tickUntil(
                night,
                30,
                () => thrower.get(CastingTrait)?.target === ada.character,
            );
            const standingAt = spotOf(ada.character);
            place(
                night,
                ada.character,
                standingAt.x - z * 4,
                standingAt.z + x * 4,
            );
            tickUntil(
                night,
                blowSeconds.thrower.windUp + 1,
                () => !!night.world.queryFirst(flying),
            );
            const projectile = night.world.queryFirst(flying);
            if (!projectile) throw new Error("No brand in flight.");
            kill(night, thrower);
            if (!isInside) {
                expect(
                    dealDamage(requireAuthority(night.world), bea.character, {
                        amount: 20,
                        source: projectile,
                    }),
                ).toBe(WardRefusal.OffNight);
            }
            tickUntil(night, 3, () => !night.world.queryFirst(flying));
            expect(bea.character.get(HealthTrait)?.current).toBe(expected);
        },
        60_000,
    );
});
