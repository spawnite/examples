import { create } from "@react-three/test-renderer";
import { topLevel } from "../../src/land/levels";
import {
    loadMap,
    mountHeadlessScene,
    RoomStatus,
    useRoom,
    WorldProvider,
    type SoundProps,
} from "@spawnite/engine";
import {
    createGameWorld,
    createSaveSession,
    findController,
    readTrait,
    readUnixSeconds,
    requireAuthority,
    SaveHost,
    setTrait,
    stepWorld,
    writeCommand,
} from "@spawnite/engine/core";
import {
    drainEvents,
    hearStreamedEvent,
    setUnixSeconds,
    settleHeadlessScene,
} from "@spawnite/engine/testing";
import {
    rainLoop,
    treePlant as planting,
    upgrade,
} from "@spawnite/assets/sounds";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
    DockBoardTrait,
    findDockBoard,
    trackSteps,
} from "../../src/dock/dockBoard";
import { islandDaySeconds } from "../../src/weather/dayClock";
import { game } from "../../src/game";
import {
    findPavilion,
    pavilionProject,
    PavilionTrait,
    pavilionStages,
} from "../../src/juice/pavilion";
import { BoatTrait, findBoat } from "../../src/dock/boat";
import {
    findJuicery,
    PressTrait,
    TreasuryTrait,
    TreePlantedEvent,
} from "../../src/juice/stations";
import { lime } from "../../src/juice/cargo";
import { JuiceryTrait } from "../../src/juice/upgrades";
import { findTreasury } from "../../src/juice/treasury";
import { addCargo } from "@spawnite/engine/carrying";
import {
    drawWeather,
    findWeather,
    readWindow,
    Weather,
    IslandWeatherTrait,
} from "../../src/weather/weather";
import { IslandChain } from "../../src/scenes/IslandChain";
import { BeachPavilion } from "../../src/views/BeachPavilion";
import { ChainSounds } from "../../src/views/ChainViews";
import { DockDressing } from "../../src/views/DockDressing";
import { IslandWeather } from "../../src/views/IslandWeather";
import { checkpoint, join, openBareIslandAt, type Saved } from "../island";

//  The island's map loads when its Landscape mounts; the pavilion's view
//  reads it for its site and its lanterns without one here.
await loadMap("island");

//  Nothing but the weather window's quiet loop sounds as an island opens
//  until the player acts: no chime for a stage the record already held,
//  and no burst of events.

const mounted: string[] = [];
//  The loudest each sound played at, by its URL.
const loudest = new Map<string, number>();
//  The fade-in each sound mounted with, by its URL.
const fadeIns = new Map<string, number | undefined>();
//  The fade-out each sound mounted with, by its URL.
const fadeOuts = new Map<string, number | undefined>();

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    Sound: ({ url, volume = 1, fadeInSeconds, fadeOutSeconds }: SoundProps) => {
        mounted.push(url);
        fadeIns.set(url, fadeInSeconds);
        fadeOuts.set(url, fadeOutSeconds);
        loudest.set(url, Math.max(loudest.get(url) ?? 0, volume));
        return null;
    },
    InstancedModel: () => null,
}));

//  The island's map loads when its Landscape mounts; the pavilion and the
//  dock dressing read it at their first draw without one.
await loadMap("island");

beforeEach(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterEach(() => {
    mounted.length = 0;
    loudest.clear();
    fadeIns.clear();
    fadeOuts.clear();
    useRoom.setState({ status: RoomStatus.Closed });
    vi.unstubAllGlobals();
});

/** A wall-clock second inside the next rain window of `world`'s seed. */
function findRainSecond(world: ReturnType<typeof createGameWorld>) {
    const seed = readTrait(findWeather(world)!, IslandWeatherTrait)!.seed;
    let day = Math.floor(readUnixSeconds(world) / islandDaySeconds) + 1;
    while (drawWeather(seed, day) !== Weather.Rain) day++;
    return readWindow(seed, day)!.startsAtSeconds + 60;
}

interface OpeningOptions {
    saved?: Saved;
    /** Seconds the views watch before the record loads. */
    loadAfterSeconds?: number;
    /** What happens once the opening has played, as the page watches. */
    /** The wall clock as the page opens, a second in a rain window
     *  unless given. */
    unixSeconds?: number;
    /** Whether the weather's loop counts; a case about the chain's
     *  sounds leaves it out. */
    hearsWeather?: boolean;
    /** What lands with the record as the page joins. */
    onJoin?: (world: ReturnType<typeof createGameWorld>) => void;
    afterOpening?: (world: ReturnType<typeof createGameWorld>) => void;
}

/** The island's sound views over `saved`, loaded after they mount, as a
 *  page's record arrives, inside a rain window, played for four seconds. */
async function listOpeningSounds({
    saved = null,
    loadAfterSeconds = 0,
    afterOpening,
    onJoin,
    hearsWeather = false,
    unixSeconds,
}: OpeningOptions = {}) {
    const world = createGameWorld(game);
    const scene = await mountHeadlessScene(IslandChain, world);
    stepWorld(world);
    setUnixSeconds(world, unixSeconds ?? findRainSecond(world));
    //  The views' renderer beside the scene, each of its calls under the
    //  scene's settle, which holds React's act.
    const settle = (work: () => void | Promise<void>) =>
        settleHeadlessScene(scene, work);
    let renderer!: Awaited<ReturnType<typeof create>>;
    await settle(async () => {
        renderer = await create(
            <WorldProvider world={world}>
                <IslandWeather />
                <BeachPavilion />
                <DockDressing />
                <ChainSounds />
            </WorldProvider>,
        );
    });
    //  Each frame steps the world and hands its events to the views, as
    //  the page's frame loop does.
    drainEvents(world);
    const playFor = async (seconds: number) => {
        for (let frame = 0; frame < seconds * 60; frame++)
            await settle(async () => {
                stepWorld(world);
                drainEvents(world);
                await renderer.advanceFrames(1, 1 / 60);
            });
    };
    await playFor(loadAfterSeconds);
    const session = createSaveSession(world, {
        account: () => ({ id: "ada" }),
        host: SaveHost.Page,
    });
    await settle(async () => {
        expect(session.load(saved).ok).toBe(true);
        stepWorld(world);
        onJoin?.(world);
        drainEvents(world);
    });
    await playFor(4);
    if (afterOpening) {
        await settle(async () => {
            stepWorld(world);
            afterOpening(world);
        });
        await playFor(1 / 60);
    }
    await settle(() => renderer.unmount());
    await scene.unmount();
    world.destroy();
    return [...new Set(mounted)].filter(
        (url) => hearsWeather || url !== rainLoop,
    );
}

/** A wall-clock second the built record is saved and opened at. */
const savedAt = 1_800_000_000;

/** A record with the dock and the pavilion built, and a press at work. */
async function saveBuiltIsland() {
    //  At the top level, whose dock, press and pavilion the record keeps
    //  built.
    const island = await openBareIslandAt(topLevel, null, savedAt, game);
    const authority = requireAuthority(island.world);
    setTrait(authority, findDockBoard(island.world)!, DockBoardTrait, {
        earned: trackSteps.map(({ id }) => id),
    });
    setTrait(authority, findPavilion(island.world)!, PavilionTrait, {
        built: pavilionStages.length,
    });
    const press = island.world
        .query(PressTrait)
        .find((entity) => readTrait(entity, PressTrait)?.press === 0)!;
    addCargo(authority, press, Array(4).fill({ cargo: lime }));
    stepWorld(island.world);
    expect(readTrait(press, PressTrait)?.startedAtSeconds).not.toBe(0);
    return checkpoint(island);
}

it("plays only the rain's quiet loop as a fresh island opens inside a rain window", async () => {
    expect(await listOpeningSounds({ hearsWeather: true })).toEqual([rainLoop]);
    //  At its quiet level and no louder, faded in and out on the audio
    //  clock, so a slow load never skips the fade and the window's end
    //  never cuts it.
    expect(loudest.get(rainLoop)).toBe(0.2);
    expect(fadeIns.get(rainLoop)).toBe(3);
    expect(fadeOuts.get(rainLoop)).toBe(3);
}, 30_000);

it("plays nothing as a record with its dock and pavilion built and a press at work loads", async () => {
    expect(
        await listOpeningSounds({
            saved: await saveBuiltIsland(),
            unixSeconds: savedAt,
        }),
    ).toEqual([]);
}, 30_000);

it("plays nothing as a built record loads two seconds after the page opens", async () => {
    const sounds = await listOpeningSounds({
        saved: await saveBuiltIsland(),
        loadAfterSeconds: 2,
        unixSeconds: savedAt,
    });
    expect(sounds).toEqual([]);
}, 30_000);

it("chimes once for a pavilion stage paid while the page watches", async () => {
    const sounds = await listOpeningSounds({
        onJoin: (world) => {
            const authority = requireAuthority(world);
            //  The pavilion stands on the shore, which the top level opens.
            setTrait(authority, findJuicery(world)!, JuiceryTrait, {
                level: topLevel,
            });
            setTrait(authority, findBoat(world)!, BoatTrait, { sailed: 2 });
            setTrait(authority, findPavilion(world)!, PavilionTrait, {
                built: 1,
            });
            const { coins } = pavilionStages[1].ask as { coins: number };
            setTrait(authority, findTreasury(world)!, TreasuryTrait, { coins });
        },
        //  Paid as a player's command, so the stage builds and its event
        //  comes from the pavilion's own step.
        afterOpening: (world) => {
            const { character } = join(world);
            writeCommand(
                requireAuthority(world),
                findController(world, character)!,
                {
                    command: pavilionProject.commands.payPavilionStage,
                    payload: { built: 1 },
                },
            );
        },
    });
    expect(sounds).toEqual([upgrade]);
    expect(mounted.filter((url) => url === upgrade)).toHaveLength(1);
}, 30_000);

it("hushes a tree planted as the page joins, and plays one planted after", async () => {
    const sounds = await listOpeningSounds({
        onJoin: (world) =>
            hearStreamedEvent(world, TreePlantedEvent, {
                socket: 0,
                planter: null,
            }),
    });
    expect(sounds).toEqual([]);
    const later = await listOpeningSounds({
        afterOpening: (world) =>
            hearStreamedEvent(world, TreePlantedEvent, {
                socket: 0,
                planter: null,
            }),
    });
    expect(later).toEqual([planting]);
}, 30_000);

it("hushes a tree planted as the page joins a room two seconds after it opens", async () => {
    const sounds = await listOpeningSounds({
        loadAfterSeconds: 2,
        onJoin: (world) => {
            useRoom.setState({ status: RoomStatus.Joined });
            hearStreamedEvent(world, TreePlantedEvent, {
                socket: 0,
                planter: null,
            });
        },
    });
    expect(sounds).toEqual([]);
}, 30_000);
