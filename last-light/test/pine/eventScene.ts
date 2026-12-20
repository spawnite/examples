import { expect } from "vitest";
import { Vector3 } from "three";
import {
    addTrait,
    createQuery,
    dealDamage,
    HealthTrait,
    InvulnerableTrait,
    readGameSeconds,
    readUnixSeconds,
    requireAuthority,
    setTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    addPlayer,
    changeTickRate,
    pressInteract,
    runAuthoritativeSystemForTest,
    spawnBareCharacter,
} from "@spawnite/engine/testing";
import { dawnSeconds, daySeconds } from "../../src/night/clock";
import { SiegeShadeTrait, SiegeTrait } from "../../src/night/siege";
import { setNightKnobs } from "../../src/night/knobs";
import {
    PineBellTrait,
    PinePostTrait,
    readPostSpot,
} from "../../src/pine/bell";
import { PineEventTrait } from "../../src/pine/eventTrait";
import { findPineSiege } from "../../src/pine/event";
import { PineKnobsTrait } from "../../src/pine/boss";
import { openNight, type NightScene } from "../night/scene";

const posts = createQuery(PineBellTrait);

/** The plaza at dusk by default, with no lantern. */
export const openPine = (second = dawnSeconds + daySeconds + 1) =>
    openNight({
        second,
        lanterns: [],
        pine: true,
        map: "forest-edge",
    });

/** A player whose character stands `x`, `z` from the Pine's post. */
export function joinPlayer(night: NightScene, name: string, x: number, z = 0) {
    const spot = readPostSpot(night.world);
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(spot.x + x, spot.y, spot.z + z),
        facing: 0,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name,
        account: name,
        controlled: character,
    });
    return { player, character };
}

export const readPost = (night: NightScene) => {
    const post = night.world.queryFirst(posts);
    if (!post) throw new Error("The room stood no post.");
    return post;
};
export const readBell = (night: NightScene) =>
    readPost(night).get(PineBellTrait);
export const readSiege = (night: NightScene) =>
    findPineSiege(night.world)?.get(SiegeTrait);
export const readPine = (night: NightScene) =>
    findPineSiege(night.world)?.get(PineEventTrait);

/** Ends the bell's rest now. */
export function restBellUntilNow(night: NightScene) {
    const post = readPost(night);
    const bell = post.get(PineBellTrait);
    if (!bell) throw new Error("No bell.");
    const now = readUnixSeconds(night.world);
    setTrait(requireAuthority(night.world), post, PineBellTrait, {
        ...bell,
        restEndsAtSeconds: now,
    });
    setTrait(requireAuthority(night.world), post, PinePostTrait, {
        restEndsAtSeconds: now,
    });
    night.step(1 / 60);
}

/** `character` presses the post: the press lands on the next step, and
 *  the room answers on the one after. */
export function press(night: NightScene, character: Entity) {
    pressInteract(night.world, character, readPost(night));
    night.step(1 / 60);
    night.step(1 / 60);
}

/** Brings the siege's stage end to now, so its next step moves on. */
export function skipStage(night: NightScene) {
    const siege = findPineSiege(night.world);
    const record = siege?.get(SiegeTrait);
    if (!siege || !record) throw new Error("No Pine's event.");
    setTrait(requireAuthority(night.world), siege, SiegeTrait, {
        ...record,
        stageEndAtSeconds: readGameSeconds(night.world),
    });
    night.step(1 / 60);
}

/** Rings the bell with players in the plaza, leaving the gather open. */
function ring(night: NightScene, names: readonly string[]) {
    const players = names.map((name, index) =>
        joinPlayer(night, name, index * 1.5, 1),
    );
    restBellUntilNow(night);
    press(night, players[0].character);
    return players;
}

/** Rings the bell with a player in the plaza, then skips the gather. */
export async function ringAndGather(night: NightScene, names = ["ada"]) {
    const players = ring(night, names);
    skipStage(night);
    return players;
}

interface PendingCapOptions {
    configuredCap: number;
    expectedCap: number;
    seconds: number;
    openingPerPlayers?: number;
}

/** A real event holds its queued releases until a creature's place frees. */
export async function expectPendingCap({
    configuredCap,
    expectedCap,
    seconds,
    openingPerPlayers,
}: PendingCapOptions) {
    // The full terrain, plaza, event and actors remain. Resource nodes and
    // distant landmark sites play no part in the stream's cap and release.
    const night = await openNight({
        second: dawnSeconds + daySeconds + 1,
        lanterns: [],
        pine: true,
        map: "forest-edge",
        gathering: false,
        sites: [],
    });
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => night.step(1 / 60) },
        (step) => setNightKnobs(step, { pineCap: configuredCap }),
    );
    const players = ring(
        night,
        Array.from({ length: 13 }, (_, index) => `defender-${index}`),
    );
    const authority = requireAuthority(night.world);
    if (openingPerPlayers !== undefined) {
        const siege = findPineSiege(night.world);
        if (!siege) throw new Error("No event.");
        addTrait(authority, siege, PineKnobsTrait, {
            ...PineKnobsTrait.schema,
            openingPerPlayers,
            openingMost: 16,
        });
    }
    skipStage(night);
    for (const { character } of players)
        addTrait(authority, character, InvulnerableTrait);
    const creatures = () => night.world.query(SiegeShadeTrait);
    changeTickRate(night.world, {
        atSeconds: readGameSeconds(night.world),
        tickRate: 20,
    });
    night.step(seconds);
    const atCap = readSiege(night);
    expect(atCap?.aliveCap).toBe(expectedCap);
    expect(atCap?.isCapHeld).toBe(true);
    expect(atCap?.shadesLeft ?? 0).toBeGreaterThan(0);
    const held = creatures();
    expect(held.length).toBeGreaterThanOrEqual(expectedCap - 1);
    expect(held.length).toBeLessThanOrEqual(expectedCap);

    const first = held[0];
    if (!first || !atCap) throw new Error("No creature to kill.");
    dealDamage(authority, first, { amount: 100_000 });
    for (
        let tick = 0;
        tick < 100 && !creatures().some((body) => !held.includes(body));
        tick++
    )
        night.step(0.1);
    expect(creatures().some((body) => !held.includes(body))).toBe(true);
    expect(creatures().length).toBeLessThanOrEqual(expectedCap);
    expect(readSiege(night)?.wave).toBe(1);
}
