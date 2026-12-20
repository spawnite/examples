// @vitest-environment node
import { describe, expect, it, onTestFinished } from "vitest";
import {
    CharacterSpawn,
    createGameWorld,
    defineGame,
    Landscape,
    mountHeadlessScene,
    stepSeconds,
} from "@spawnite/engine";
import {
    createQuery,
    dealDamage,
    findCharacter,
    HealthTrait,
    measureLength,
    requireAuthority,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { StorageSessionTrait } from "@spawnite/engine/inventory";
import { addPlayer, pressInteract } from "@spawnite/engine/testing";
import { isInHealingLight, lightHealPerSecond } from "../../src/deep/healing";
import {
    DeepShadeState,
    DeepShadeTrait,
    deepNoticeHoldSeconds,
    readDeepCell,
    spawnDeepShade,
} from "../../src/deep/population";
import { Band } from "../../src/gathering/bands";
import {
    findStash,
    StashChestTrait,
    stashReach,
} from "../../src/gathering/stash";
import { game } from "../../src/game";
import { landmarks } from "../../src/landmarks/landmarks.plugin";
import { RoadPostYards } from "../../src/landmarks/RoadPostYards";
import {
    placeInYard,
    roadPostLightRadius,
    roadPosts,
    type RoadPostSite,
} from "../../src/landmarks/sites";
import {
    BenchItem,
    BenchRefusal,
    findCraftRefusal,
} from "../../src/lantern/bench";
import { cycleSeconds, nightSeconds } from "../../src/night/clock";
import { ShadeKind } from "../../src/night/shades";
import { readClaimLights } from "../../src/pvp/light";
import { openDeep } from "../deep/scene";
import { openDeepNight } from "../deep/nightScene";

//  A road post on the meadow: a claim's light every rule reads, which
//  heals and which the Deep's creatures give up at, with the player's
//  stash at its foot.

/** The south-east post, moved onto the meadow 20 m east of its middle. */
const post: RoadPostSite = {
    ...roadPosts[0],
    middle: { x: 20, z: 0 },
    gateBearing: Math.PI,
};

describe("a road post", () => {
    it("is a claim's light to the rules, burning at every hour", async () => {
        const scene = await openDeep({ sites: [post] });
        const lights = readClaimLights(scene.world);
        expect(lights).toContainEqual({
            x: post.middle.x,
            z: post.middle.z,
            radius: roadPostLightRadius,
        });
    });

    it("heals 2 health a second in its light and none past it", async () => {
        const scene = await openDeep({ sites: [post] });
        const { character } = scene.join("ada", post.middle.x + 3, 0);
        dealDamage(requireAuthority(scene.world), character, { amount: 40 });
        scene.step(0.5);
        const before = character.get(HealthTrait)?.current ?? 0;
        scene.step(2);
        const after = character.get(HealthTrait)?.current ?? 0;
        expect(isInHealingLight(character)).toBe(true);
        expect(lightHealPerSecond).toBe(2);
        expect(after - before).toBeCloseTo(2 * lightHealPerSecond, 0);
        scene.moveTo(character, post.middle.x + post.lightRadius + 5, 0);
        const outside = character.get(HealthTrait)?.current ?? 0;
        scene.step(2);
        expect(isInHealingLight(character)).toBe(false);
        expect(character.get(HealthTrait)?.current).toBe(outside);
    });

    it("holds no bench, in its light or past it, so making stays at home", async () => {
        const scene = await openDeep({ sites: [post] });
        const { player, character } = scene.join("ada", post.middle.x + 4, 0);
        expect(findCraftRefusal(scene.world, player, BenchItem.Tonic)).toBe(
            BenchRefusal.NoBench,
        );
        scene.moveTo(character, post.middle.x + post.lightRadius + 5, 0);
        expect(findCraftRefusal(scene.world, player, BenchItem.Tonic)).toBe(
            BenchRefusal.NoBench,
        );
    });

    it("gives up a player who steps into its light", async () => {
        const scene = await openDeepNight({
            second: cycleSeconds - nightSeconds + 60,
            sites: [{ ...post, middle: { x: 30, z: 0 } }],
        });
        const { character } = scene.join("ada", -33, 0);
        const shade = spawnDeepShade(requireAuthority(scene.world), {
            kind: ShadeKind.Shade,
            band: Band.First,
            //  Inside the dark's 5 m of notice.
            cell: readDeepCell(-37.5, 0),
            at: { x: -37.5, y: 0, z: 0 },
        });
        const readState = () => shade.get(DeepShadeTrait)?.state;
        scene.step(0.5 + deepNoticeHoldSeconds[ShadeKind.Shade]);
        expect(readState()).toBe(DeepShadeState.Chasing);
        scene.moveTo(character, 28, 0);
        for (let tick = 0; tick < 15; tick++) {
            if (readState() !== DeepShadeState.Chasing) break;
            scene.step(1 / 30);
        }
        expect(readState()).toBe(DeepShadeState.Returning);
    });

    it("opens the player's own stash at its chest", async () => {
        const world = createGameWorld(
            defineGame({
                name: game.name,
                start: game.start,
                plugins: game.plugins.map((plugin) =>
                    plugin.name === "landmarks"
                        ? landmarks({ sites: [post] })
                        : plugin,
                ),
            }),
        );
        function Scene() {
            return (
                <Landscape map="meadow">
                    <CharacterSpawn position={[0, 0, 0]} />
                    <RoadPostYards sites={[post]} readHeight={() => 0} />
                </Landscape>
            );
        }
        const mounted = await mountHeadlessScene(Scene, world);
        onTestFinished(async () => {
            await mounted.unmount();
            mounted.world.destroy();
        });
        const chests: Entity[] = [];
        mounted.world.query(createQuery(StashChestTrait)).forEach((chest) => {
            chests.push(chest);
        });
        expect(chests).toHaveLength(1);
        const at = chests[0].get(TransformTrait)?.position;
        const spot = placeInYard(post, post.stash);
        expect(
            measureLength((at?.x ?? 0) - spot.x, (at?.z ?? 0) - spot.z),
        ).toBeLessThan(0.01);
        expect(
            measureLength(spot.x - post.middle.x, spot.z - post.middle.z),
        ).toBeLessThan(stashReach);
        const player = addPlayer(mounted.world, { name: "ada" });
        const character = findCharacter(mounted.world, player);
        if (!character) throw new Error("ada spawned no character.");
        teleport(requireAuthority(mounted.world), character, {
            position: { x: spot.x + 1, y: 0.5, z: spot.z },
            keepVelocity: false,
        });
        stepSeconds(mounted, 0.5);
        pressInteract(mounted.world, character, chests[0]);
        stepSeconds(mounted, 0.2);
        expect(character.get(StorageSessionTrait)?.storage).toBe(
            findStash(mounted.world, player),
        );
    });
});
