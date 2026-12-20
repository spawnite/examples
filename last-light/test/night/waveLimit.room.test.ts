// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import {
    createQuery,
    dealDamage,
    HealthTrait,
    readGameSeconds,
    requireAuthority,
    type Entity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    runAuthoritativeSystemForTest,
    setTraitForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { setNightKnobs } from "../../src/night/knobs";
import { waveLimit } from "../../src/night/table";
import {
    SiegeLoss,
    SiegeShadeTrait,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import { openNight, stepPastReady, type NightScene } from "./scene";
import { writeStart } from "./startNight";
import { showWaveTimer } from "../../src/devtools/night";
import { PlaytestRefusal } from "../../src/devtools/playtest";

//  A home wave's time limit on the room: set as the wave opens, on the
//  game's clock, gone between waves, and a loss at its end unless the
//  wave's last creature is already down.

const nightStart = cycleSeconds - nightSeconds;
const sieges = createQuery(SiegeTrait);

/** A solo home night of level 5 at the lantern by the origin, in its
 *  first wave, with the knobs' `isWaveLimit` as asked. */
async function openWave(isWaveLimit = true) {
    const night = await openNight({ second: nightStart + 1, level: 4 });
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => night.step(1 / 60) },
        (step) => setNightKnobs(step, { isWaveLimit }),
    );
    const ada = addPlayer(night.world, {
        name: "ada",
        account: "ada",
        controlled: spawnBareCharacter(night.world, {
            position: new Vector3(2, 0, 0),
            facing: 0,
            health: HealthTrait.schema,
        }),
    });
    writeStart(night.world, ada);
    night.step(1 / 60);
    const siege = night.world.queryFirst(sieges);
    if (!siege) throw new Error("No home night.");
    stepPastReady(night);
    return { night, siege };
}

/** Every creature of `siege`'s wave already released, so only those
 *  standing are left. */
function releaseAll(siege: Entity) {
    setTraitForTest(siege, SiegeTrait, {
        shadesLeft: 0,
        runnersLeft: 0,
        bitersLeft: 0,
        castersLeft: 0,
        breakersLeft: 0,
    });
}

/** The creatures of `siege` standing in the world. */
function creaturesOf(night: NightScene, siege: Entity) {
    return night.world
        .query(SiegeShadeTrait)
        .filter((creature) => creature.get(SiegeShadeTrait)?.siege === siege);
}

/** Steps `night` a few seconds, until `siege` leaves its wave. */
function stepUntilEnded(night: NightScene, siege: Entity) {
    for (let tick = 0; tick < 120; tick++) {
        if (siege.get(SiegeTrait)?.stage !== SiegeStage.Wave) return;
        night.step(1 / 20);
    }
}

/** Brings the wave's limit to now, as its clock reaching it would. */
function endLimitNow(night: NightScene, siege: Entity) {
    setTraitForTest(siege, SiegeTrait, {
        waveEndsAtSeconds: readGameSeconds(night.world),
    });
    night.step(1 / 60);
}

describe("a home wave's time limit on the room", () => {
    it("sets the wave's limit on the game's clock as it opens", async () => {
        const { night, siege } = await openWave();
        const record = siege.get(SiegeTrait);
        expect(record?.stage).toBe(SiegeStage.Wave);
        //  The night to level 5's first wave streams 12 s past its
        //  opening, so it hides 240 s and shows 120, from the step that
        //  opened it, a second back.
        const left =
            (record?.waveEndsAtSeconds ?? 0) - readGameSeconds(night.world);
        expect(left).toBeGreaterThan(358);
        expect(left).toBeLessThanOrEqual(360);
    });

    it("sets no limit where the knobs turn it off", async () => {
        const { siege } = await openWave(false);
        expect(siege.get(SiegeTrait)).toMatchObject({
            stage: SiegeStage.Wave,
            waveEndsAtSeconds: -1,
        });
    });

    it("loses the night at the limit with the wave not cleared", async () => {
        const { night, siege } = await openWave();
        endLimitNow(night, siege);
        //  The loss waits out its grace past 0:00.
        expect(siege.get(SiegeTrait)?.stage).toBe(SiegeStage.Wave);
        night.step(waveLimit.graceSeconds);
        expect(siege.get(SiegeTrait)).toMatchObject({
            stage: SiegeStage.Lost,
            lostTo: SiegeLoss.Time,
            waveEndsAtSeconds: -1,
        });
    });

    it("brings the limit to 125 s from now for the Play tools, even where the knobs turn it off, and refuses outside a wave", async () => {
        const { night, siege } = await openWave(false);
        const answer = runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 60) },
            (step) => showWaveTimer(step, siege),
        );
        expect(answer).toBeNull();
        const left =
            (siege.get(SiegeTrait)?.waveEndsAtSeconds ?? 0) -
            readGameSeconds(night.world);
        expect(left).toBeGreaterThan(123);
        expect(left).toBeLessThanOrEqual(125);
        setTraitForTest(siege, SiegeTrait, { stage: SiegeStage.Held });
        expect(
            runAuthoritativeSystemForTest(
                { world: night.world, step: () => night.step(1 / 60) },
                (step) => showWaveTimer(step, siege),
            ),
        ).toBe(PlaytestRefusal.NoWave);
    });

    it("clears a wave whose last creature a hit kills on the limit's tick, as a shot's damage lands after the night's rules", async () => {
        const { night, siege } = await openWave();
        const authority = requireAuthority(night.world);
        releaseAll(siege);
        endLimitNow(night, siege);
        expect(siege.get(SiegeTrait)?.stage).toBe(SiegeStage.Wave);
        for (const creature of creaturesOf(night, siege))
            dealDamage(authority, creature, { amount: 100_000 });
        stepUntilEnded(night, siege);
        expect(siege.get(SiegeTrait)).toMatchObject({
            stage: SiegeStage.Gap,
            lostTo: SiegeLoss.None,
        });
    });

    it("loses a wave whose hit on the limit's tick leaves a creature standing", async () => {
        const { night, siege } = await openWave();
        const authority = requireAuthority(night.world);
        releaseAll(siege);
        endLimitNow(night, siege);
        const [first] = creaturesOf(night, siege);
        if (!first) throw new Error("No creature stands.");
        dealDamage(authority, first, { amount: 1 });
        stepUntilEnded(night, siege);
        expect(siege.get(SiegeTrait)).toMatchObject({
            stage: SiegeStage.Lost,
            lostTo: SiegeLoss.Time,
        });
    });

    it("clears a wave whose last creature fell on the limit's tick, its body still falling", async () => {
        const { night, siege } = await openWave();
        const authority = requireAuthority(night.world);
        setTraitForTest(siege, SiegeTrait, {
            shadesLeft: 0,
            runnersLeft: 0,
            bitersLeft: 0,
            castersLeft: 0,
            breakersLeft: 0,
        });
        for (const creature of night.world.query(SiegeShadeTrait))
            if (creature.get(SiegeShadeTrait)?.siege === siege)
                dealDamage(authority, creature, { amount: 100_000 });
        endLimitNow(night, siege);
        expect(siege.get(SiegeTrait)?.stage).not.toBe(SiegeStage.Lost);
        for (let tick = 0; tick < 120; tick++) {
            if (siege.get(SiegeTrait)?.stage === SiegeStage.Gap) break;
            night.step(1 / 20);
        }
        expect(siege.get(SiegeTrait)).toMatchObject({
            stage: SiegeStage.Gap,
            waveEndsAtSeconds: -1,
            lostTo: SiegeLoss.None,
        });
    });
});
