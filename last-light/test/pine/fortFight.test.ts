// @vitest-environment node
import { afterAll, expect, it, onTestFinished, vi } from "vitest";
import { Vector3 } from "three";
import {
    createGameWorld,
    mountHeadlessScene,
    stepSeconds,
} from "@spawnite/engine";
import {
    ChaseTrait,
    capsule as capsuleShape,
    castRay,
    CharacterCapsuleTrait,
    createQuery,
    dealDamage,
    DownedTrait,
    findCharacter,
    findNavMeshPoint,
    HealthTrait,
    overlapShape,
    readGameSeconds,
    readGameSecondsAfter,
    readTickRate,
    Refusal,
    requireAuthority,
    RespawnTrait,
    setTimeOfDay,
    setTrait,
    teleport,
    TransformTrait,
    writeCommand,
    type Entity,
} from "@spawnite/engine/core";
import {
    AbilityProjectileTrait,
    checkTarget,
    SpellLandedEvent,
} from "@spawnite/engine/abilities";
import { characters } from "@spawnite/engine/characters";
import { addItem, countItem } from "@spawnite/engine/inventory";
import { readHeldEvents } from "@spawnite/engine/testing";
import { pineTrunk } from "../../src/forest/pineShape";
import { deep } from "../../src/deep/deep.plugin";
import { knockoutSeconds } from "../../src/deep/knockout";
import { Material } from "../../src/gathering/resources";
import { game } from "../../src/game";
import { gameValley } from "../../src/lantern/valley";
import { pineThrowerBrand } from "../../src/night/claw";
import { dawnSeconds, daySeconds, readCycleHour } from "../../src/night/clock";
import { EmberDropTrait } from "../../src/night/embers";
import { readGroundHeight, SpawnCheck } from "../../src/night/ground";
import { measureStrikeReach, ShadeKind } from "../../src/night/shades";
import {
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
    spawnPlacedSiegeCreature,
} from "../../src/night/siege";
import {
    blowDamage,
    outsideRespawnHealth,
    outsideRespawnSeconds,
} from "../../src/night/table";
import { findPineBoss, PineBossPlanTrait } from "../../src/pine/boss";
import {
    pineBossBlow,
    pineBossHold,
    pineBossTree,
} from "../../src/pine/bossRules";
import { readPineAnchor } from "../../src/pine/event";
import {
    PineBossAtTreeTrait,
    PineBossTrait,
    PineEventTrait,
} from "../../src/pine/eventTrait";
import {
    pineFortDimensions,
    pineFortSides,
    pineFortStair,
    pineFortWalkMiddle,
    readFortPoint,
} from "../../src/pine/fortLayout";
import { pineWard } from "../../src/pine/rules";
import { stepPine } from "../../src/devtools/pine";
import { PlaytestPineStep } from "../../src/devtools/playtest";
import { Valley } from "../../src/scenes/Valley";
import {
    joinPlayers,
    readPost,
    requireSiege,
    ring,
    runStep,
    type PineScene,
} from "./pineScene";

vi.hoisted(() => vi.stubEnv("SCENE_GAME_MAP", "valley"));
afterAll(() => vi.unstubAllEnvs());

const gate = pineFortSides[0];
const drops = createQuery(EmberDropTrait, TransformTrait);
const projectiles = createQuery(AbilityProjectileTrait);

/** A point on the Valley floor, in the gateway's frame. */
function floor(night: PineScene, across: number, inward: number, side = gate) {
    const { x, z } = readFortPoint(side, { across, inward });
    return new Vector3(x, readGroundHeight(night.world, x, z), z);
}

function feet(entity: Entity) {
    const at = entity.get(TransformTrait)?.position;
    if (!at) throw new Error("No feet in the fort.");
    return at.clone();
}

function inwardOf({ x, z }: { x: number; z: number }, side = gate) {
    return (
        (side.gateway.x - x) * Math.cos(side.roadBearing) +
        (side.gateway.z - z) * Math.sin(side.roadBearing)
    );
}

const tick = (night: PineScene) => night.step(1 / readTickRate(night.world));

function until(night: PineScene, seconds: number, condition: () => boolean) {
    for (
        let count = Math.ceil(seconds * readTickRate(night.world));
        count > 0;
        count--
    ) {
        if (condition()) return;
        tick(night);
    }
    expect(condition()).toBe(true);
}

async function openFortFight() {
    const world = createGameWorld(game);
    const scene = await mountHeadlessScene(Valley, world);
    onTestFinished(async () => {
        await scene.unmount();
        world.destroy();
    });
    const night: PineScene = {
        world,
        step: (seconds) => stepSeconds(scene, seconds),
    };
    const [keeper] = joinPlayers(night, ["keeper"]);
    night.step(1);
    runStep(night, (step) =>
        setTimeOfDay(step, readCycleHour(dawnSeconds + daySeconds + 1)),
    );
    ring(night, keeper);
    return { night, keeper, siege: requireSiege(night) };
}

/** The Warden in the last round's first wave, the wave's creatures held
 *  back, so it strikes its tree and nothing else comes. */
async function openFortWarden() {
    const { night, keeper, siege } = await openFortFight();
    runStep(night, (step) =>
        expect(stepPine(step, keeper.player, PlaytestPineStep.Boss)).toBeNull(),
    );
    until(night, 8, () => !!findPineBoss(night.world));
    const boss = findPineBoss(night.world);
    if (!boss) throw new Error("The Warden never rose in the fort.");
    const authority = requireAuthority(night.world);
    setTrait(authority, siege, SiegeTrait, {
        stageEndAtSeconds: readGameSeconds(night.world),
    });
    tick(night);
    expect(siege.get(SiegeTrait)?.stage).toBe(SiegeStage.Wave);
    const deadlineAtSeconds = siege.get(PineEventTrait)?.deadlineAtSeconds ?? 0;
    setTrait(authority, siege, SiegeTrait, {
        spawnAtSeconds: deadlineAtSeconds,
    });
    setTrait(authority, siege, PineEventTrait, {
        spawnEndsAtSeconds: deadlineAtSeconds,
    });
    return { night, keeper, siege, boss };
}

function callTreeStrike(night: PineScene, siege: Entity) {
    if (!siege.has(PineBossPlanTrait)) throw new Error("No Warden plan.");
    setTrait(requireAuthority(night.world), siege, PineBossPlanTrait, {
        biteAtSeconds: readGameSeconds(night.world),
    });
}

it("raises a fallen defender on clear ground at the first fort gateway", async () => {
    const { night, keeper } = await openFortFight();
    const { character, player } = keeper;
    const authority = requireAuthority(night.world);
    setTrait(authority, character, RespawnTrait, { seconds: knockoutSeconds });
    addItem(authority, character, { item: Material.Sulfur, count: 12 });
    dealDamage(authority, character, { amount: 10_000 });
    tick(night);
    expect(character.has(DownedTrait)).toBe(true);
    writeCommand(authority, player, {
        command: deep.commands.giveUp,
        payload: {},
    });
    tick(night);
    expect(character.has(DownedTrait)).toBe(true);
    until(night, outsideRespawnSeconds + 1, () => !character.has(DownedTrait));
    const risen = findCharacter(night.world, player);
    if (!risen) throw new Error("No risen defender.");
    expect(countItem(risen, Material.Sulfur)).toBe(12);
    expect(risen.get(HealthTrait)?.current).toBeCloseTo(
        outsideRespawnHealth,
        0,
    );
    const at = feet(risen);
    const centre = floor(night, 0, 0);
    expect(at.distanceTo(centre)).toBeLessThan(0.15);
    expect(
        castRay(night.world, {
            from: centre.clone().add(new Vector3(0, 1.4, 0)),
            direction: floor(night, 0, 2).sub(centre),
            maxDistance: 2,
            ignore: [risen],
        }),
    ).toBeNull();
}, 90_000);

/** Tree strikes the Warden lands over `seconds`: each one moves its
 *  plan's next bite on. */
function countTreeStrikes(
    night: PineScene,
    siege: Entity,
    seconds: number,
    onTick?: () => void,
) {
    let strikes = 0;
    let due = siege.get(PineBossPlanTrait)?.biteAtSeconds ?? -1;
    for (
        let count = Math.ceil(seconds * readTickRate(night.world));
        count > 0;
        count--
    ) {
        onTick?.();
        tick(night);
        const next = siege.get(PineBossPlanTrait)?.biteAtSeconds ?? -1;
        if (due >= 0 && next > due) strikes++;
        due = next;
    }
    return strikes;
}

it("takes the full-size Warden to the tree from anywhere round the plaza, onto spots no solid of the yard runs through", async () => {
    const { night, siege, boss } = await openFortWarden();
    const authority = requireAuthority(night.world);
    const capsule = boss.get(CharacterCapsuleTrait);
    if (!capsule) throw new Error("The Warden has no movement capsule.");
    const { x, z } = gameValley.pine;
    //  The stairs' plaza edge is the narrowest the fort leaves the plaza.
    const { walk, stair } = pineFortDimensions;
    const narrowest =
        pineFortDimensions.wallDistance -
        (walk.inset + walk.depth + stair.width) -
        pineTrunk.solidRadius;
    expect(narrowest).toBeGreaterThan(2 * capsule.radius + 1);
    for (let index = 0; index < 8; index++) {
        const bearing = gate.roadBearing + (index * Math.PI) / 4 + 0.2;
        const away = pineTrunk.solidRadius + capsule.radius + 4;
        const from = new Vector3(
            x + away * Math.cos(bearing),
            0,
            z + away * Math.sin(bearing),
        );
        from.y = readGroundHeight(night.world, from.x, from.z);
        //  A swing under way lands where it began: let it end first.
        until(night, 5, () => !boss.has(PineBossAtTreeTrait));
        teleport(authority, boss, { position: from });
        tick(night);
        callTreeStrike(night, siege);
        const due = siege.get(PineBossPlanTrait)?.biteAtSeconds ?? 0;
        until(
            night,
            20,
            () => (siege.get(PineBossPlanTrait)?.biteAtSeconds ?? 0) > due,
        );
        const atTree = feet(boss);
        expect(Math.hypot(atTree.x - x, atTree.z - z)).toBeLessThan(
            pineTrunk.solidRadius + pineBossTree.strikeReach + 0.1,
        );
        //  Its body where it strikes, a hair inside its capsule and off the
        //  ground, meets nothing but bodies: no post, stair or prop.
        const met = overlapShape(night.world, {
            shape: capsuleShape({
                radius: capsule.radius - 0.1,
                height: capsule.height,
            }),
            position: {
                x: atTree.x,
                y: atTree.y + capsule.height / 2 + 0.3,
                z: atTree.z,
            },
        }).filter(({ entity }) => !entity.has(CharacterCapsuleTrait));
        expect(met.map(({ entity }) => entity.id())).toEqual([]);
    }
}, 180_000);

/** A defender who does their best to draw the Warden off: always just
 *  outside its slam, leading it out through the first gateway, kept
 *  alive. */
function kite(night: PineScene, boss: Entity, keeper: Entity) {
    const authority = requireAuthority(night.world);
    const at = feet(boss);
    const out = floor(night, 0, -30);
    const lure = at
        .clone()
        .addScaledVector(
            out.sub(at).setY(0).normalize(),
            pineBossBlow.reach + 1,
        );
    lure.y = readGroundHeight(night.world, lure.x, lure.z);
    teleport(authority, keeper, { position: lure });
    const health = keeper.get(HealthTrait);
    if (health && health.current < health.maximum)
        setTrait(authority, keeper, HealthTrait, {
            ...health,
            current: health.maximum,
        });
}

it("keeps the Warden on the tree while a defender tries to draw it away", async () => {
    const alone = await openFortWarden();
    const away = floor(alone.night, 0, -40);
    teleport(requireAuthority(alone.night.world), alone.keeper.character, {
        position: away,
    });
    const unhindered = countTreeStrikes(alone.night, alone.siege, 60);

    const { night, keeper, siege, boss } = await openFortWarden();
    const { x, z } = gameValley.pine;
    let farthest = 0;
    const kited = countTreeStrikes(night, siege, 60, () => {
        kite(night, boss, keeper.character);
        const at = feet(boss);
        farthest = Math.max(farthest, Math.hypot(at.x - x, at.z - z));
    });
    console.info(
        `Warden tree strikes in 60 s: ${unhindered} alone, ${kited} kited; farthest ${farthest.toFixed(1)} m from the trunk`,
    );
    expect(kited).toBeGreaterThanOrEqual(unhindered - 1);
    expect(farthest).toBeLessThan(pineBossHold.leash);
}, 240_000);

it("scatters strike embers on reachable plaza floor and lets a defender bank one from the deck", async () => {
    const { night, keeper, siege } = await openFortWarden();
    const authority = requireAuthority(night.world);
    const deckFoot = floor(night, pineFortStair.top.across, pineFortWalkMiddle);
    deckFoot.y = floor(night, 0, 0).y + pineFortDimensions.walk.height;
    const deckFloor = findNavMeshPoint(night.world, deckFoot, {
        maxDistance: 0.5,
    }).point;
    if (!deckFloor) throw new Error("The fort deck is not walkable.");
    teleport(authority, keeper.character, { position: deckFloor });
    callTreeStrike(night, siege);
    //  Its turn to the trunk and its wind-up, then the strike scatters a
    //  whole ember at the least.
    until(night, 10, () => night.world.query(drops).length >= 1);
    const scattered = night.world.query(drops);
    for (const ember of scattered) {
        const at = feet(ember);
        expect(at.y).toBeCloseTo(readGroundHeight(night.world, at.x, at.z), 3);
        const landing = findNavMeshPoint(night.world, at, {
            maxDistance: 0.5,
        }).point;
        expect(landing?.distanceTo(at)).toBeLessThan(0.25);
    }
    const ember = scattered[0];
    writeCommand(authority, keeper.player, {
        command: characters.commands.walk,
        entity: keeper.character,
        payload: { to: feet(ember) },
    });
    until(night, 12, () => !ember.isAlive());
    const beforeBank = siege.get(SiegeTrait)?.flame ?? 0;
    tick(night);
    expect(siege.get(SiegeTrait)?.flame).toBeGreaterThan(beforeBank);
    expect(feet(keeper.character).y).toBeCloseTo(
        readGroundHeight(
            night.world,
            feet(keeper.character).x,
            feet(keeper.character).z,
        ),
        1,
    );
}, 120_000);

it("drains nothing behind the fort but closes on its defender, stops a fired brand on the wall, and brands through a gateway", async () => {
    const { night, keeper, siege, boss } = await openFortWarden();
    const authority = requireAuthority(night.world);
    const anchor = readPineAnchor(night.world, readPost(night));
    setTrait(authority, boss, PineBossTrait, {
        kneelEndsAtSeconds: readGameSecondsAfter(night.world, 60),
    });
    //  Left of the gateway, where no stair stands before the walk.
    const across = -8;
    //  10 m past the ward, where the wall stands between it and the keeper.
    const ringRadius = pineWard.radius.start + 10;
    const atRing =
        pineFortDimensions.wallDistance -
        Math.sqrt(ringRadius ** 2 - across ** 2);
    runStep(night, (step) => {
        expect(
            spawnPlacedSiegeCreature(
                step,
                siege,
                anchor,
                { kind: ShadeKind.Caster },
                floor(night, across, atRing),
            ),
        ).toBe(SpawnCheck.Clear);
    });
    const thrower = night.world
        .query(SiegeShadeTrait)
        .find((entity) => entity !== boss);
    if (!thrower) throw new Error("No Pine thrower.");
    const check = {
        hostile: true,
        range: measureStrikeReach(ShadeKind.Caster),
        sight: true,
    };
    teleport(authority, keeper.character, {
        position: floor(night, across, 4.2),
    });
    expect(checkTarget(night.world, thrower, keeper.character, check)).toBe(
        Refusal.NoLineOfSight,
    );
    const flame = siege.get(SiegeTrait)?.flame ?? 0;
    const stood = floor(night, across, atRing);
    night.step(2);
    expect(siege.get(SiegeTrait)?.flame).toBe(flame);
    expect(thrower.get(ChaseTrait)?.target).toBe(keeper.character);
    expect(night.world.query(projectiles)).toHaveLength(0);
    //  Back where it stood, so the wall stands between them again.
    teleport(authority, thrower, { position: stood });

    teleport(authority, keeper.character, {
        position: floor(night, across, -2),
    });
    until(night, 6, () => night.world.query(projectiles).length > 0);
    const hp = keeper.character.get(HealthTrait)?.current;
    teleport(authority, keeper.character, {
        position: floor(night, across, 4.2),
    });
    const readImpact = () =>
        readHeldEvents(night.world, SpellLandedEvent, { entity: thrower }).find(
            ({ ability }) => ability === pineThrowerBrand.name,
        );
    until(night, 3, () => !!readImpact());
    const impact = readImpact();
    expect(impact?.isHit).toBe(false);
    expect(
        Math.abs(inwardOf(impact?.at ?? floor(night, across, 10))),
    ).toBeLessThan(0.8);
    expect(keeper.character.get(HealthTrait)?.current).toBe(hp);

    teleport(authority, thrower, { position: floor(night, 0, -8) });
    teleport(authority, keeper.character, { position: floor(night, 0, 3) });
    expect(
        checkTarget(night.world, thrower, keeper.character, check),
    ).toBeUndefined();
    until(night, 8, () => keeper.character.get(HealthTrait)?.current !== hp);
    expect(keeper.character.get(HealthTrait)?.current).toBe(
        (hp ?? 0) - blowDamage.thrower,
    );
}, 120_000);
