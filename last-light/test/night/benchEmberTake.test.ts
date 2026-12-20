// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    addTrait,
    HealthTrait,
    readGameSeconds,
    requireAuthority,
    spawn,
    TargetableTrait,
    type CharacterBotTurn,
    type Entity,
} from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import { bot } from "../../src/night/bench";
import {
    emberDetourRadius,
    emberGiveUpSeconds,
    isPickedEmber,
    readBenchEmberTake,
} from "../../src/night/benchEmberTake";
import { EmberCarryTrait, EmberDropTrait } from "../../src/night/embers";
import {
    createShadeTraits,
    readShadeScale,
    ShadeKind,
} from "../../src/night/shades";
import { SiegeTrait } from "../../src/night/siege";
import { openNight, type NightScene } from "./scene";

//  The bench's ember takes: off by default, so a defender holds its post
//  beside a drop; with `BENCH_EMBER_TAKE`, a bot walks to a landed drop
//  the share picks once no shade stands close, and home to the lantern's
//  light with its pocket.

vi.setConfig({ testTimeout: 15_000 });

afterEach(() => {
    vi.unstubAllEnvs();
});

/** Where the bot stands, beside the night's lantern at the middle. */
const feet = { x: 5, z: 5 };

/** A spot `metres` east of the bot whose drop a share of 0.5 picks, or
 *  leaves where `isPicked` is false. */
function findSpot(metres: number, isPicked = true) {
    for (let step = 0; step < 400; step++) {
        const x = feet.x + metres;
        const z = feet.z + step * 0.1;
        if (isPickedEmber(x, z, 0.5) === isPicked) return { x, z };
    }
    throw new Error("No spot found.");
}

/** A bot's character beside the lantern, its player and its turn. */
async function joinBot() {
    const night = await openNight({ second: 600 });
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(feet.x, 0, feet.z),
        facing: 0,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name: "Bot 1",
        account: "bot-1",
        controlled: character,
    });
    night.step(0.1);
    const turn: CharacterBotTurn = {
        world: night.world,
        player,
        controlled: [character],
        character,
        input: { set: () => undefined },
        send: () => undefined,
        moveSeconds: 0.05,
    };
    return { night, character, turn };
}

/** A drop of `siege` at `at`, landed, or landing in a minute where
 *  `isFlying`. Read before a step, whose embers put out a drop of no
 *  running night. */
function layDrop(
    night: NightScene,
    at: { x: number; z: number },
    siege: Entity | null = null,
    isFlying = false,
) {
    const now = readGameSeconds(night.world);
    const landsAtSeconds = isFlying ? now + 60 : now - 1;
    return spawn(requireAuthority(night.world), {
        position: [at.x, 0, at.z],
        traits: [
            EmberDropTrait({
                siege,
                landsAtSeconds,
                flashAtSeconds: landsAtSeconds + 35,
                goneAtSeconds: landsAtSeconds + 45,
            }),
        ],
    });
}

/** The lantern's post, where a defender walks. */
const post = [1.5, expect.any(Number), 0];

describe("the bench's ember takes, off by default", () => {
    it("takes none where BENCH_EMBER_TAKE is left out, and the share it names", () => {
        expect(readBenchEmberTake()).toBe(0);
        vi.stubEnv("BENCH_EMBER_TAKE", "0.5");
        expect(readBenchEmberTake()).toBe(0.5);
        vi.stubEnv("BENCH_EMBER_TAKE", "2");
        expect(() => readBenchEmberTake()).toThrow(/BENCH_EMBER_TAKE=2/);
    });

    it("holds a defender's post beside a landed drop", async () => {
        const { night, turn } = await joinBot();
        layDrop(night, findSpot(3));
        expect(bot.destination?.(turn)).toEqual(post);
    });
});

describe("a defender with BENCH_EMBER_TAKE", () => {
    it("walks to the nearest picked landed drop, past one in flight and one the share leaves", async () => {
        vi.stubEnv("BENCH_EMBER_TAKE", "0.5");
        const { night, turn } = await joinBot();
        const near = findSpot(4);
        const far = findSpot(8);
        layDrop(night, near, null, true);
        layDrop(night, findSpot(2, false));
        layDrop(night, far);
        expect(bot.destination?.(turn)).toEqual([far.x, 0, far.z]);
    });

    it("holds its post while a living shade stands close, and past the detour", async () => {
        vi.stubEnv("BENCH_EMBER_TAKE", "1");
        const { night, turn } = await joinBot();
        layDrop(night, { x: feet.x + emberDetourRadius + 2, z: feet.z });
        expect(bot.destination?.(turn)).toEqual(post);
        const spot = { x: feet.x + 6, z: feet.z };
        layDrop(night, spot);
        spawn(requireAuthority(night.world), {
            position: [feet.x + 2, 0, feet.z],
            scale: readShadeScale(ShadeKind.Shade),
            traits: [
                ...createShadeTraits(ShadeKind.Shade, null),
                HealthTrait({ current: 30, maximum: 30 }),
                TargetableTrait,
            ],
        });
        expect(bot.destination?.(turn)).toEqual(post);
    });

    it("leaves a drop it walked to for its give-up seconds", async () => {
        vi.stubEnv("BENCH_EMBER_TAKE", "1");
        const { night, turn } = await joinBot();
        const spot = { x: feet.x + 6, z: feet.z };
        layDrop(night, spot);
        const moves = Math.ceil(emberGiveUpSeconds / turn.moveSeconds);
        for (let move = 0; move < moves; move++)
            expect(bot.destination?.(turn)).toEqual([spot.x, 0, spot.z]);
        expect(bot.destination?.(turn)).toEqual(post);
    });

    it("walks a full pocket home to its night's lantern", async () => {
        vi.stubEnv("BENCH_EMBER_TAKE", "1");
        const { night, character, turn } = await joinBot();
        const authority = requireAuthority(night.world);
        const lantern = spawn(authority, { position: [30, 0, 30] });
        const siege = spawn(authority, {
            position: [30, 0, 30],
            traits: [SiegeTrait({ lantern })],
        });
        layDrop(night, { x: feet.x + 6, z: feet.z }, siege);
        addTrait(authority, character, EmberCarryTrait, { siege, count: 3 });
        expect(bot.destination?.(turn)).toEqual([31.5, 0, 30]);
    });
});
