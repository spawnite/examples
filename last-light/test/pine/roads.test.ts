// @vitest-environment node
import { afterAll, expect, it, onTestFinished, vi } from "vitest";
import {
    createGameWorld,
    mountHeadlessScene,
    stepSeconds,
} from "@spawnite/engine";
import {
    dealDamage,
    findNavMeshPoint,
    HealthTrait,
    isNavMeshBuilt,
    listNavMeshInvokers,
    NavMeshReachability,
    readGameSeconds,
    readNavMeshReachability,
    requireAuthority,
    seedRandom,
    stepUntil,
    teleport,
    TransformTrait,
} from "@spawnite/engine/core";
import { game } from "../../src/game";
import {
    lanternFloorReach,
    readGroundHeight,
    spawnFloorReach,
} from "../../src/night/ground";
import { SiegeShadeTrait, SiegeTrait } from "../../src/night/siege";
import { readPineAnchor } from "../../src/pine/event";
import { PineEnd, PineEventTrait } from "../../src/pine/eventTrait";
import { pineFortSides, readFortPoint } from "../../src/pine/fortLayout";
import { pineSpawnBand } from "../../src/pine/rules";
import { stepPine } from "../../src/devtools/pine";
import { PlaytestPineStep } from "../../src/devtools/playtest";
import { Valley } from "../../src/scenes/Valley";
import {
    joinPlayers,
    readPost,
    requireSiege,
    runStep,
    type PineScene,
} from "./pineScene";

vi.hoisted(() => vi.stubEnv("SCENE_GAME_MAP", "valley"));
afterAll(() => vi.unstubAllEnvs());

it("releases the third wave down every road while four defenders hold the first gate", async () => {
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
    const authority = requireAuthority(world);
    seedRandom(authority, 431);
    const defenders = joinPlayers(night, ["ada", "bo", "cal", "dee"]);
    const moveDefenders = (inward: number) => {
        for (const [index, { character }] of defenders.entries()) {
            const { x, z } = readFortPoint(pineFortSides[0], {
                across: (index - 1.5) * 1.3,
                inward,
            });
            teleport(authority, character, {
                position: { x, y: readGroundHeight(world, x, z), z },
            });
        }
    };
    const play = (action: PlaytestPineStep) =>
        runStep(night, (step) =>
            expect(stepPine(step, defenders[0].player, action)).toBeNull(),
        );
    const isInvoking = () =>
        listNavMeshInvokers(world).some(
            ({ entity }) => entity === requireSiege(night),
        );
    const opposite = -pineSpawnBand.from / Math.SQRT2;
    const isOppositeBuilt = () =>
        isNavMeshBuilt(
            world,
            { x: opposite, y: 0, z: opposite },
            { maxDistance: spawnFloorReach },
        );

    // Only the first gate has defenders. Let their tiles settle before
    // ringing, then start the wave without giving the gather time to build.
    moveDefenders(13);
    night.step(5);
    expect(isOppositeBuilt()).toBe(false);
    play(PlaytestPineStep.Ring);
    play(PlaytestPineStep.ThirdWave);
    const siege = requireSiege(night);
    const anchor = readPineAnchor(world, readPost(night));
    const start = readGameSeconds(world);
    const lanes: number[] = [];
    const biters: number[] = [];
    const runners: number[] = [];
    stepUntil(
        scene,
        () => {
            for (const creature of world.query(SiegeShadeTrait)) {
                const shade = creature.get(SiegeShadeTrait);
                if (
                    shade?.siege !== siege ||
                    !creature.get(HealthTrait)?.current
                )
                    continue;
                const from = creature.get(TransformTrait)?.position;
                if (!from) throw new Error("No position for a siege creature.");
                expect(
                    isNavMeshBuilt(world, from, {
                        maxDistance: spawnFloorReach,
                    }),
                ).toBe(true);
                const to = findNavMeshPoint(world, anchor, {
                    maxDistance: lanternFloorReach,
                }).point;
                if (!to) throw new Error("No floor at the Pine.");
                expect(readNavMeshReachability(world, { from, to })).toBe(
                    NavMeshReachability.Reachable,
                );
                lanes.push(shade.lane);
                if (shade.isFlameBiter) biters.push(shade.lane);
                if (shade.isRunner) runners.push(shade.lane);
                // Keep the cap free and prevent a chase from building the missing road.
                dealDamage(authority, creature, { amount: 10000 });
            }
            return lanes.length === 33 || readGameSeconds(world) >= start + 135;
        },
        { maxSeconds: 135 },
    );
    expect(lanes).toHaveLength(33);
    expect(lanes.slice(0, 4)).toEqual([0, 1, 2, 3]);
    expect(biters).toEqual([0, 1, 2, 3]);
    expect(runners).toEqual([0, 1]);
    expect(siege.get(SiegeTrait)).toMatchObject({
        wave: 3,
        defenders: 4,
        lanes: 4,
        shadesLeft: 0,
        bitersLeft: 0,
        runnersLeft: 0,
        castersLeft: 0,
        breakersLeft: 0,
    });

    // The ended siege still stands through dawn. Move beyond the players'
    // removal radius so their tiles cannot mask a leaked event invoker.
    play(PlaytestPineStep.Lose);
    expect(isInvoking()).toBe(false);
    moveDefenders(-200);
    night.step(4);
    expect(isOppositeBuilt()).toBe(false);
    play(PlaytestPineStep.Ring);
    night.step(10);
    expect(isOppositeBuilt()).toBe(true);
    play(PlaytestPineStep.FirstWave);
    night.step(4);
    expect(requireSiege(night).get(PineEventTrait)?.end).toBe(
        PineEnd.CalledOff,
    );
    expect(isInvoking()).toBe(false);
    expect(isOppositeBuilt()).toBe(false);
}, 120000);
