import { onTestFinished } from "vitest";
import { Vector3 } from "three";
import {
    createGameWorld,
    defineGame,
    Entity,
    Landscape,
    mountHeadlessScene,
    stepSeconds,
    type LandscapeNavMeshOptions,
    type MountedScene,
    type Plugin,
} from "@spawnite/engine";
import {
    HealthTrait,
    readGameSecondsAfter,
    readTickRate,
    readUnixSeconds,
    requireAuthority,
    setTimeOfDay,
} from "@spawnite/engine/core";
import {
    addPlayer,
    joinPage,
    readWritableWorld,
    spawnBareCharacter,
    runAuthoritativeSystemForTest,
    setTraitForTest,
    setUnixSeconds,
    setWorldRole,
    WorldRole,
    type JoinPageOptions,
    type JoinPageResult,
} from "@spawnite/engine/testing";
import { LanternTrait, type LanternLevel } from "../../src/lantern/lantern";
import { grantSpark } from "../../src/lantern/levels";
import type { Spark } from "../../src/lantern/sparks";
import { game } from "../../src/game";
import { landmarks } from "../../src/landmarks/landmarks.plugin";
import type { LandmarkSite } from "../../src/landmarks/sites";
import { createNightClockProps, readCycleHour } from "../../src/night/clock";
import { GatheringNodes } from "../../src/gathering/GatheringNodes";
import { FixtureLantern } from "../../src/night/FixtureLantern";
import { setNightKnobs } from "../../src/night/knobs";
import {
    NightCarryTrait,
    type CarriedLightOptions,
} from "../../src/night/light";
import { nightPrefab } from "../../src/night/night.plugin";
import { PinePlaza } from "../../src/pine/PinePlaza";
import { SiegeStage, SiegeTrait } from "../../src/night/siege";
import { isPineSiege } from "../../src/pine/eventTrait";
import type { SaveRecord } from "@spawnite/schema";
import { openWorldRecord } from "../world/worldRecord";

//  The night on the engine's flat 100 m meadow, or on the forest edge with
//  its forest standing, its clock opened at a second of the cycle, with
//  stand-in lanterns where a case puts them, mounted headless on the
//  game's own plugins. A night opened as a room joins pages, each the same
//  scene on a page's world, as a player's page holds it. A case closes it
//  as it ends, and the bench (`scripts/bench/`) after each run.

export interface NightScene extends MountedScene {
    step: (seconds: number) => void;
    /** Moves the world's Unix clock `seconds` on at once, which a first
     *  bell's own dusk reads, and steps a tick: its night's minutes
     *  without stepping each tick of them. */
    jumpUnix: (seconds: number) => void;
    /** Stands the world's day clock at `second` of the cycle, and steps a
     *  tick. */
    moveClock: (second: number) => void;
    /** A page joined to this night, which must have opened as a room, as
     *  `options` names its player, or a spectator's. */
    joinPage: (options?: JoinPageOptions) => Promise<JoinPageResult>;
    /** The world's record as a checkpoint reads it, on the game's world
     *  saves. Throws where the night opened with no `worldRecord`. */
    readRecord: () => SaveRecord;
}

/** What `openNight` and `mountNight` take: where the night opens and on
 *  what. */
export interface NightOptions {
    second: number;
    lanterns?: readonly (readonly [number, number])[];
    level?: LanternLevel;
    /** The sparks each lantern's group holds, so a bell from level 3
     *  calls a rise; none where left out. */
    sparks?: readonly Spark[];
    plugins?: readonly Plugin[];
    /** The world's role, such as a room's; the engine's default where
     *  none is given. */
    role?: WorldRole;
    /** The light every character carries, as a scene hands it; none
     *  where left out. */
    carried?: CarriedLightOptions;
    /** The engine's flat meadow, or the game's forest edge or 2.4 km
     *  valley with its trees and rocks, whose slopes and trunks a route
     *  walks round. The valley's rules read it only where the load names it
     *  in `SCENE_GAME_MAP`, as the bench's gather cases do. */
    map?: "meadow" | "forest-edge" | "valley";
    /** The Landscape's navmesh, for a character a walk command sends; the
     *  whole map's where left out. */
    navMesh?: LandscapeNavMeshOptions;
    /** The sites the world holds, in place of the game's, which stand off
     *  the meadow. */
    sites?: readonly LandmarkSite[];
    /** Whether the scene holds the Pine's plaza, whose room runs the
     *  Pine's event; none where left out. */
    pine?: boolean;
    /** Mounts the map's gathering nodes. Leave them out for a fixture that
     *  exercises neither gathering nor its colliders. Defaults to true. */
    gathering?: boolean;
    /** Where a player's character stands, as a player near the lanterns
     *  the night's watchers stand for; none where left out. */
    keeper?: readonly [number, number];
    /** The world's record the room loads before its first step, as a
     *  restarted room does, on the game's world saves: null for a new
     *  world's. None where left out. */
    worldRecord?: unknown;
}

/** Takes the close of each world the night mounts, its own and each
 *  page's: a case's `onTestFinished`, or the bench's list. */
export type CloseKeeper = (close: () => Promise<void>) => void;

/** The night opened `second` seconds into its cycle, a fixture lantern at
 *  `level` at each of `lanterns`, its group holding `sparks`, on the game's
 *  plugins and `plugins`, each world it mounts handed to `keepClose` to
 *  close. */
export async function mountNight(
    {
        second,
        lanterns = [[0, 0]],
        level = 1,
        sparks = [],
        plugins = [],
        role,
        carried,
        map = "meadow",
        sites,
        navMesh,
        pine = false,
        gathering = true,
        keeper,
        worldRecord,
    }: NightOptions,
    keepClose: CloseKeeper,
): Promise<NightScene> {
    function Scene() {
        return (
            <Landscape
                map={map}
                navMesh={navMesh}
                {...createNightClockProps(second)}
            >
                <Entity
                    prefab={nightPrefab}
                    traits={carried ? [NightCarryTrait(carried)] : []}
                />
                {lanterns.map(([x, z]) => (
                    <FixtureLantern
                        key={`${x},${z}`}
                        position={[x, 0, z]}
                        level={level}
                    />
                ))}
                {gathering && map !== "meadow" && <GatheringNodes />}
                {pine && <PinePlaza />}
            </Landscape>
        );
    }
    const nightGame = defineGame({
        name: game.name,
        start: game.start,
        plugins: [
            ...game.plugins.map((plugin) =>
                sites && plugin.name === "landmarks"
                    ? landmarks({ sites })
                    : plugin,
            ),
            ...plugins,
        ],
    });
    /** The scene mounted on a new world of `worldRole`, its close kept. */
    const mount = async (worldRole: WorldRole | undefined) => {
        const world = createGameWorld(nightGame);
        if (worldRole) setWorldRole(readWritableWorld(world), worldRole);
        const mounted = await mountHeadlessScene(Scene, world);
        keepClose(async () => {
            await mounted.unmount();
            mounted.world.destroy();
        });
        return mounted;
    };
    const mounted = await mount(role);
    const step = (seconds: number) => stepSeconds(mounted, seconds);
    const record =
        worldRecord === undefined
            ? undefined
            : openWorldRecord(mounted.world, worldRecord, { game });
    if (keeper) {
        const [x, z] = keeper;
        const world = readWritableWorld(mounted.world);
        addPlayer(world, {
            name: "keeper",
            controlled: spawnBareCharacter(world, {
                position: new Vector3(x, 0, z),
                facing: 0,
                health: HealthTrait.schema,
            }),
        });
    }
    //  One step gives each fixture lantern its group, as a room's first
    //  step does.
    if (role !== WorldRole.Page) step(1 / 60);
    //  A page's world gives its lanterns no group, so it holds no spark.
    if (sparks.length > 0 && role === WorldRole.Page)
        throw new Error(
            "mountNight: a page's world gives its lanterns no group to hold sparks; open the night as a room.",
        );
    for (const lantern of mounted.world.query(LanternTrait)) {
        const group = lantern.get(LanternTrait)?.group;
        for (const spark of sparks)
            if (group)
                grantSpark(requireAuthority(mounted.world), group, spark);
    }
    return {
        ...mounted,
        step,
        jumpUnix: (seconds) => {
            setUnixSeconds(
                readWritableWorld(mounted.world),
                readUnixSeconds(mounted.world) + seconds,
            );
            step(1 / readTickRate(mounted.world));
        },
        moveClock: (second) => {
            runAuthoritativeSystemForTest(
                { world: mounted.world, step: () => step(1 / 60) },
                (authority) => setTimeOfDay(authority, readCycleHour(second)),
            );
        },
        joinPage: async (options) => {
            const page = await mount(WorldRole.Page);
            return joinPage(
                mounted.world,
                readWritableWorld(page.world),
                options,
            );
        },
        readRecord: () => {
            if (!record)
                throw new Error(
                    "readRecord: the night opened with no worldRecord.",
                );
            return record.read();
        },
    };
}

/** The night opened `second` seconds into its cycle, a fixture lantern at
 *  `level` at each of `lanterns`, on the game's plugins and `plugins`,
 *  closed when the case ends. Call it in a case. */
export function openNight(options: NightOptions): Promise<NightScene> {
    return mountNight(options, (close) => onTestFinished(close));
}

/** Ends the ready wait before each of `night`'s ward sieges' first wave now, as
 *  its clock reaching the end would, and steps a second: for a case that
 *  tests nothing of the bell's lead, which cost about 10 s at a load of 50
 *  when it was 30 s. Throws where no siege waits on its ready time. */
export function stepPastReady(night: NightScene) {
    if (endWaits(night, [SiegeStage.Ready]) === 0)
        throw new Error("stepPastReady: no siege waits on its ready time.");
    night.step(1);
}

/** Brings `night`'s home waves out as fast as a room's knobs let them: for a
 *  case that fights a whole night and tests nothing of its pace. */
export function quickenReleases(night: NightScene) {
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => night.step(1 / 60) },
        (step) => setNightKnobs(step, { stream: { cadenceSeconds: 0.5 } }),
    );
}

/** Ends the wait before each ward siege's next wave now, as its clock reaching
 *  the end would: the defenders' ready time or the gap after a wave. For a
 *  case that fights a night and tests neither wait, so it steps the
 *  night's waves alone. Does nothing while no siege waits. */
export function endWait(night: NightScene) {
    endWaits(night, [SiegeStage.Ready, SiegeStage.Gap]);
}

/** Ends the stage of each ward siege in one of `stages` now, the Pine's
 *  event left to its own clock; returns how many. */
function endWaits(night: NightScene, stages: readonly SiegeStage[]) {
    let ended = 0;
    for (const siege of night.world.query(SiegeTrait)) {
        if (isPineSiege(siege)) continue;
        const stage = siege.get(SiegeTrait)?.stage;
        if (stage === undefined || !stages.includes(stage)) continue;
        setTraitForTest(siege, SiegeTrait, {
            stageEndAtSeconds: readGameSecondsAfter(night.world, 0),
        });
        ended++;
    }
    return ended;
}

/** Bench bot `number`'s character at `x`, `z`, its player named and
 *  keyed as the room's bots are. */
export function joinBench(
    world: Parameters<typeof spawnBareCharacter>[0],
    number: number,
    [x, z]: [number, number],
) {
    const character = spawnBareCharacter(world, {
        position: new Vector3(x, 0, z),
        facing: 0,
        health: HealthTrait.schema,
    });
    addPlayer(world, {
        name: `Bot ${number}`,
        account: `bot-${number}`,
        controlled: character,
    });
    return character;
}
