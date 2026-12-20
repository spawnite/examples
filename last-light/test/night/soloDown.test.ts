// @vitest-environment node
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
    ChaseTrait,
    CommandStatus,
    createQuery,
    dealDamage,
    DownedTrait,
    findCharacter,
    findCommandResult,
    HealthTrait,
    readGameSeconds,
    readTickRate,
    requireAuthority,
    teleport,
    TransformTrait,
    writeCommand,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { weapons } from "@spawnite/engine/weapons";
import {
    runAuthoritativeSystemForTest,
    setTraitForTest,
} from "@spawnite/engine/testing";
import { deep } from "../../src/deep/deep.plugin";
import { CommonHuntTrait } from "../../src/night/beat";
import { getUpSeconds } from "../../src/deep/knockout";
import {
    BiteKind,
    destroySiegeCreatures,
    readBaseFlame,
    SiegeLoss,
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import { heldSettleSeconds, soloGetUp } from "../../src/night/table";
import { WeaponId } from "../../src/weapons/arms";
import { MagazineTrait, readLoaded } from "../../src/weapons/rules";
import { BoostStep, readBoostScale } from "../../src/night/boost";
import { loadEmptyGun, selectGun } from "../weapons/inHand";
import { type NightScene } from "./scene";
import { openWardNight, tick } from "./wardNight";

//  A solo defender's down on a home night, in the room: while they wait
//  for the night's one get-up, the flame loses 2% of its base each 1.8 s,
//  and after it no hit lands on their health through the get-up's clip
//  and 1.5 s past it, until a round leaves their gun. A group's downs
//  take neither.

const sieges = createQuery(SiegeTrait);
const creatures = createQuery(SiegeShadeTrait, TransformTrait);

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
const characterOf = (night: NightScene, player: PlayerEntity) => {
    const character = findCharacter(night.world, player);
    if (!character) throw new Error("No character.");
    return character;
};
const healthOf = (character: Entity) =>
    character.get(HealthTrait)?.current ?? 0;

/** Steps a tick with every creature of the night taken away first, so
 *  only the downs' own rules move the flame and the health. */
function quietTick(night: NightScene) {
    const siege = night.world.queryFirst(sieges);
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => tick(night) },
        (step) => {
            if (siege) destroySiegeCreatures(step, siege);
        },
    );
}

/** Quiet ticks for `seconds`. */
function quietStep(night: NightScene, seconds: number) {
    const ticks = Math.round(seconds * readTickRate(night.world));
    for (let at = 0; at < ticks; at++) quietTick(night);
}

/** Opens a solo or group night stepped to its first creature. */
async function openFought(defenders: number) {
    const opened = await openWardNight(defenders);
    const { night } = opened;
    for (let at = 0; at < 60; at++) {
        if (night.world.query(creatures).length > 0) break;
        night.step(0.5);
    }
    if (night.world.query(creatures).length === 0)
        throw new Error("No creature came.");
    return opened;
}

/** Downs `player`'s character where it stands, with no creature near,
 *  and steps quiet ticks until the downs have seen it: the down lands
 *  after the downs' step of the tick that dealt it. */
function down(night: NightScene, player: PlayerEntity) {
    dealDamage(requireAuthority(night.world), characterOf(night, player), {
        amount: 10_000,
    });
    quietTick(night);
    quietTick(night);
}

/** Quiet ticks, at most four, until the night is lost. */
function tickToLoss(night: NightScene) {
    for (let at = 0; at < 4; at++) {
        if (readSiege(night).stage === SiegeStage.Lost) return;
        quietTick(night);
    }
}

/** A hit of `amount` on `character` with nobody behind it. */
function hit(night: NightScene, character: Entity, amount = 10) {
    dealDamage(requireAuthority(night.world), character, { amount });
}

/** Quiet ticks until `player` stands, within the get-up's wait and a
 *  second; answers the ticks it took. */
function waitForGetUp(night: NightScene, player: PlayerEntity) {
    const rate = readTickRate(night.world);
    for (let ticks = 1; ticks <= (soloGetUp.seconds + 1) * rate; ticks++) {
        quietTick(night);
        if (!characterOf(night, player).has(DownedTrait)) return ticks;
    }
    throw new Error("The solo never got up.");
}

/** Clears the night's wave, not its last, so it ends on the next step. */
function endWave(night: NightScene) {
    setTraitForTest(readSiegeEntity(night), SiegeTrait, (record) => ({
        ...record,
        stage: SiegeStage.Wave,
        shadesLeft: 0,
        castersLeft: 0,
        breakersLeft: 0,
        runnersLeft: 0,
        bitersLeft: 0,
    }));
    quietTick(night);
}

/** Gives `player` the revolver in hand, drawn and loaded. */
function arm(night: NightScene, player: PlayerEntity) {
    const character = characterOf(night, player);
    addItem(requireAuthority(night.world), character, {
        item: WeaponId.Revolver,
        count: 1,
    });
    quietTick(night);
    selectGun(night.world, { player, character }, WeaponId.Revolver);
    quietStep(night, 1.5);
}

/** Fires the revolver once from `player`, as the page sends it, and steps a
 *  quiet tick; answers the command's status. */
function fire(night: NightScene, player: PlayerEntity) {
    const character = characterOf(night, player);
    const id = writeCommand(requireAuthority(night.world), player, {
        command: weapons.commands.fire,
        payload: {
            weapon: WeaponId.Revolver,
            from: new Vector3(0, 1.4, -0.3),
            toward: new Vector3(0, 1, 0),
            throughCrosshair: false,
            resolved: true,
        },
        entity: character,
    });
    quietTick(night);
    return findCommandResult(night.world, player, id)?.status;
}

describe("the flame while a solo defender waits for the get-up", () => {
    it("loses 2% of its base each 1.8 s down, and nothing once they stand", async () => {
        const { night, players } = await openFought(1);
        const [solo] = players;
        const rate = readTickRate(night.world);
        down(night, solo);
        const base = readBaseFlame(readSiege(night));
        const pulse = soloGetUp.drainShare * base;
        const before = readSiege(night).flame;
        const ticks = waitForGetUp(night, solo);
        expect(ticks).toBeGreaterThanOrEqual(soloGetUp.seconds * rate - 1);
        //  Two pulses in the 5 s wait, at 1.8 and 3.6 s.
        expect(before - readSiege(night).flame).toBeCloseTo(2 * pulse, 6);
        const stood = readSiege(night).flame;
        quietStep(night, 3);
        expect(readSiege(night).flame).toBe(stood);
    }, 60_000);

    it("takes the same points a pulse on a boosted flame", async () => {
        const { night, players } = await openFought(1);
        const [solo] = players;
        const base = readBaseFlame(readSiege(night));
        const scale = readBoostScale(BoostStep.Flame).flame;
        expect(scale).toBeGreaterThan(1);
        setTraitForTest(readSiegeEntity(night), SiegeTrait, (record) => ({
            ...record,
            boost: BoostStep.Flame,
            fullFlame: record.fullFlame * scale,
            flame: record.flame * scale,
        }));
        expect(readBaseFlame(readSiege(night))).toBeCloseTo(base, 6);
        down(night, solo);
        const before = readSiege(night).flame;
        waitForGetUp(night, solo);
        expect(before - readSiege(night).flame).toBeCloseTo(
            2 * soloGetUp.drainShare * base,
            6,
        );
    }, 60_000);

    it("takes each pulse on the tick its 1.8 s come round", async () => {
        const { night, players } = await openFought(1);
        const [solo] = players;
        const rate = readTickRate(night.world);
        down(night, solo);
        const pulse = soloGetUp.drainShare * readBaseFlame(readSiege(night));
        const dropTicks: number[] = [];
        let last = readSiege(night).flame;
        for (
            let ticks = 1;
            characterOf(night, solo).has(DownedTrait);
            ticks++
        ) {
            quietTick(night);
            const flame = readSiege(night).flame;
            if (flame < last) {
                expect(last - flame).toBeCloseTo(pulse, 6);
                dropTicks.push(ticks);
            }
            last = flame;
            if (ticks > 10 * rate) throw new Error("Never stood.");
        }
        //  The downs saw the down within the helper's two ticks, so the
        //  first pulse is 1.8 s on, a tick late at most, and the next 1.8 s
        //  after it to the tick.
        const every = Math.round(soloGetUp.drainEverySeconds * rate);
        expect(dropTicks).toHaveLength(2);
        expect(dropTicks[0]).toBeGreaterThanOrEqual(every - 1);
        expect(dropTicks[0]).toBeLessThanOrEqual(every);
        expect(dropTicks[1] - dropTicks[0]).toBe(every);
    }, 60_000);

    it("puts the flame out through the night's loss to the flame, and takes no pulse after", async () => {
        const { night, players } = await openFought(1);
        const [solo] = players;
        down(night, solo);
        const pulse = soloGetUp.drainShare * readBaseFlame(readSiege(night));
        setTraitForTest(readSiegeEntity(night), SiegeTrait, (record) => ({
            ...record,
            flame: pulse / 2,
        }));
        const siege = readSiegeEntity(night);
        quietStep(night, soloGetUp.drainEverySeconds + 0.1);
        expect(readSiege(night).stage).toBe(SiegeStage.Lost);
        expect(readSiege(night).lostTo).toBe(SiegeLoss.Flame);
        expect(readSiege(night).flame).toBe(0);
        //  Up in the step that lost it, at the lantern.
        expect(characterOf(night, solo).has(DownedTrait)).toBe(false);
        quietStep(night, soloGetUp.seconds);
        //  Settled with its flame out, gone or still out.
        expect(siege.get(SiegeTrait)?.flame ?? 0).toBe(0);
    }, 60_000);

    it("stops at a wave's end, which stands the solo up and keeps the get-up for a later down", async () => {
        const { night, players } = await openFought(1);
        const [solo] = players;
        down(night, solo);
        const pulse = soloGetUp.drainShare * readBaseFlame(readSiege(night));
        const before = readSiege(night).flame;
        quietStep(night, soloGetUp.drainEverySeconds + 0.5);
        expect(before - readSiege(night).flame).toBeCloseTo(pulse, 6);
        endWave(night);
        expect(readSiege(night).stage).toBe(SiegeStage.Gap);
        expect(characterOf(night, solo).has(DownedTrait)).toBe(false);
        expect(readSiege(night).isGetUpSpent).toBe(false);
        const atGap = readSiege(night).flame;
        night.step(2);
        expect(readSiege(night).flame).toBe(atGap);
        //  The next wave's down drains again and gets the night's get-up.
        for (let at = 0; at < 120; at++) {
            if (readSiege(night).stage === SiegeStage.Wave) break;
            night.step(0.5);
        }
        expect(readSiege(night).stage).toBe(SiegeStage.Wave);
        down(night, solo);
        const again = readSiege(night).flame;
        waitForGetUp(night, solo);
        expect(again - readSiege(night).flame).toBeCloseTo(2 * pulse, 6);
        expect(readSiege(night).isGetUpSpent).toBe(true);
    }, 90_000);

    it("takes nothing on a down after the get-up is spent, which loses the night to the downs", async () => {
        const { night, players } = await openFought(1);
        const [solo] = players;
        down(night, solo);
        waitForGetUp(night, solo);
        quietStep(night, getUpSeconds + soloGetUp.graceAfterClipSeconds + 0.5);
        const before = readSiege(night).flame;
        down(night, solo);
        tickToLoss(night);
        expect(readSiege(night).stage).toBe(SiegeStage.Lost);
        expect(readSiege(night).lostTo).toBe(SiegeLoss.Downs);
        expect(readSiege(night).flame).toBe(before);
    }, 60_000);

    it("takes nothing through the settle after the last wave, and the night is held", async () => {
        const { night, players } = await openFought(1);
        const [solo] = players;
        setTraitForTest(readSiegeEntity(night), SiegeTrait, (record) => ({
            ...record,
            wave: record.waves,
        }));
        down(night, solo);
        const before = readSiege(night).flame;
        setTraitForTest(readSiegeEntity(night), SiegeTrait, (record) => ({
            ...record,
            stage: SiegeStage.Wave,
            shadesLeft: 0,
            castersLeft: 0,
            breakersLeft: 0,
            runnersLeft: 0,
            bitersLeft: 0,
        }));
        quietTick(night);
        expect(readSiege(night).stage).toBe(SiegeStage.Gap);
        quietStep(night, heldSettleSeconds + 0.5);
        expect(readSiege(night).stage).toBe(SiegeStage.Held);
        expect(readSiege(night).flame).toBe(before);
    }, 60_000);

    it("takes nothing while a group's defender is down", async () => {
        const { night, players } = await openFought(2);
        down(night, players[0]);
        const before = readSiege(night).flame;
        quietStep(night, soloGetUp.seconds - 0.5);
        expect(characterOf(night, players[0]).has(DownedTrait)).toBe(true);
        expect(readSiege(night).flame).toBe(before);
    }, 60_000);
});

describe("the hunters while a solo defender waits for the get-up", () => {
    it("strike nothing, the lantern included, and hold round the downed defender", async () => {
        const { night, players } = await openFought(1);
        const [solo] = players;
        const character = characterOf(night, solo);
        dealDamage(requireAuthority(night.world), character, {
            amount: 10_000,
        });
        tick(night);
        tick(night);
        const hunterBites = () =>
            readSiege(night).bites[BiteKind.Hunter]?.count ?? 0;
        const bitten = hunterBites();
        let isHeld = false;
        const rate = readTickRate(night.world);
        for (let at = 0; at < (soloGetUp.seconds - 0.5) * rate; at++) {
            tick(night);
            isHeld ||= night.world
                .query(creatures)
                .some((each) => each.get(ChaseTrait)?.target === character);
        }
        expect(character.has(DownedTrait)).toBe(true);
        expect(hunterBites()).toBe(bitten);
        expect(isHeld).toBe(true);
    }, 60_000);
});

describe("a solo defender's grace after the get-up", () => {
    it("keeps every hit off their health through the clip and 1.5 s past it, then lets them land", async () => {
        const { night, players } = await openFought(1);
        const [solo] = players;
        const rate = readTickRate(night.world);
        down(night, solo);
        waitForGetUp(night, solo);
        const character = characterOf(night, solo);
        const stood = healthOf(character);
        const graceTicks = Math.round(
            (getUpSeconds + soloGetUp.graceAfterClipSeconds) * rate,
        );
        //  A tick short of its end: still refused.
        quietStep(night, (graceTicks - 2) / rate);
        hit(night, character);
        expect(healthOf(character)).toBe(stood);
        quietStep(night, 3 / rate);
        hit(night, character);
        expect(healthOf(character)).toBe(stood - 10);
    }, 60_000);

    it("ends on a round leaving the gun, and not on a dry fire or a reload", async () => {
        const { night, players } = await openFought(1);
        const [solo] = players;
        arm(night, solo);
        down(night, solo);
        waitForGetUp(night, solo);
        const character = characterOf(night, solo);
        quietStep(night, getUpSeconds);
        const stood = healthOf(character);
        //  An empty gun's pull spends nothing, and the grace holds.
        const loaded = readLoaded(character, WeaponId.Revolver);
        expect(loaded).toBeGreaterThan(0);
        setTraitForTest(character, MagazineTrait, (record) => ({
            ...record,
            loaded: { ...record.loaded, [WeaponId.Revolver]: 0 },
        }));
        expect(fire(night, solo)).toBe(CommandStatus.Refused);
        hit(night, character);
        expect(healthOf(character)).toBe(stood);
        //  A reload's rounds go in, and the grace holds.
        expect(
            loadEmptyGun(
                night.world,
                { player: solo, character },
                WeaponId.Revolver,
            ),
        ).toBe(true);
        quietTick(night);
        expect(readLoaded(character, WeaponId.Revolver)).toBe(loaded);
        hit(night, character);
        expect(healthOf(character)).toBe(stood);
        expect(fire(night, solo)).toBe(CommandStatus.Accepted);
        //  The hit the step after the shot lands.
        hit(night, character);
        expect(healthOf(character)).toBe(stood - 10);
    }, 60_000);

    it("lets the creatures keep the defender as their target, whose bites take nothing", async () => {
        const { night, players } = await openFought(1);
        const [solo] = players;
        const character = characterOf(night, solo);
        dealDamage(requireAuthority(night.world), character, {
            amount: 10_000,
        });
        //  The wave's creatures keep coming through the down and after.
        for (let at = 0; character.has(DownedTrait) || at < 2; at++) {
            tick(night);
            if (at > 10 * readTickRate(night.world))
                throw new Error("The solo never got up.");
        }
        const stood = healthOf(character);
        const start = readGameSeconds(night.world);
        let isHunted = false;
        while (
            readGameSeconds(night.world) - start <
            getUpSeconds + soloGetUp.graceAfterClipSeconds - 0.2
        ) {
            tick(night);
            isHunted ||= night.world
                .query(creatures)
                .some(
                    (each) =>
                        each.get(ChaseTrait)?.target === character ||
                        each.get(CommonHuntTrait)?.quarry === character,
                );
        }
        expect(isHunted).toBe(true);
        expect(healthOf(character)).toBe(stood);
    }, 60_000);

    it("gives none to a group's defender a wave's end stands, nor to a solo's stand at a wave's end", async () => {
        for (const defenders of [1, 2]) {
            const { night, players } = await openFought(defenders);
            const [first] = players;
            down(night, first);
            endWave(night);
            const character = characterOf(night, first);
            expect(character.has(DownedTrait)).toBe(false);
            const stood = healthOf(character);
            hit(night, character);
            expect(healthOf(character)).toBe(stood - 10);
        }
    }, 90_000);

    it("gives none to a group's defender a teammate's touch gets up", async () => {
        const { night, players } = await openFought(2);
        const [first, second] = players;
        down(night, first);
        const feet = characterOf(night, first).get(TransformTrait)?.position;
        if (!feet) throw new Error("No feet.");
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => tick(night) },
            (step) =>
                teleport(step, characterOf(night, second), {
                    position: { x: feet.x + 1, y: feet.y, z: feet.z },
                }),
        );
        const id = writeCommand(requireAuthority(night.world), second, {
            command: deep.commands.revive,
            payload: {},
        });
        for (let at = 0; at < 10; at++) {
            if (!characterOf(night, first).has(DownedTrait)) break;
            quietStep(night, 0.5);
        }
        expect(findCommandResult(night.world, second, id)).toMatchObject({
            status: CommandStatus.Accepted,
        });
        const character = characterOf(night, first);
        expect(character.has(DownedTrait)).toBe(false);
        const stood = healthOf(character);
        hit(night, character);
        expect(healthOf(character)).toBe(stood - 10);
    }, 60_000);
});
