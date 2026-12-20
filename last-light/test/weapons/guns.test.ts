// @vitest-environment node
import { ashenHitZones } from "../../src/weapons/ashenModel";
import { ashenModelName } from "../../src/weapons/ashenNames";
import { describe, expect, it } from "vitest";
import { Quaternion, Vector3 } from "three";
import {
    definePlugin,
    destroy,
    defineSystem,
    HealthTrait,
    HeldWeaponsTrait,
    HitZonesTrait,
    ModelTrait,
    ShotJudgedEvent,
    isWeakSpot,
    Phase,
    readEntitySurface,
    readEvents,
    requireAuthority,
    spawn,
    TargetableTrait,
    TransformTrait,
    writeCommand,
    type Entity,
    readGameSeconds,
} from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import { addItem, countItem, InventoryTrait } from "@spawnite/engine/inventory";
import { weapons } from "@spawnite/engine/weapons";
import { WeaponsTrait } from "@spawnite/engine";
import {
    bandHealth,
    createShadeTraits,
    readShadeScale,
    ShadeKind,
    ShadeTrait,
} from "../../src/night/shades";
import {
    CreatureZone,
    readCoreZone,
    readHitZones,
} from "../../src/weapons/cores";
import {
    GunFamily,
    RoundKind,
    readFamily,
    weaponData,
    WeaponId,
    weaponIds,
} from "../../src/weapons/arms";
import { drawSeconds as gunDrawSeconds } from "../../src/weapons/gunClips";
import { keepBarrel } from "../../src/weapons/pageGuns";
import { muzzleFlash, revolverFlash } from "../../src/particles/effectFiles";
import { arms } from "../../src/weapons/arms.plugin";
import { measureTimeToKill } from "../../src/weapons/hand";
import { readGunInHand } from "../../src/weapons/rules";
import { loadEmptyGun, selectGun } from "./inHand";
import { readGroundHeight } from "../../src/night/ground";
import { openNight, type NightScene } from "../night/scene";

//  Noon on the first cycle, so no watcher gathers while a case shoots,
//  with the fixture lantern well away from the yard the shots cross. The
//  meadow is flat and clear to 20 m down +z and hilly past it, so every
//  stand-in stands inside 20 m there: the play check reads the range.
const noon = 300;

/** A player named `name` whose character stands at the origin facing +z,
 *  with every weapon in the bag. */
function joinShooter(night: NightScene, name: string) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(0, 0, 0),
        facing: Math.PI,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name,
        account: name,
        controlled: character,
    });
    const authority = requireAuthority(night.world);
    for (const gun of weaponIds)
        if (countItem(character, gun) === 0)
            addItem(authority, character, { item: gun, count: 1 });
    //  To the draw's end of the gun the bag puts in hand: the room takes a
    //  shot only from a drawn gun.
    night.step(1 / 60 + gunDrawSeconds);
    return { player, character };
}

/** Where a stand-in stands and what it carries beside its own traits. */
interface StandOptions {
    metres: number;
    x?: number;
    /** Radians it is turned about the vertical from facing the shooter. */
    turn?: number;
}

/** A still creature of `kind` with `health`, `metres` down +z. */
function standCreature(
    night: NightScene,
    kind: ShadeKind,
    health: number,
    { metres, x = 0, turn = 0 }: StandOptions,
) {
    const creature = spawn(requireAuthority(night.world), {
        position: [x, readGroundHeight(night.world, x, metres), metres],
        rotation: new Quaternion().setFromAxisAngle(up, turn),
        scale: readShadeScale(kind),
        traits: [
            ...createShadeTraits(kind, null),
            HealthTrait({ current: health, maximum: health }),
            TargetableTrait,
        ],
    });
    night.step(1 / 60);
    return creature;
}

const up = new Vector3(0, 1, 0);

/** One shot: the gun, the point the crosshair is on, and the eye it is
 *  seen from, over the shooter's shoulder unless given. */
interface Shot {
    gun: WeaponId;
    point: Vector3;
    from?: Vector3;
    /** Whether the shot steps through the gun's cycle; true unless given. */
    isCycled?: boolean;
}

/** Fires `gun` once from the shooter toward `point`, alone, and steps
 *  through the gun's cycle, as a player's trigger fires, taking it in hand
 *  first where it is not, and loading a magazine of its own rounds where
 *  the step counts it empty, as the player's reload does. */
function fireAt(
    night: NightScene,
    shooter: { player: Parameters<typeof writeCommand>[1]; character: Entity },
    { gun, point, from = new Vector3(0, 1.6, -2), isCycled = true }: Shot,
) {
    //  The gun in hand first, as a player's key takes it.
    if (readGunInHand(shooter.character) !== gun) {
        selectGun(night.world, shooter, gun);
        //  To the draw's end: the room takes a shot only from a drawn gun.
        night.step(1 / 60 + gunDrawSeconds);
    }
    if (loadEmptyGun(night.world, shooter, gun)) night.step(1 / 60);
    writeCommand(requireAuthority(night.world), shooter.player, {
        command: weapons.commands.fire,
        payload: {
            weapon: gun,
            from,
            toward: point.clone().sub(from).normalize(),
            throughCrosshair: true,
            resolved: false,
        },
        entity: shooter.character,
    });
    if (isCycled) night.step(weaponData[gun].cycleSeconds);
}

/** The world point of `creature`'s core, its head's middle, at rest. */
function readCorePoint(creature: Entity) {
    const kind = creature.get(ShadeTrait)?.kind ?? ShadeKind.Shade;
    if (kind === ShadeKind.Watcher)
        throw new Error("A watcher has no head zone to aim at.");
    const { at, to = at } = readCoreZone(kind);
    const feet = creature.get(TransformTrait)?.position ?? new Vector3();
    return new Vector3(at.x, at.y, at.z).lerp(to, 0.5).add(feet);
}

/** A point on `creature`'s body, its kind's capsule, clear of its core:
 *  a common's hips, under its chest's glow, a thrower's at its scale, and
 *  under every other kind's head. */
function readBodyPoint(creature: Entity) {
    const feet = creature.get(TransformTrait)?.position ?? new Vector3();
    const kind = creature.get(ShadeTrait)?.kind;
    return feet
        .clone()
        .add(
            kind === ShadeKind.Shade || kind === ShadeKind.Caster
                ? new Vector3(0, 1.016 * readShadeScale(kind), 0)
                : new Vector3(0, 0.55, 0),
        );
}

/** Shots of `gun` on the body until `creature` falls, up to 40. */
function countBodyHits(
    night: NightScene,
    shooter: Parameters<typeof fireAt>[1],
    gun: WeaponId,
    creature: Entity,
) {
    let shots = 0;
    while (
        shots < 40 &&
        creature.isAlive() &&
        (creature.get(HealthTrait)?.current ?? 0) > 0
    ) {
        fireAt(night, shooter, { gun, point: readBodyPoint(creature) });
        shots++;
    }
    return shots;
}

/** The body hits `gun` takes to kill `creature`, from one shot through
 *  the room: its whole health over what the hit took, since every body
 *  hit at one range takes the same. The cases above count a kill shot by
 *  shot. */
function countHitsToKill(
    night: NightScene,
    shooter: Parameters<typeof fireAt>[1],
    gun: WeaponId,
    creature: Entity,
    readyAt: Map<WeaponId, number>,
) {
    const health = creature.get(HealthTrait)?.current ?? 0;
    const read = () =>
        creature.isAlive() ? (creature.get(HealthTrait)?.current ?? 0) : 0;
    //  The gun's cycle runs out only before its own next shot, so another
    //  gun's shot waits for none of it.
    const wait = (readyAt.get(gun) ?? 0) - readGameSeconds(night.world);
    if (wait > 0) night.step(wait);
    fireAt(night, shooter, {
        gun,
        point: readBodyPoint(creature),
        isCycled: false,
    });
    readyAt.set(
        gun,
        readGameSeconds(night.world) + weaponData[gun].cycleSeconds,
    );
    //  Until the room's judged hit lands.
    for (let tick = 0; tick < 120 && read() === health; tick++)
        night.step(1 / 60);
    const left = read();
    //  Gone, so the next row's creature at its place takes the next shot.
    if (creature.isAlive()) destroy(requireAuthority(night.world), creature);
    expect(left, `${gun}'s hit`).toBeLessThan(health);
    return Math.ceil(health / (health - Math.max(left, 0)));
}

/** The surface of each impact the shots played, oldest first. */
const heardImpacts: string[] = [];

/** Hears every shot's impact in a world played alone, as `<Impacts>` on
 *  its page hears it: each hit of each judged pellet, then the cover that
 *  stopped it. */
const impactListener = definePlugin(() => ({
    name: "test-impacts",
    systems: [
        defineSystem({
            name: "hearImpacts",
            phase: Phase.Rules,
            run: (step) => {
                if (!step.authoritative) return;
                //  An instant shot's impacts ride its pellet's judged record.
                for (const { record } of readEvents(step, ShotJudgedEvent)) {
                    for (const hit of record.hits)
                        if (hit.point)
                            heardImpacts.push(hit.surface ?? "default");
                    if (record.cover) heardImpacts.push(record.cover.surface);
                }
            },
        }),
    ],
}));

describe("the guns' damage, check 10 headless", () => {
    it("gives every creature a 2x core, its only weak spot", async () => {
        const night = await openNight({ second: noon, lanterns: [[80, 80]] });
        const shade = standCreature(night, ShadeKind.Shade, 60, { metres: 10 });
        //  The common wears its model and keeps no fixed zones: its one
        //  weak spot is the core on its head bone, and every fitted shape
        //  beside it is its body at 1x. The kind's fixed zones below serve
        //  a common a recording spawned before it wore the model.
        expect(shade.get(HitZonesTrait)).toBeUndefined();
        expect(shade.get(ModelTrait)?.name).toBe(ashenModelName);
        expect(ashenHitZones).toEqual([
            expect.objectContaining({
                name: CreatureZone.Core,
                bone: "Head",
                multiplier: 2,
            }),
            //  Its fitted left shoulder held narrower, still its body.
            { bone: "LeftShoulder", radius: expect.any(Number) },
        ]);
        expect(readCoreZone(ShadeKind.Caster).multiplier).toBe(2);
        expect(readCoreZone(ShadeKind.Caster).name).toBe(CreatureZone.Core);
        //  The hit marker and the crosshair turn gold over a weak spot
        //  alone: a part is a body hit. A watcher has none.
        for (const kind of Object.values(ShadeKind))
            expect(
                [
                    ...new Set(
                        readHitZones(kind)
                            .filter(isWeakSpot)
                            .map(({ name }) => name),
                    ),
                ],
                kind,
            ).toEqual(kind === ShadeKind.Watcher ? [] : [CreatureZone.Core]);
    });

    it("plays a rifle shot's impact on each creature's body and its core by its kind's own surfaces", async () => {
        heardImpacts.length = 0;
        const night = await openNight({
            second: noon,
            lanterns: [[80, 80]],
            plugins: [impactListener()],
        });
        const shooter = joinShooter(night, "ann");
        //  Apart down the yard, so no shot's line crosses another creature.
        const common = standCreature(night, ShadeKind.Shade, 1000, {
            metres: 15,
            x: -5,
        });
        const thrower = standCreature(night, ShadeKind.Caster, 1000, {
            metres: 15,
            x: 5,
        });
        const shoot = (point: Vector3) =>
            fireAt(night, shooter, { gun: WeaponId.Rifle, point });
        for (const creature of [common, thrower]) {
            shoot(readBodyPoint(creature));
            shoot(readCorePoint(creature));
        }
        expect(heardImpacts).toEqual([
            "shade-body",
            "shade-core",
            "caster-body",
            "caster-core",
        ]);
        //  The day sends a watcher off before a shot reaches it, so its
        //  body is read as it spawns, as a shot reads it. It has no core.
        const watcher = spawn(requireAuthority(night.world), {
            traits: createShadeTraits(ShadeKind.Watcher, null),
        });
        expect(readEntitySurface(watcher)).toBe("watcher-body");
    });

    it("takes a band-2 shade in three double-action hits and a band-3 shade in one rifle hit", async () => {
        const night = await openNight({ second: noon, lanterns: [[80, 80]] });
        const shooter = joinShooter(night, "ann");
        const shade = standCreature(
            night,
            ShadeKind.Shade,
            bandHealth[2].shade,
            { metres: 10 },
        );
        expect(
            countBodyHits(night, shooter, WeaponId.DoubleActionRevolver, shade),
        ).toBe(3);
        const far = standCreature(night, ShadeKind.Shade, bandHealth[3].shade, {
            metres: 18,
        });
        expect(countBodyHits(night, shooter, WeaponId.Rifle, far)).toBe(1);
    });

    it("takes a band-1 caster in two start-revolver shots to its head, standing through the first", async () => {
        const night = await openNight({ second: noon, lanterns: [[80, 80]] });
        const shooter = joinShooter(night, "ann");
        const caster = standCreature(
            night,
            ShadeKind.Caster,
            bandHealth[1].caster,
            { metres: 12 },
        );
        fireAt(night, shooter, {
            gun: WeaponId.Revolver,
            point: readCorePoint(caster),
        });
        expect(caster.get(HealthTrait)?.current ?? 0).toBeGreaterThan(0);
        fireAt(night, shooter, {
            gun: WeaponId.Revolver,
            point: readCorePoint(caster),
        });
        expect(caster.get(HealthTrait)?.current ?? 0).toBe(0);
    });

    it("takes a band-3 caster in two rifle body hits, or one on its core", async () => {
        const night = await openNight({ second: noon, lanterns: [[80, 80]] });
        const shooter = joinShooter(night, "ann");
        const caster = standCreature(
            night,
            ShadeKind.Caster,
            bandHealth[3].caster,
            { metres: 15 },
        );
        expect(countBodyHits(night, shooter, WeaponId.Rifle, caster)).toBe(2);
        const cored = standCreature(
            night,
            ShadeKind.Caster,
            bandHealth[3].caster,
            { metres: 15 },
        );
        fireAt(night, shooter, {
            gun: WeaponId.Rifle,
            point: readCorePoint(cored),
        });
        expect(cored.get(HealthTrait)?.current ?? 0).toBe(0);
    });

    //  Eleven guns over four bands, one shot a row, with a gun's cycle
    //  stepped only before its own next shot. A shot for every hit, each
    //  through its cycle, took 17 to 58 s alone under load.
    it("meets the shot budgets of each gun's band, with the balance's times to kill", async () => {
        const night = await openNight({
            second: noon,
            lanterns: [[80, 80]],
        });
        const shooter = joinShooter(night, "ann");
        //  Band 1 fields no breaker, so its rows read the shade and the
        //  caster alone.
        const budgets = [
            { gun: WeaponId.Revolver, band: 1, hits: [3, 4] },
            {
                gun: WeaponId.DoubleActionRevolver,
                band: 2,
                hits: [3, 9, 18],
            },
            {
                gun: WeaponId.BlackwoodRevolver,
                band: 3,
                hits: [3, 9, 18],
            },
            {
                gun: WeaponId.HeartwoodRevolver,
                band: 4,
                hits: [3, 9, 18],
            },
            { gun: WeaponId.SingleShotRifle, band: 2, hits: [1, 2, 3] },
            { gun: WeaponId.RifledSingleShot, band: 2, hits: [1, 2, 3] },
            { gun: WeaponId.Rifle, band: 3, hits: [1, 2, 3] },
            { gun: WeaponId.HeartwoodRifle, band: 4, hits: [1, 3, 5] },
        ] as const;
        const kinds = [ShadeKind.Shade, ShadeKind.Caster, ShadeKind.Breaker];
        const readyAt = new Map<WeaponId, number>();
        for (const { gun, band, hits } of budgets)
            hits.forEach((count, index) => {
                const kind = kinds[index];
                const health =
                    bandHealth[band][
                        kind === ShadeKind.Shade
                            ? "shade"
                            : kind === ShadeKind.Caster
                              ? "caster"
                              : "breaker"
                    ];
                const creature = standCreature(night, kind, health, {
                    metres: 12,
                });
                expect(
                    countHitsToKill(night, shooter, gun, creature, readyAt),
                    `${gun} on band ${band}'s ${kind}`,
                ).toBe(count);
            });
        //  The balance's table: a band-1 shade in 1.6 s with the start
        //  revolver, about 2.6 s at the budgets' 30% miss rate, inside the
        //  first nights' 2 to 3 s; a band-2 shade in 0.8 s with the double
        //  action; the rifle's caster in 1.3 s and breaker in 2.6 s; the
        //  double action's band-2 breaker in about 10.8 s.
        expect(measureTimeToKill(WeaponId.Revolver, 3)).toBeCloseTo(1.6);
        const missed =
            (3 / 0.7 - 1) * weaponData[WeaponId.Revolver].cycleSeconds;
        expect(missed).toBeGreaterThanOrEqual(2);
        expect(missed).toBeLessThanOrEqual(3);
        expect(measureTimeToKill(WeaponId.DoubleActionRevolver, 3)).toBeCloseTo(
            0.8,
        );
        expect(measureTimeToKill(WeaponId.Rifle, 2)).toBeCloseTo(1.3);
        expect(measureTimeToKill(WeaponId.Rifle, 3)).toBeCloseTo(2.6);
        expect(
            measureTimeToKill(WeaponId.DoubleActionRevolver, 18),
        ).toBeCloseTo(10.8);
        //  Each refit keeps the 0.8 s on its band's shade, and its
        //  breaker's 18 hits cross two 1.2 s speedloads: 15 cycles of
        //  0.4 s and 2.4 s of loading.
        for (const gun of [
            WeaponId.BlackwoodRevolver,
            WeaponId.HeartwoodRevolver,
        ]) {
            expect(measureTimeToKill(gun, 3), gun).toBeCloseTo(0.8);
            expect(measureTimeToKill(gun, 18), gun).toBeCloseTo(8.4);
        }
    }, 20_000);
});

describe("the long gun's round tiers in a game played alone", () => {
    it("deals a charcoal round's 1.5 times on a creature and then a plain round's whole hit, as a room does", async () => {
        const night = await openNight({ second: noon, lanterns: [[80, 80]] });
        const shooter = joinShooter(night, "ann");
        const gun = WeaponId.Rifle;
        const authority = requireAuthority(night.world);
        addItem(authority, shooter.character, {
            item: "rifle-charcoal-rounds",
            count: 1,
        });
        selectGun(night.world, shooter, gun);
        //  To the draw's end: the room takes a shot only from a drawn gun.
        night.step(1 / 60 + gunDrawSeconds);
        //  The page's hand times the reload alone; the step empties the
        //  plain rounds the rifle came with and takes the charcoal one.
        writeCommand(authority, shooter.player, {
            command: arms.commands.load,
            payload: { gun, count: 1, id: 1, kind: RoundKind.Charcoal },
        });
        night.step(1 / 60);
        const health = 1000;
        const creature = standCreature(night, ShadeKind.Breaker, health, {
            metres: 12,
        });
        const read = () => creature.get(HealthTrait)?.current ?? 0;
        const { damage } = weaponData[gun].weapon;
        fireAt(night, shooter, { gun, point: readBodyPoint(creature) });
        expect(health - read()).toBe(damage * 1.5);
        writeCommand(authority, shooter.player, {
            command: arms.commands.load,
            payload: { gun, count: 1, id: 2, kind: RoundKind.Plain },
        });
        night.step(2);
        fireAt(night, shooter, { gun, point: readBodyPoint(creature) });
        expect(health - read()).toBe(damage * 2.5);
    });
});

describe("the guns' rules", () => {
    it("registers every gun with its drawn muzzle and its family's flash", async () => {
        const night = await openNight({ second: noon, lanterns: [[80, 80]] });
        const registry = night.world.get(WeaponsTrait);
        for (const gun of weaponIds) {
            const weapon = registry?.get(gun);
            //  The tip of the barrel its page draws, kick and sway included,
            //  which the flash rides.
            const shooter = night.world.spawn();
            const barrel = new Vector3(1, 2, 3);
            keepBarrel(shooter, barrel);
            expect(weapon?.muzzle?.(shooter, new Vector3())).toEqual(barrel);
            keepBarrel(shooter, null);
            expect(weapon?.muzzle?.(shooter, new Vector3())).toBeNull();
            //  A revolver flashes its own white-cored flame, a rifle the
            //  library's.
            expect(weapon?.muzzleFlash).toMatchObject({
                effect:
                    readFamily(gun) === GunFamily.Revolver
                        ? revolverFlash
                        : muzzleFlash,
            });
        }
    });

    it("arms a keeper with the gun in hand alone, which the hotbar selects", async () => {
        const night = await openNight({ second: noon, lanterns: [[80, 80]] });
        const shooter = joinShooter(night, "bo");
        //  Every gun in the bag, and the one on 1 drawn, as every keeper
        //  joins.
        const onFirst =
            shooter.character.get(InventoryTrait)?.stacks[0]?.item ?? null;
        expect(onFirst).not.toBeNull();
        expect(shooter.character.get(HeldWeaponsTrait)).toEqual([onFirst]);
        selectGun(night.world, shooter, WeaponId.Rifle);
        night.step(1 / 60);
        expect(readGunInHand(shooter.character)).toBe(WeaponId.Rifle);
        expect(shooter.character.get(HeldWeaponsTrait)).toEqual([
            WeaponId.Rifle,
        ]);
        selectGun(night.world, shooter, null);
        night.step(1 / 60);
        expect(readGunInHand(shooter.character)).toBeNull();
        expect(shooter.character.get(HeldWeaponsTrait)).toEqual([]);
    });

    it("takes a gun the hotbar selects in hand, and a reload's rounds from the bag", async () => {
        const night = await openNight({ second: noon, lanterns: [[80, 80]] });
        const { player, character } = joinShooter(night, "ann");
        const authority = requireAuthority(night.world);
        const item = "revolver-charcoal-rounds";
        addItem(authority, character, { item, count: 4 });
        //  Three rounds' loading time, held from the revolver's arrival.
        night.step(1.3);
        selectGun(night.world, { player, character }, WeaponId.Revolver);
        writeCommand(authority, player, {
            command: arms.commands.load,
            payload: {
                gun: WeaponId.Revolver,
                count: 3,
                id: 1,
                kind: RoundKind.Charcoal,
            },
        });
        night.step(1 / 60);
        expect(readGunInHand(character)).toBe(WeaponId.Revolver);
        expect(countItem(character, item)).toBe(1);
        //  Past what the bag holds, nothing is taken.
        writeCommand(authority, player, {
            command: arms.commands.load,
            payload: {
                gun: WeaponId.Revolver,
                count: 2,
                id: 2,
                kind: RoundKind.Charcoal,
            },
        });
        night.step(1 / 60);
        expect(countItem(character, item)).toBe(1);
    });
});
