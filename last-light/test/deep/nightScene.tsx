import { onTestFinished } from "vitest";
import {
    CharacterSpawn,
    createGameWorld,
    defineGame,
    Entity as SceneEntity,
    Landscape,
    mountHeadlessScene,
    stepSeconds,
    type LandscapeNavMeshOptions,
    type MapName,
    type MountedScene,
} from "@spawnite/engine";
import {
    findCharacter,
    requireAuthority,
    teleport,
    type Entity,
    type PlayerEntity,
    type TickRate,
} from "@spawnite/engine/core";
import {
    addPlayer,
    readWritableWorld,
    removePlayer,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import { BorderWalls } from "../../src/border/BorderWalls";
import { knockoutRespawn } from "../../src/deep/knockout";
import { lanternKeeperAvatar } from "../../src/woodsman/forestAvatars";
import { game } from "../../src/game";
import { createNightClockProps } from "../../src/night/clock";
import { FixtureLantern } from "../../src/night/FixtureLantern";
import { readGroundHeight } from "../../src/night/ground";
import {
    NightCarryTrait,
    type CarriedLightOptions,
} from "../../src/night/light";
import type { DeepBudget } from "../../src/deep/population";
import { night, nightPrefab } from "../../src/night/night.plugin";
import { start } from "./scene";
import { landmarks } from "../../src/landmarks/landmarks.plugin";
import type { LandmarkSite } from "../../src/landmarks/sites";

//  The Deep at an hour of the night's cycle: the night's entity, the
//  character spawn the woodsman takes, and the game's own plugins, on the
//  engine's flat meadow, which lies inside the forest edge's line, or on
//  the forest edge itself, where the Deep's bands lie, with the round
//  map's walls where the rules read the valley. Mounted headless and
//  closed when the case ends.

export interface DeepNightScene extends MountedScene {
    step: (seconds: number) => void;
    /** A player joined as a room joins one, the player's character
     *  standing at `x`, `z`. */
    join: (
        name: string,
        x: number,
        z: number,
    ) => { player: PlayerEntity; character: Entity };
    /** Stands `character` on the ground at `x`, `z`, at rest, and takes a
     *  tick. */
    moveTo: (character: Entity, x: number, z: number) => void;
    /** Takes `player` out of the room, as a closed tab does, and takes a
     *  tick. */
    leave: (player: PlayerEntity) => void;
}

export interface DeepNightOptions {
    /** The second of the night's cycle the clock opens on. */
    second: number;
    map?: MapName;
    /** The light every character carries, as a scene hands it; none
     *  where left out. */
    carried?: CarriedLightOptions;
    /** A level-1 fixture lantern at each point. */
    lanterns?: readonly (readonly [number, number])[];
    /** The Deep's ceilings and refill, over the game's own. */
    budget?: DeepBudget;
    /** The navmesh the Landscape builds: the whole map's where left out. */
    navMesh?: LandscapeNavMeshOptions;
    /** The landmarks the world holds, in place of the game's. */
    sites?: readonly LandmarkSite[];
    /** The ticks a second the world steps at: the game's own where left
     *  out. */
    tickRate?: TickRate;
}

export async function openDeepNight({
    second,
    map = "meadow",
    carried,
    lanterns = [],
    budget,
    navMesh,
    sites,
    tickRate,
}: DeepNightOptions): Promise<DeepNightScene> {
    function Scene() {
        return (
            <Landscape
                map={map}
                {...(navMesh && { navMesh })}
                {...createNightClockProps(second)}
            >
                <SceneEntity
                    prefab={nightPrefab}
                    traits={carried ? [NightCarryTrait(carried)] : []}
                />
                {lanterns.map(([x, z]) => (
                    <FixtureLantern
                        key={`${x},${z}`}
                        position={[x, 0, z]}
                        level={1}
                    />
                ))}
                <CharacterSpawn
                    position={[0, 0, 0]}
                    avatar={lanternKeeperAvatar}
                    respawn={knockoutRespawn}
                />
                <BorderWalls />
            </Landscape>
        );
    }
    const world = createGameWorld(
        defineGame({
            name: game.name,
            start: game.start,
            ...(tickRate !== undefined && { tickRate }),
            plugins: game.plugins.map((plugin) => {
                if (budget && plugin.name === "night")
                    return night({ deep: budget });
                if (sites && plugin.name === "landmarks")
                    return landmarks({ sites });
                return plugin;
            }),
        }),
    );
    //  Before the mount, so a fixture lantern's tank counts from it.
    setUnixSeconds(readWritableWorld(world), start);
    const mounted = await mountHeadlessScene(Scene, world);
    onTestFinished(async () => {
        await mounted.unmount();
        mounted.world.destroy();
    });
    const writable = readWritableWorld(mounted.world);
    const step = (seconds: number) => stepSeconds(mounted, seconds);
    const moveTo = (character: Entity, x: number, z: number) => {
        teleport(requireAuthority(writable), character, {
            position: { x, y: readGroundHeight(mounted.world, x, z) + 0.5, z },
            keepVelocity: false,
        });
        step(1 / 30);
    };
    return {
        ...mounted,
        step,
        moveTo,
        join: (name, x, z) => {
            const player = addPlayer(writable, { name });
            const character = findCharacter(mounted.world, player);
            if (!character) throw new Error(`${name} spawned no character.`);
            moveTo(character, x, z);
            return { player, character };
        },
        leave: (player) => {
            removePlayer(writable, player);
            step(1 / 30);
        },
    };
}
