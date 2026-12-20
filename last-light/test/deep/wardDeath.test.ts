// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    createQuery,
    dealDamage,
    DevWorldTrait,
    DownedTrait,
    findCharacter,
    HealthTrait,
    readGameSecondsAfter,
    readTickRate,
    requireAuthority,
    RespawningTrait,
    RespawnTrait,
    setTrait,
    teleport,
    TransformTrait,
    writeCommand,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    readWritableWorld,
    runAuthoritativeSystemForTest,
    setTraitForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { deep } from "../../src/deep/deep.plugin";
import { knockoutSeconds } from "../../src/deep/knockout";
import { WardDeathTrait } from "../../src/deep/wardDeath";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { readLanternLights } from "../../src/night/lanterns";
import { night as nightPlugin } from "../../src/night/night.plugin";
import {
    SiegeRosterTrait,
    SiegeStage,
    SiegeTrait,
} from "../../src/night/siege";
import { bellLeadSeconds, soloGetUp } from "../../src/night/table";
import { reviveShare } from "../../src/deep/knockout";
import { openNight, stepPastReady, type NightScene } from "../night/scene";
import { writeStart } from "../night/startNight";
import { seeNightCard } from "../night/wardNight";

//  A down on one's own home night: no give-up and no bleed-out while the
//  night is fought, a solo's one get-up in the arena, and a revive counted
//  as the reviver's activity. The Pine's fall keeps its stand in the ward
//  (test/pine/death.test.ts).

vi.mock("../../src/lantern/valley", async (importOriginal) => {
    const valley =
        await importOriginal<typeof import("../../src/lantern/valley")>();
    return {
        ...valley,
        forestEdgeValley: { ...valley.forestEdgeValley, pine: { x: 0, z: 0 } },
    };
});

const nightStart = cycleSeconds - nightSeconds;
const sieges = createQuery(SiegeTrait);
const tick = (night: NightScene) => night.step(1 / readTickRate(night.world));

/** A ward night rung by one defender at the post and stepped to its
 *  first wave, or left in its bell's lead where `isInLead`. */
async function openDefended(
    lendsReads = false,
    isInLead = false,
    helpers: readonly string[] = [],
) {
    const night = await openNight({ second: nightStart + 1 });
    //  A development room's switch: its entity reads are lent, so a read
    //  after its trait's clear throws here as it does there. Only where a
    //  case needs it, since it slows the step about threefold.
    if (lendsReads) readWritableWorld(night.world).add(DevWorldTrait);
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(2, 0, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    //  The game's knockout wait, as its scene's spawn gives it.
    setTrait(requireAuthority(night.world), character, RespawnTrait, {
        seconds: knockoutSeconds,
    });
    const ada = addPlayer(night.world, {
        name: "ada",
        account: "ada",
        controlled: character,
    });
    //  Each helper on the opened night's card before the ring.
    const joined = helpers.map((name, index) => joinAt(night, name, 3 + index));
    if (joined.length > 0) {
        const [lantern] = readLanternLights(night.world);
        writeCommand(requireAuthority(night.world), ada, {
            command: nightPlugin.commands.openNight,
            payload: { lantern: lantern.entity, isOpen: true },
        });
        tick(night);
        for (const helper of joined) {
            writeCommand(requireAuthority(night.world), helper, {
                command: nightPlugin.commands.enrol,
                payload: {},
            });
            tick(night);
        }
    }
    //  A case in the lead reads the bell's own lead, past the first night's card.
    if (isInLead) seeNightCard([ada], night.world);
    writeStart(night.world, ada);
    tick(night);
    if (!isInLead) stepPastReady(night);
    return { night, ada, helpers: joined };
}

/** A second player joined at `x`, 0. */
function joinAt(night: NightScene, name: string, x: number) {
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(x, 0, 0),
        facing: 0,
        health: HealthTrait.schema,
    });
    return addPlayer(night.world, {
        name,
        account: name,
        controlled: character,
    });
}

/** Stands `player`'s character at `x`, 0. */
function moveTo(night: NightScene, player: PlayerEntity, x: number) {
    const character = findCharacter(night.world, player);
    if (!character) throw new Error("No character.");
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => tick(night) },
        (step) => teleport(step, character, { position: { x, y: 0, z: 0 } }),
    );
    tick(night);
}

/** Stands `player`'s character at `x`, 0 and knocks it out there. */
function knockOutAt(night: NightScene, player: PlayerEntity, x: number) {
    const character = findCharacter(night.world, player);
    if (!character) throw new Error("No character.");
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => tick(night) },
        (step) => teleport(step, character, { position: { x, y: 0, z: 0 } }),
    );
    tick(night);
    dealDamage(requireAuthority(night.world), character, { amount: 10_000 });
    night.step(0.5);
    expect(character.has(DownedTrait)).toBe(true);
    return character;
}

function giveUp(night: NightScene, player: PlayerEntity) {
    writeCommand(requireAuthority(night.world), player, {
        command: deep.commands.giveUp,
        payload: {},
    });
    tick(night);
}

/** Steps tick by tick, at most `seconds`, until `character` stands. */
function standUp(night: NightScene, character: Entity, seconds: number) {
    const ticks = Math.ceil(seconds * readTickRate(night.world));
    for (let index = 0; index < ticks; index++) {
        if (!character.has(DownedTrait)) return;
        tick(night);
    }
    expect(character.has(DownedTrait)).toBe(false);
}

const rim = (night: NightScene) => readLanternLights(night.world)[0].radius;

describe("a down on a home night", () => {
    it("refuses a give-up while the night is fought, and the solo's get-up stands them in the arena at half health", async () => {
        const { night, ada } = await openDefended(true);
        const character = knockOutAt(night, ada, rim(night) + 10);
        giveUp(night, ada);
        expect(character.has(DownedTrait)).toBe(true);
        expect(character.has(WardDeathTrait)).toBe(false);
        standUp(night, character, soloGetUp.seconds + 0.5);
        const position = character.get(TransformTrait)?.position;
        expect(position && Math.hypot(position.x, position.z)).toBeGreaterThan(
            rim(night) + 9,
        );
        expect(character.get(HealthTrait)?.current).toBeGreaterThanOrEqual(
            reviveShare * 100,
        );
    }, 60_000);

    it("leaves no ward death on a defender who gave up in the bell's lead, so a later down is revived and given up", async () => {
        const { night, ada } = await openDefended(false, true);
        night.step(bellLeadSeconds - 5);
        expect(night.world.queryFirst(sieges)?.get(SiegeTrait)?.stage).toBe(
            SiegeStage.Ready,
        );
        const character = knockOutAt(night, ada, rim(night) + 10);
        giveUp(night, ada);
        night.step(6);
        expect(night.world.queryFirst(sieges)?.get(SiegeTrait)?.stage).toBe(
            SiegeStage.Wave,
        );
        standUp(night, character, soloGetUp.seconds + 1);
        expect(character.has(WardDeathTrait)).toBe(false);
    }, 60_000);

    it("holds a downed defender's wait while the night is fought, so the bleed-out never stands them at home", async () => {
        const { night, ada } = await openDefended(false, false, ["bea"]);
        const character = knockOutAt(night, ada, rim(night) + 10);
        setTraitForTest(character, RespawningTrait, {
            respawnAtSeconds: readGameSecondsAfter(night.world, 1),
        });
        night.step(3);
        expect(character.has(DownedTrait)).toBe(true);
        expect(
            (character.get(RespawningTrait)?.respawnAtSeconds ?? 0) -
                readGameSecondsAfter(night.world, 0),
        ).toBeGreaterThan(knockoutSeconds - 5);
    }, 60_000);

    it("counts a revive as the reviver's activity on a ward night", async () => {
        {
            const {
                night,
                ada,
                helpers: [bea],
            } = await openDefended(false, false, ["bea"]);
            knockOutAt(night, bea, rim(night) + 10);
            moveTo(night, ada, rim(night) + 11);
            writeCommand(requireAuthority(night.world), ada, {
                command: deep.commands.revive,
                payload: {},
            });
            tick(night);
            const siege = night.world.queryFirst(sieges);
            const wave = siege?.get(SiegeTrait)?.wave ?? 0;
            const active =
                siege?.get(SiegeRosterTrait)?.activity.ada?.wave ?? 0;
            expect(active).toBe(wave);
        }
    }, 60_000);
});
