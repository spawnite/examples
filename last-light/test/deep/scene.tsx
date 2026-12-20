import { onTestFinished } from "vitest";
import {
    CharacterSpawn,
    createGameWorld,
    defineGame,
    Landscape,
    mountHeadlessScene,
    stepSeconds,
    type MountedScene,
} from "@spawnite/engine";
import {
    dealDamage,
    findCharacter,
    findCommandResult,
    readGameSecondsAfter,
    readTickRate,
    readUnixSeconds,
    requireAuthority,
    RespawningTrait,
    writeCommand,
    type CommandReceipt,
    teleport,
    type Entity,
    type PlayerEntity,
    type TickRate,
} from "@spawnite/engine/core";
import {
    addPlayer,
    readWritableWorld,
    removePlayer,
    setTraitForTest,
    setUnixSeconds,
} from "@spawnite/engine/testing";
import { deep } from "../../src/deep/deep.plugin";
import { HealItem } from "../../src/deep/heals";
import { knockoutRespawn } from "../../src/deep/knockout";
import { readRespawnMode, RespawnMode } from "../../src/deep/respawn";
import { lanternKeeperAvatar } from "../../src/woodsman/forestAvatars";
import { game } from "../../src/game";
import { landmarks } from "../../src/landmarks/landmarks.plugin";
import { writeUse } from "../quickUse/use";
import type { LandmarkSite } from "../../src/landmarks/sites";
import { type LanternLevel } from "../../src/lantern/lantern";
import { readGroundHeight } from "../../src/night/ground";
import { spawnTestLantern } from "../group/fixtures";

//  The knockout on the engine's 100 m meadow: the game's own plugins, and
//  the character spawn the forest edge's woodsman takes, its respawn the
//  knockout's, mounted headless and closed when the case ends.

/** Where the scene's characters spawn, away from every case's lanterns. */
export const spawnPoint = [-30, 0, -30] as const;

/** The Unix second the case's clock starts at. */
export const start = 1_800_000_000;

export interface DeepScene extends MountedScene {
    step: (seconds: number) => void;
    /** A player joined as a room joins one, the player's character
     *  standing at `x`, `z`. */
    join: (
        name: string,
        x: number,
        z: number,
    ) => { player: PlayerEntity; character: Entity };
    /** `player`'s `order` sent as the player's key sends it, a heal's as
     *  quick use's, a step taken, and its result. */
    ask: (
        player: PlayerEntity,
        order: keyof typeof deep.commands | "bandage" | "tonic",
    ) => CommandReceipt | null;
    /** `player` gone for good, as a player who quits goes, and a step
     *  taken. */
    leave: (player: PlayerEntity) => void;
    /** Takes `character`'s whole health, as a shade's last blow does, and
     *  a step taken. */
    knockOut: (character: Entity) => void;
    /** Brings the downed `character`'s respawn to `seconds` from now, as
     *  the wait's end nearing would, for a case that reads how the wait
     *  ends rather than its three minutes, which cost about 60 s at a load
     *  of 50. */
    bringRespawn: (character: Entity, seconds: number) => void;
    /** Moves the world's Unix clock `seconds` on at once and steps a
     *  tick, for a case that reads a Unix deadline's end, such as a
     *  combat mark's end, rather than each tick before it. */
    jumpUnix: (seconds: number) => void;
    /** Stands `character` at `x`, `z`, at rest. */
    moveTo: (character: Entity, x: number, z: number) => void;
    /** A lantern at `x`, `z` planted by `planter`, burning unless `isLit`
     *  is false. */
    plant: (
        x: number,
        z: number,
        planter: string,
        options?: { level?: LanternLevel; isLit?: boolean },
    ) => Entity;
}

/** The landmarks, map and tick rate for the headless scene. */
export interface DeepSceneOptions {
    map?: "meadow" | "forest-edge";
    sites?: readonly LandmarkSite[];
    tickRate?: TickRate;
}

export async function openDeep(
    options: DeepSceneOptions = {},
): Promise<DeepScene> {
    function Scene() {
        return (
            <Landscape map={options.map ?? "meadow"}>
                <CharacterSpawn
                    position={[...spawnPoint]}
                    avatar={lanternKeeperAvatar}
                    respawn={knockoutRespawn}
                />
            </Landscape>
        );
    }
    const world = createGameWorld(
        defineGame({
            name: game.name,
            start: game.start,
            ...(options.tickRate !== undefined && {
                tickRate: options.tickRate,
            }),
            plugins: options.sites
                ? game.plugins.map((plugin) =>
                      plugin.name === "landmarks"
                          ? landmarks({ sites: options.sites })
                          : plugin,
                  )
                : game.plugins,
        }),
    );
    const mounted = await mountHeadlessScene(Scene, world);
    onTestFinished(async () => {
        await mounted.unmount();
        mounted.world.destroy();
    });
    const writable = readWritableWorld(mounted.world);
    setUnixSeconds(writable, start);
    const step = (seconds: number) => stepSeconds(mounted, seconds);
    const moveTo = (character: Entity, x: number, z: number) => {
        teleport(requireAuthority(writable), character, {
            position: {
                x,
                y: readGroundHeight(mounted.world, x, z) + 0.5,
                z,
            },
            keepVelocity: false,
        });
        step(0.5);
    };
    return {
        ...mounted,
        step,
        join: (name, x, z) => {
            const player = addPlayer(writable, { name });
            const character = findCharacter(mounted.world, player);
            if (!character) throw new Error(`${name} spawned no character.`);
            moveTo(character, x, z);
            return { player, character };
        },
        leave: (player) => {
            removePlayer(writable, player);
            step(0.5);
        },
        knockOut: (character) => {
            dealDamage(requireAuthority(writable), character, { amount: 100 });
            step(0.1);
        },
        bringRespawn: (character, seconds) =>
            setTraitForTest(character, RespawningTrait, {
                respawnAtSeconds: readGameSecondsAfter(mounted.world, seconds),
            }),
        jumpUnix: (seconds) => {
            setUnixSeconds(writable, readUnixSeconds(mounted.world) + seconds);
            step(1 / readTickRate(mounted.world));
        },
        moveTo,
        ask: (player, order) => {
            const authority = requireAuthority(writable);
            const entity = findCharacter(mounted.world, player);
            const id =
                (order === "bandage" || order === "tonic") && entity
                    ? writeUse(
                          writable,
                          { player, character: entity },
                          order === "tonic" ? HealItem.Tonic : HealItem.Bandage,
                      )
                    : order === "revive" || order === "giveUp"
                      ? writeCommand(authority, player, {
                            command: deep.commands[order],
                            payload: {},
                        })
                      : order === "respawn"
                        ? writeCommand(authority, player, {
                              command: deep.commands.respawn,
                              payload: {
                                  mode: entity
                                      ? readRespawnMode(
                                            mounted.world,
                                            player,
                                            entity,
                                        )
                                      : RespawnMode.Free,
                              },
                          })
                        : null;
            step(0.1);
            return id === null
                ? null
                : findCommandResult(mounted.world, player, id);
        },
        plant: (x, z, planter, { level = 1, isLit = true } = {}) =>
            spawnTestLantern(writable, {
                position: [x, 0, z],
                level,
                emptyAtSeconds: isLit ? start + 86_400 : start - 1,
                planter,
            }),
    };
}
