// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    addOrSetTrait,
    createQuery,
    DownedTrait,
    measureLength,
    removeTrait,
    requireAuthority,
    teleport,
    TransformTrait,
} from "@spawnite/engine/core";
import {
    removePlayer,
    runAuthoritativeSystemForTest,
} from "@spawnite/engine/testing";
import { gameValley } from "../../src/lantern/valley";
import { pineWard } from "../../src/pine/rules";
import { dawnSeconds } from "../../src/night/clock";
import { nightBench, readSiegeBench } from "../../src/night/bench";
import {
    countEmberRunners,
    readEmberRunnersBench,
} from "../../src/night/benchEmbers";
import { EmberCarryTrait, EmberDropTrait } from "../../src/night/embers";
import { joinPlayers, ring, requireSiege } from "../pine/pineScene";
import { openNight, type NightScene } from "./scene";

//  The bench's ember runners, a measuring option: a drop of the running
//  Pine's kept at the feet of the Pine's first bots while each stands in
//  its ward, so each reads the claims' light each step and takes nothing.

afterEach(() => {
    vi.unstubAllEnvs();
});

const drops = createQuery(EmberDropTrait, TransformTrait);

/** The Pine's plaza with three bots by the post and the bench keeping
 *  drops at the first `runners` bots' feet. */
async function openBench(runners: number) {
    const night = await openNight({
        second: dawnSeconds + 60,
        lanterns: [],
        pine: true,
        map: "forest-edge",
        plugins: [
            nightBench({ emberRunners: runners, sieges: 0, holdFlames: false }),
        ],
    });
    const bots = joinPlayers(night, ["Bot 1", "Bot 2", "Bot 3"]);
    return { night, bots };
}

/** The drop lying within 1 cm of `at`, if one does. */
function findDropAt(night: NightScene, at: { x: number; z: number }) {
    return night.world.query(drops).find((drop) => {
        const lies = drop.get(TransformTrait)?.position;
        return lies && measureLength(lies.x - at.x, lies.z - at.z) < 0.01;
    });
}

describe("the bench's ember runners", () => {
    it("keeps a drop of the running Pine's at the feet of Bot 1 to Bot n in the ward, moved with each, and puts it out as a bot leaves the ward or the room or is knocked out", async () => {
        const { night, bots } = await openBench(2);
        night.step(0.5);
        //  None while the Pine stands unrung.
        expect(night.world.query(drops)).toHaveLength(0);
        ring(night, bots[0]);
        const pine = requireSiege(night);
        night.step(0.5);
        const kept = night.world.query(drops);
        expect(kept).toHaveLength(2);
        for (const drop of kept)
            expect(drop.get(EmberDropTrait)?.siege).toBe(pine);
        for (const [index, { character }] of bots.entries()) {
            const feet = character.get(TransformTrait)?.position;
            if (!feet) throw new Error("No feet.");
            expect(findDropAt(night, feet) !== undefined).toBe(index < 2);
            expect(character.has(EmberCarryTrait)).toBe(false);
        }
        //  Bot 1 walks 3 m, and its drop goes with it.
        const [first] = bots;
        const from = first.character.get(TransformTrait)?.position;
        if (!from) throw new Error("No feet.");
        const to = { x: from.x + 3, y: from.y, z: from.z };
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 20) },
            (step) => teleport(step, first.character, { position: to }),
        );
        night.step(0.5);
        const feet = first.character.get(TransformTrait)?.position;
        if (!feet) throw new Error("No feet.");
        expect(findDropAt(night, feet)).toBeDefined();
        expect(night.world.query(drops)).toHaveLength(2);
        expect(first.character.has(EmberCarryTrait)).toBe(false);
        expect(countEmberRunners(night.world)).toBe(2);
        //  Bot 1 walks out past the ward, and its drop goes out rather
        //  than fill its pocket.
        const out = {
            x: gameValley.pine.x + pineWard.radius.start + 5,
            y: from.y,
            z: gameValley.pine.z,
        };
        runAuthoritativeSystemForTest(
            { world: night.world, step: () => night.step(1 / 20) },
            (step) => teleport(step, first.character, { position: out }),
        );
        night.step(0.5);
        expect(night.world.query(drops)).toHaveLength(1);
        expect(first.character.has(EmberCarryTrait)).toBe(false);
        expect(countEmberRunners(night.world)).toBe(1);
        //  Bot 2 is knocked out, and its drop goes out; back on its
        //  feet, it stands at a fresh one.
        addOrSetTrait(
            requireAuthority(night.world),
            bots[1].character,
            DownedTrait,
        );
        night.step(1 / 20);
        expect(night.world.query(drops)).toHaveLength(0);
        expect(countEmberRunners(night.world)).toBe(0);
        removeTrait(
            requireAuthority(night.world),
            bots[1].character,
            DownedTrait,
        );
        night.step(0.5);
        expect(countEmberRunners(night.world)).toBe(1);
        //  Bot 2 leaves the room, and its drop goes with it.
        removePlayer(night.world, bots[1].player);
        night.step(0.5);
        expect(night.world.query(drops)).toHaveLength(0);
        expect(countEmberRunners(night.world)).toBe(0);
    }, 60_000);

    it("reads the count from BENCH_EMBER_RUNNERS beside BENCH_PINE, and none where it is left out", () => {
        vi.stubEnv("BENCH_PINE", "40");
        expect(readSiegeBench()?.emberRunners).toBeUndefined();
        vi.stubEnv("BENCH_EMBER_RUNNERS", "40");
        expect(readSiegeBench()?.emberRunners).toBe(40);
        expect(readEmberRunnersBench(40)).toBe(40);
    });

    it.each(["0", "41", "2.5", "", "all"])(
        "refuses BENCH_EMBER_RUNNERS=%s beside BENCH_PINE=40",
        (value) => {
            vi.stubEnv("BENCH_EMBER_RUNNERS", value);
            expect(() => readEmberRunnersBench(40)).toThrow(
                "give a whole number from 1 to 40",
            );
        },
    );

    it("refuses BENCH_EMBER_RUNNERS without BENCH_PINE", () => {
        vi.stubEnv("BENCH_EMBER_RUNNERS", "40");
        expect(() => readEmberRunnersBench(undefined)).toThrow(
            "name BENCH_PINE too",
        );
    });
});
