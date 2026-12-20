// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    box,
    createQuery,
    dealDamage,
    definePrefab,
    DownedTrait,
    findCharacter,
    HealthTrait,
    measureLength,
    requireAuthority,
    RespawningTrait,
    spawn,
    teleport,
    TransformTrait,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    runAuthoritativeSystemForTest,
    setTraitForTest,
} from "@spawnite/engine/testing";
import { getUpSeconds, reviveShare } from "../../src/deep/knockout";
import { readLanternLights } from "../../src/night/lanterns";
import {
    destroySiegeCreatures,
    endSiege,
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import { heldSettleSeconds, soloGetUp } from "../../src/night/table";
import { type NightScene } from "./scene";
import { openWardNight, tick } from "./wardNight";

//  The cases below lay solids and downed defenders round a level-1 home
//  placed for a 12 m light. They test the downs, which no light's size
//  changes, so the level-1 light stays 12 m here.
vi.mock("../../src/lantern/land", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/lantern/land")>()),
    firstLightRadius: 12,
}));

//  What a night's end does to a defender lying down in its arena: held,
//  lost or ended by its dawn, the defender stands up beside the night's
//  lantern at the get-up's health, so nobody waits out a knockout after
//  the night.

//  Four blocks that leave a hole from 7.8 to 8.7 m in x and -0.2 to 0.7 m
//  in z.
const holedCircle = [
    { x: -21.1, z: 0, width: 57.8, depth: 100 },
    { x: 29.35, z: 0, width: 41.3, depth: 100 },
    { x: 8.25, z: 25.35, width: 0.9, depth: 49.3 },
    { x: 8.25, z: -25.1, width: 0.9, depth: 49.8 },
].map(({ x, z, width, depth }, index) => ({
    prefab: definePrefab(`downsTestBlock${index}`, {
        collider: { shape: box({ size: [width, 12, depth] }) },
    }),
    at: { x, z },
}));

const sieges = createQuery(SiegeTrait);
const creatures = createQuery(SiegeShadeTrait, TransformTrait);

const readSiegeEntity = (night: NightScene) => {
    const siege = night.world.queryFirst(sieges);
    if (!siege) throw new Error("No siege.");
    return siege;
};

const characterOf = (night: NightScene, player: PlayerEntity) => {
    const character = findCharacter(night.world, player);
    if (!character) throw new Error("No character.");
    return character;
};

/** Steps in half seconds up to `seconds` until `isThere`. */
function stepUntil(night: NightScene, seconds: number, isThere: () => boolean) {
    for (let at = 0; at < seconds; at += 0.5) {
        if (isThere()) return;
        night.step(0.5);
    }
    throw new Error(`Not there in ${seconds} s.`);
}

/** Stands `entity` at `x`, `z` and steps a tick. */
function place(night: NightScene, entity: Entity, x: number, z: number) {
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => tick(night) },
        (step) => teleport(step, entity, { position: { x, y: 0, z } }),
    );
}

/** Downs `player`'s character where it stands and steps a tick. */
function down(night: NightScene, player: PlayerEntity) {
    dealDamage(requireAuthority(night.world), characterOf(night, player), {
        amount: 10_000,
    });
    tick(night);
}

/** Holds the night on its next step: its creatures gone and its last
 *  wave cleared. */
function holdNight(night: NightScene) {
    const siege = readSiegeEntity(night);
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => tick(night) },
        (authority) => destroySiegeCreatures(authority, siege),
    );
    setTraitForTest(siege, SiegeTrait, (record) => ({
        ...record,
        stage: SiegeStage.Wave,
        wave: record.waves,
        shadesLeft: 0,
        castersLeft: 0,
        breakersLeft: 0,
        runnersLeft: 0,
        bitersLeft: 0,
    }));
    tick(night);
    //  The night is held once the settle after its last wave runs, the
    //  downed still lying where they fell through it.
    night.step(heldSettleSeconds);
    tick(night);
}

/** Checks `character` stands beside the night's lantern at the get-up's
 *  health, with no knockout wait left. */
function expectUpAtLantern(night: NightScene, character: Entity) {
    expect(character.has(DownedTrait)).toBe(false);
    expect(character.has(RespawningTrait)).toBe(false);
    const health = character.get(HealthTrait);
    //  The light's heal comes back with the end, a tick of it here.
    expect(health?.current).toBeCloseTo(
        (health?.maximum ?? 0) * reviveShare,
        0,
    );
    const [lantern] = readLanternLights(night.world);
    const feet = character.get(TransformTrait)?.position;
    if (!feet) throw new Error("No feet.");
    expect(
        measureLength(feet.x - lantern.x, feet.z - lantern.z),
    ).toBeLessThanOrEqual(3);
}

describe("a defender down at a night's end", () => {
    it("stands up beside the lantern at the get-up's health when a solo's second down loses the night", async () => {
        const { night, players } = await openWardNight(1);
        const [solo] = players;
        stepUntil(night, 30, () => night.world.query(creatures).length > 0);
        place(night, characterOf(night, solo), 8, 0);
        down(night, solo);
        stepUntil(
            night,
            soloGetUp.seconds + 2,
            () => !characterOf(night, solo).has(DownedTrait),
        );
        //  Past the get-up's grace, which no hit meets.
        night.step(getUpSeconds + soloGetUp.graceAfterClipSeconds);
        place(night, characterOf(night, solo), 8, 0);
        down(night, solo);
        //  Up in the step that loses the night, so no ring or stall in the
        //  next one can take the night away first.
        const siege = readSiegeEntity(night);
        for (let at = 0; at < 4; at++) {
            if (siege.get(SiegeTrait)?.stage === SiegeStage.Lost) break;
            tick(night);
        }
        expect(siege.get(SiegeTrait)?.stage).toBe(SiegeStage.Lost);
        expectUpAtLantern(night, characterOf(night, solo));
    }, 60_000);

    it("gets a defender up where they lay when no ground at the lantern is clear", async () => {
        const { night, players } = await openWardNight(2);
        const [first] = players;
        const character = characterOf(night, first);
        stepUntil(night, 30, () => night.world.query(creatures).length > 0);
        place(night, character, 8.25, 0.25);
        down(night, first);
        //  Solid over the whole circle but a hole 0.9 m wide round them,
        //  between the landing lattice's points 0.5 m apart.
        for (const { prefab, at } of holedCircle)
            spawn(requireAuthority(night.world), prefab, {
                position: [at.x, 5, at.z],
            });
        tick(night);
        const lay = character.get(TransformTrait)?.position.clone();
        const siege = readSiegeEntity(night);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => endSiege(step, siege, SiegeStage.Retreat),
        );
        tick(night);
        expect(character.has(DownedTrait)).toBe(false);
        expect(character.get(HealthTrait)?.current).toBeGreaterThan(0);
        const feet = character.get(TransformTrait)?.position;
        if (!lay || !feet) throw new Error("No feet.");
        expect(measureLength(lay.x - 8.25, lay.z - 0.25)).toBeLessThan(0.1);
        expect(measureLength(feet.x - lay.x, feet.z - lay.z)).toBeLessThan(
            0.05,
        );
    }, 60_000);

    it("stands a group's downed defender up beside the lantern at the get-up's health when the night is held", async () => {
        const { night, players } = await openWardNight(2);
        const [first, second] = players;
        stepUntil(night, 30, () => night.world.query(creatures).length > 0);
        place(night, characterOf(night, first), 8, 0);
        down(night, first);
        expect(characterOf(night, first).has(DownedTrait)).toBe(true);
        holdNight(night);
        expect(readSiegeEntity(night).get(SiegeTrait)?.stage).toBe(
            SiegeStage.Held,
        );
        tick(night);
        expectUpAtLantern(night, characterOf(night, first));
        //  The one standing is left where it stood.
        expect(characterOf(night, second).has(DownedTrait)).toBe(false);
    }, 60_000);

    it("stands a downed defender up beside the lantern when a retreat ends the night unfinished", async () => {
        const { night, players } = await openWardNight(2);
        const [first] = players;
        stepUntil(night, 30, () => night.world.query(creatures).length > 0);
        place(night, characterOf(night, first), 8, 0);
        down(night, first);
        const siege = readSiegeEntity(night);
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) => endSiege(step, siege, SiegeStage.Retreat),
        );
        tick(night);
        expectUpAtLantern(night, characterOf(night, first));
    }, 60_000);
});
