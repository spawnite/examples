// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { Vector3 } from "three";
import {
    destroy,
    dumpKey,
    HealthTrait,
    MeasureKind,
    readUnixSeconds,
    requireAuthority,
    spawn,
    teleport,
    TargetableTrait,
    type CharacterBotTurn,
} from "@spawnite/engine/core";
import { addPlayer, spawnBareCharacter } from "@spawnite/engine/testing";
import { bot, timeline } from "../../src/night/bench";
import { readHuntDestination } from "../../src/night/hunter";
import {
    benchCoalTakeDefault,
    coalDetourRadius,
    coalFightRadius,
    coalGiveUpSeconds,
    isPickedCoal,
    readBenchCoalTake,
} from "../../src/night/benchCoal";
import { emberCoalSeconds, spawnEmberCoal } from "../../src/deep/coal";
import {
    createShadeTraits,
    readShadeScale,
    ShadeKind,
} from "../../src/night/shades";
import { openNight, type NightScene } from "./scene";

//  The bench's coals: the share of the Deep's coals the bench's bots take,
//  a hunter's walk to a picked coal near it once no shade stands close, the
//  press of E the page sends, and the post a defender holds; 0 keeps the
//  bench as it was before.

vi.setConfig({ testTimeout: 15_000 });

afterEach(() => {
    vi.unstubAllEnvs();
});

/** Where the bot stands, beside the night's lantern at the middle. */
const feet = { x: 5, z: 5 };

/** A spot `metres` east of the bot whose coal the share of 0.8 picks, or
 *  leaves where `isPicked` is false. */
function findSpot(metres: number, isPicked = true) {
    for (let step = 0; step < 400; step++) {
        const x = feet.x + metres;
        const z = feet.z + step * 0.1;
        if (isPickedCoal(x, z, benchCoalTakeDefault) === isPicked)
            return { x, z };
    }
    throw new Error("No spot found.");
}

/** A bot's character at `at`, its player and its turn, its sends kept. */
async function joinBot(at = feet) {
    const night = await openNight({ second: 600 });
    const character = spawnBareCharacter(night.world, {
        position: new Vector3(at.x, 0, at.z),
        facing: 0,
        health: HealthTrait.schema,
    });
    const player = addPlayer(night.world, {
        name: "Bot 1",
        account: "bot-1",
        controlled: character,
    });
    night.step(0.1);
    const sent: { name: string; payload: unknown; entity: unknown }[] = [];
    const turn: CharacterBotTurn = {
        world: night.world,
        player,
        controlled: [character],
        character,
        input: { set: () => undefined },
        send: (name, payload, options) =>
            sent.push({ name, payload, entity: options?.entity }),
        moveSeconds: 0.05,
    };
    return { night, character, player, turn, sent };
}

/** A standing coal of 1 ember at `at`, or one still unravelling where
 *  `isPending`. */
function layCoal(
    night: NightScene,
    at: { x: number; z: number },
    isPending = false,
) {
    const authority = requireAuthority(night.world);
    return spawnEmberCoal(authority, {
        position: { x: at.x, y: 0, z: at.z },
        count: 1,
        expiresAtSeconds: readUnixSeconds(night.world) + emberCoalSeconds,
        ...(isPending && {
            standsAtSeconds: 1e12,
        }),
    });
}

/** A living shade at `at`. */
function spawnShade(night: NightScene, at: { x: number; z: number }) {
    return spawn(requireAuthority(night.world), {
        position: [at.x, 0, at.z],
        scale: readShadeScale(ShadeKind.Shade),
        traits: [
            ...createShadeTraits(ShadeKind.Shade, null),
            HealthTrait({ current: 30, maximum: 30 }),
            TargetableTrait,
        ],
    });
}

/** The lantern's post, where a defender walks. */
const post = [1.5, expect.any(Number), 0];

/** One of the bot's moves: its destination, then its play. */
function move(turn: CharacterBotTurn) {
    const destination = bot.destination?.(turn);
    bot.play?.(turn);
    return destination;
}

describe("the bench's coals as before, with BENCH_COAL_TAKE=0", () => {
    it("walks a hunter beside a coal on its hunt, and sends no press", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        vi.stubEnv("BENCH_COAL_TAKE", "0");
        const { night, turn, sent } = await joinBot();
        layCoal(night, findSpot(3));
        night.step(0.1);
        for (let moves = 0; moves < 20; moves++)
            expect(move(turn)).toEqual(readHuntDestination(turn, 1));
        expect(sent).toEqual([]);
    });

    it("sends no press standing on a coal the room chose for its player", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        vi.stubEnv("BENCH_COAL_TAKE", "0");
        const spot = findSpot(0.3);
        const { night, turn, sent } = await joinBot(spot);
        layCoal(night, spot);
        night.step(0.2);
        for (let moves = 0; moves < 20; moves++) move(turn);
        expect(sent).toEqual([]);
    });
});

describe("the share of coals the bench's bots take", () => {
    it("takes 0.8 where BENCH_COAL_TAKE is left out, and the share it names", () => {
        expect(benchCoalTakeDefault).toBe(0.8);
        expect(readBenchCoalTake()).toBe(0.8);
        vi.stubEnv("BENCH_COAL_TAKE", "0.5");
        expect(readBenchCoalTake()).toBe(0.5);
        vi.stubEnv("BENCH_COAL_TAKE", "1");
        expect(readBenchCoalTake()).toBe(1);
    });

    it.each(["1.5", "-0.1", "most", ""])(
        "refuses BENCH_COAL_TAKE=%s, naming the setting",
        (value) => {
            vi.stubEnv("BENCH_COAL_TAKE", value);
            expect(() => readBenchCoalTake()).toThrow("BENCH_COAL_TAKE");
        },
    );

    it("picks about the share's part of coals, by the spot to the decimetre", () => {
        let picked = 0;
        for (let x = 0; x < 100; x++)
            for (let z = 0; z < 100; z++)
                if (isPickedCoal(x * 1.3, z * 1.7, 0.8)) picked++;
        expect(picked / 10_000).toBeCloseTo(0.8, 1);
        //  Two spots in one decimetre answer alike, wherever the share
        //  falls between them.
        for (let z = 0; z < 50; z++) {
            const base = 12.3 + z * 0.1;
            expect(isPickedCoal(4.31, base + 0.01, 0.8)).toBe(
                isPickedCoal(4.33, base + 0.04, 0.8),
            );
        }
        expect(isPickedCoal(12.34, 5.67, 0)).toBe(false);
        expect(isPickedCoal(12.34, 5.67, 1)).toBe(true);
    });
});

describe("a defender and the coals near it", () => {
    it("holds the Pine's post and presses no coal where BENCH_HUNTERS would take the same bot", async () => {
        vi.stubEnv("BENCH_PINE", "1");
        vi.stubEnv("BENCH_HUNTERS", "1");
        const spot = findSpot(0.3);
        const { night, turn, sent } = await joinBot(spot);
        layCoal(night, spot);
        night.step(0.2);
        for (let moves = 0; moves < 20; moves++) bot.play?.(turn);
        expect(
            sent.filter(({ name }) => name === "behaviours.interact"),
        ).toEqual([]);
    });

    it("holds its post beside a picked coal, and presses none the room chose", async () => {
        const spot = findSpot(0.3);
        const { night, turn, sent } = await joinBot(spot);
        layCoal(night, spot);
        layCoal(night, findSpot(6));
        night.step(0.2);
        for (let moves = 0; moves < 20; moves++)
            expect(move(turn)).toEqual(post);
        expect(sent).toEqual([]);
    });
});

describe("a hunter and the coals near it", () => {
    it("walks to a picked coal near it once no shade stands close", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        const { night, turn } = await joinBot();
        const spot = findSpot(10);
        layCoal(night, spot);
        night.step(0.1);
        expect(move(turn)).toEqual([spot.x, 0, spot.z]);
    });

    it("walks to the nearest of two picked coals", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        const { night, turn } = await joinBot();
        const far = findSpot(15);
        const near = findSpot(6);
        layCoal(night, far);
        layCoal(night, near);
        night.step(0.1);
        expect(move(turn)).toEqual([near.x, 0, near.z]);
    });

    it("leaves a coal the share passes over, one past its detour and one still unravelling", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        const { night, turn } = await joinBot();
        layCoal(night, findSpot(4, false));
        layCoal(night, findSpot(coalDetourRadius + 2));
        layCoal(night, findSpot(8), true);
        night.step(0.1);
        expect(move(turn)).toEqual(readHuntDestination(turn, 1));
    });

    it("holds its walk while a living shade stands close, and takes it up once the shade is gone", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        const { night, turn } = await joinBot();
        const spot = findSpot(10);
        layCoal(night, spot);
        const shade = spawnShade(night, {
            x: feet.x - (coalFightRadius - 2),
            z: feet.z,
        });
        night.step(0.1);
        expect(move(turn)).toEqual(readHuntDestination(turn, 1));
        destroy(requireAuthority(night.world), shade);
        night.step(0.1);
        expect(move(turn)).toEqual([spot.x, 0, spot.z]);
    });

    it("leaves a coal it walked to for its give-up seconds, for the next", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        const { night, turn } = await joinBot();
        const near = findSpot(6);
        const next = findSpot(12);
        layCoal(night, near);
        layCoal(night, next);
        night.step(0.1);
        const moves = Math.round(coalGiveUpSeconds / turn.moveSeconds);
        for (let moved = 0; moved < moves; moved++)
            expect(move(turn)).toEqual([near.x, 0, near.z]);
        expect(move(turn)).toEqual([next.x, 0, next.z]);
    });

    it("drops a coal that now lies past its detour, as after a retreat", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        const { night, turn, character } = await joinBot();
        const near = findSpot(6);
        layCoal(night, near);
        night.step(0.1);
        expect(move(turn)).toEqual([near.x, 0, near.z]);
        teleport(requireAuthority(night.world), character, {
            position: { x: feet.x - 30, y: 0, z: feet.z },
            keepVelocity: false,
        });
        night.step(0.1);
        expect(move(turn)).toEqual(readHuntDestination(turn, 1));
    });

    it("drops its coal for a new character, and chooses again from where that one stands", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        const { night, turn } = await joinBot();
        const old = findSpot(6);
        layCoal(night, old);
        night.step(0.1);
        expect(move(turn)).toEqual([old.x, 0, old.z]);
        //  Within the detour of the old coal, and nearer another.
        const nearer = findSpot(22);
        layCoal(night, nearer);
        const respawned = spawnBareCharacter(night.world, {
            position: new Vector3(feet.x + 20, 0, nearer.z),
            facing: 0,
            health: HealthTrait.schema,
        });
        night.step(0.1);
        const next = { ...turn, character: respawned, controlled: [respawned] };
        expect(move(next)).toEqual([nearer.x, 0, nearer.z]);
    });

    it("counts toward its give-up only the moves it walks to the coal, not a fight's pause", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        const { night, turn } = await joinBot();
        const spot = findSpot(10);
        layCoal(night, spot);
        night.step(0.1);
        for (let moves = 0; moves < 20; moves++)
            expect(move(turn)).toEqual([spot.x, 0, spot.z]);
        const shade = spawnShade(night, {
            x: feet.x - (coalFightRadius - 2),
            z: feet.z,
        });
        night.step(0.1);
        const paused = Math.round((coalGiveUpSeconds + 5) / turn.moveSeconds);
        for (let moves = 0; moves < paused; moves++) move(turn);
        destroy(requireAuthority(night.world), shade);
        night.step(0.1);
        expect(move(turn)).toEqual([spot.x, 0, spot.z]);
    });

    it("presses E on the coal the room chose, through the body it chose, each half second", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        const spot = findSpot(0.3);
        const { night, turn, character, sent } = await joinBot(spot);
        const coal = layCoal(night, spot);
        //  The room's choice comes with its next step.
        night.step(0.2);
        expect(move(turn)).toEqual([spot.x, 0, spot.z]);
        expect(sent).toEqual([
            {
                name: "behaviours.interact",
                payload: { target: dumpKey(night.world, coal), clicked: false },
                entity: character,
            },
        ]);
        //  Not again within half a second, and again after it.
        for (let moves = 0; moves < 9; moves++) move(turn);
        expect(sent).toHaveLength(1);
        for (let moves = 0; moves < 2; moves++) move(turn);
        expect(sent).toHaveLength(2);
    });

    it("stops pressing a coal that lies on after its give-up seconds, as a full bag leaves one", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        const spot = findSpot(0.3);
        const { night, turn, sent } = await joinBot(spot);
        layCoal(night, spot);
        night.step(0.2);
        const moves = Math.round(coalGiveUpSeconds / turn.moveSeconds);
        for (let moved = 0; moved < moves + 40; moved++) move(turn);
        //  One press each half second for the give-up seconds, then none.
        expect(sent.length).toBe(Math.round(coalGiveUpSeconds / 0.5));
    });

    it("keeps each coal's presses when the room's choice moves between two", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        const first = findSpot(0.3);
        const second = findSpot(4);
        const { night, turn, character, sent } = await joinBot(first);
        layCoal(night, first);
        layCoal(night, second);
        night.step(0.2);
        const stand = (at: { x: number; z: number }) => {
            teleport(requireAuthority(night.world), character, {
                position: { x: at.x, y: 0, z: at.z },
                keepVelocity: false,
            });
            night.step(0.1);
            bot.play?.(turn);
        };
        bot.play?.(turn);
        stand(second);
        //  Back on the first within half a second of its press: none again.
        stand(first);
        expect(sent).toHaveLength(2);
        expect(
            new Set(sent.map(({ payload }) => JSON.stringify(payload))).size,
        ).toBe(2);
    });

    it("never walks back to a coal its presses gave up on", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        const spot = findSpot(0.3);
        const { night, turn, sent } = await joinBot(spot);
        layCoal(night, spot);
        //  A fight on the bot while it presses: no walk, only presses, to a
        //  move short of its give-up.
        const shade = spawnShade(night, { x: spot.x - 5, z: spot.z });
        night.step(0.2);
        const moves = Math.round(coalGiveUpSeconds / turn.moveSeconds) - 1;
        for (let moved = 0; moved < moves; moved++) move(turn);
        expect(sent.length).toBeGreaterThan(0);
        //  The fight ends as the presses give up: the walk may choose the
        //  coal once, and leaves it once the presses have.
        destroy(requireAuthority(night.world), shade);
        night.step(0.1);
        for (let moved = 0; moved < 3; moved++) move(turn);
        for (let moved = 0; moved < 5; moved++)
            expect(move(turn)).toEqual(readHuntDestination(turn, 1));
    });

    it("presses nothing the room has not chosen, short of a coal's reach", async () => {
        vi.stubEnv("BENCH_HUNTERS", "1");
        const { night, turn, sent } = await joinBot();
        layCoal(night, findSpot(6));
        night.step(0.2);
        for (let moves = 0; moves < 20; moves++) move(turn);
        expect(sent).toEqual([]);
    });
});

describe("the coals a bench row reads", () => {
    it("reads the Interacts standing and the Deep's coals lying, unravelling ones among them, as gauges", async () => {
        const { night } = await joinBot();
        const interacts = timeline.measures.interacts;
        const coals = timeline.measures.coals;
        expect(interacts?.kind).toBe(MeasureKind.Gauge);
        expect(coals?.kind).toBe(MeasureKind.Gauge);
        const interactsBefore = interacts?.read(night.world) as number;
        expect(coals?.read(night.world)).toBe(0);
        layCoal(night, findSpot(4));
        layCoal(night, findSpot(8), true);
        night.step(0.1);
        expect(coals?.read(night.world)).toBe(2);
        //  The unravelling coal takes no press yet.
        expect(interacts?.read(night.world)).toBe(interactsBefore + 1);
    });
});
