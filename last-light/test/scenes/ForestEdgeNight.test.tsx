// @vitest-environment node
import { Vector3 } from "three";
import { expect, vi } from "vitest";
import {
    createQuery,
    HealthTrait,
    stepSeconds,
    TransformTrait,
} from "@spawnite/engine/core";
import {
    addPlayer,
    setUnixSeconds,
    spawnBareCharacter,
    test,
} from "@spawnite/engine/testing";
import { game } from "../../src/game";
import {
    cycleSeconds,
    duskSeconds,
    NightPhase,
    nightSeconds,
    readCycleClock,
    readNightClock,
} from "../../src/night/clock";
import { pine } from "../../src/night/dark";
import { NightTrait, readWallNight } from "../../src/night/night.plugin";
import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import { ForestEdge } from "../../src/scenes/ForestEdge";
import { writeStart } from "../night/startNight";

//  The forest edge opened with no hour of its own, as the live world's
//  room opens it: the night's rules run on the wall clock, so the dusk
//  pours, the watchers gather at the claim's lantern and the bell calls a
//  siege in its window.

//  The forest edge mounts in about 16 s on a desktop, past 20 s on a
//  loaded runner.
vi.setConfig({ testTimeout: 120_000 });

const it = test.extend("plugins", () => game.plugins);

const duskStart = cycleSeconds - nightSeconds - duskSeconds;
/** A wall moment 2 s before a cycle's dusk. */
const beforeDusk =
    1_800_000_000 -
    (1_800_000_000 % cycleSeconds) +
    cycleSeconds +
    duskStart -
    2;
/** The claim's lantern, where `ForestEdge` places it. */
const lantern = { x: 4.5, z: 1.5 };

const nights = createQuery(NightTrait);
const sieges = createQuery(SiegeTrait);

it("runs the night on the wall clock in a forest opened by day: the dusk and the bell's siege", async ({
    createTestWorld,
    scene,
}) => {
    const made = createTestWorld({ plugins: game.plugins });
    setUnixSeconds(made.world, beforeDusk);
    const forest = await scene(ForestEdge, made.world);
    const { world } = forest;
    stepSeconds(forest, 0.1);
    expect(readNightClock(world)?.phase).toBe(NightPhase.Day);
    expect(world.query(nights)).toHaveLength(1);
    //  The day's light stands round the Pine, where the rules measure it.
    const at = world.query(nights)[0].get(TransformTrait)?.position;
    expect([at?.x, at?.z]).toEqual([pine.x, pine.z]);

    //  Into the dusk on the wall clock.
    stepSeconds(forest, 3);
    expect(readNightClock(world)?.phase).toBe(NightPhase.Dusk);

    //  The wall jumps to the night's start; the clock follows it.
    const atNight = beforeDusk + 2 + duskSeconds + 2;
    expect(readCycleClock(atNight).phase).toBe(NightPhase.Night);
    setUnixSeconds(world, atNight);
    stepSeconds(forest, 2);
    const clock = readNightClock(world);
    expect(clock?.phase).toBe(NightPhase.Night);
    expect(clock?.isBellOpen).toBe(true);
    //  The wall's own night, the same in every room.
    expect(world.query(nights)[0].get(NightTrait)?.number).toBe(
        readWallNight(atNight),
    );

    //  A player at the claim's lantern rings its bell in the window.
    const character = spawnBareCharacter(world, {
        position: new Vector3(lantern.x + 1, 0, lantern.z),
        facing: 0,
        health: HealthTrait.schema,
    });
    const ada = addPlayer(world, {
        name: "ada",
        account: "ada",
        controlled: character,
    });
    writeStart(world, ada);
    stepSeconds(forest, 0.1);
    expect(world.query(sieges)[0]?.get(SiegeTrait)?.stage).toBe(
        SiegeStage.Ready,
    );
});
