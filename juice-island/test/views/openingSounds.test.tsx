import { create } from "@react-three/test-renderer";
import { useEffect } from "react";
import { topLevel } from "../../src/land/levels";
import {
    loadMap,
    mountHeadlessScene,
    RoomStatus,
    useRoom,
    WorldProvider,
    type MusicProps,
    type PlaySoundOptions,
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
    bottleClink,
    courseFinish,
    fruitPlop,
    holdfastCoin,
    invite,
    pickup,
    purchase,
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
import { game } from "../../src/tapGame";
import {
    findPavilion,
    pavilionProject,
    PavilionTrait,
    pavilionStages,
} from "../../src/juice/pavilion";
import { BoatTrait, findBoat } from "../../src/dock/boat";
import {
    findCounter,
    findJuicery,
    findPressPart,
    findSocket,
    OpeningStep,
    OpeningStepPaidEvent,
    PressTrait,
    TreasuryReceiptEvent,
    TreasuryTrait,
    TreePlantedEvent,
} from "../../src/juice/stations";
import { lime, limeJuice } from "../../src/juice/cargo";
import { IslandAction, writeIslandLog } from "../../src/records/islandRecord";
import { IslandUpgrade } from "../../src/juice/recipes";
import { JuiceryTrait } from "../../src/juice/upgrades";
import { findTreasury } from "../../src/juice/treasury";
import { addCargo, CargoMovedEvent } from "@spawnite/engine/carrying";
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

// The music and weather can loop as the island opens. Loading a saved
// island must not replay the sounds of the crew's earlier work.

const mounted: string[] = [];
const music: string[] = [];
const distances = new Map<string, number>();
//  The loudest each sound played at, by its URL.
const loudest = new Map<string, number>();
//  The fade-in each sound mounted with, by its URL.
const fadeIns = new Map<string, number | undefined>();
//  The fade-out each sound mounted with, by its URL.
const fadeOuts = new Map<string, number | undefined>();

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    preloadSound: vi.fn(),
    Music: ({ state, states }: MusicProps) => {
        const track = state && states[state];
        useEffect(() => {
            if (track && track.loop && track.volume !== 0)
                music.push(track.url);
        }, [track]);
        return null;
    },
    playSound: (url: string, options: PlaySoundOptions = {}) => {
        mounted.push(url);
        if (options.maxDistance) distances.set(url, options.maxDistance);
    },
    Sound: ({
        url,
        volume = 1,
        fadeInSeconds,
        fadeOutSeconds,
        maxDistance,
    }: SoundProps) => {
        mounted.push(url);
        if (maxDistance) distances.set(url, maxDistance);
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
    music.length = 0;
    distances.clear();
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
    writeIslandLog(authority, island.world, {
        action: IslandAction.Hired,
        thing: "worker",
        player: null,
    });
    const spout = findPressPart(island.world, { part: "spout", press: 0 })!;
    addCargo(authority, spout, { cargo: limeJuice });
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

it("keeps one music loop through the first planting", async () => {
    await listOpeningSounds({
        afterOpening: (world) =>
            hearStreamedEvent(world, TreePlantedEvent, {
                socket: 0,
                planter: null,
            }),
    });
    expect(music).toEqual([expect.stringMatching(/\.mp3$/)]);
}, 30_000);

it("plays only rain on the effects bus as a fresh island opens inside a rain window", async () => {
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
        onJoin: (world) => join(world),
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

it("rings once per payment, including a stand sale with no cargo flight on this page", async () => {
    await listOpeningSounds({
        afterOpening: (world) => {
            hearStreamedEvent(world, TreasuryReceiptEvent, {
                cargo: "lime",
                count: 4,
                unit: 1,
                coins: 4,
            });
            expect(mounted.filter((url) => url === holdfastCoin)).toHaveLength(
                1,
            );
            for (let bottle = 0; bottle < 2; bottle++)
                hearStreamedEvent(world, CargoMovedEvent, {
                    from: null,
                    to: findCounter(world)!,
                    cargo: "lime-juice",
                    data: null,
                });
            hearStreamedEvent(world, TreasuryReceiptEvent, {
                cargo: "lime-juice",
                count: 2,
                unit: 6,
                coins: 12,
            });
            hearStreamedEvent(world, OpeningStepPaidEvent, {
                opening: OpeningStep.BottleSold,
                coins: 15,
            });
        },
    });
    expect(mounted.filter((url) => url === holdfastCoin)).toHaveLength(2);
}, 30_000);

it("leaves a bottle silent as it leaves the spout", async () => {
    await listOpeningSounds({
        afterOpening: (world) => {
            const spout = findPressPart(world, { part: "spout", press: 0 })!;
            hearStreamedEvent(world, CargoMovedEvent, {
                from: spout,
                to: null,
                cargo: limeJuice.name,
                data: null,
            });
        },
    });
    expect(mounted).not.toContain(bottleClink);
}, 30_000);

it("clinks when a fresh bottle appears at the spout", async () => {
    await listOpeningSounds({
        onJoin: (world) =>
            setTrait(
                requireAuthority(world),
                findJuicery(world)!,
                JuiceryTrait,
                { level: 2 },
            ),
        afterOpening: (world) => {
            const spout = findPressPart(world, { part: "spout", press: 0 })!;
            addCargo(requireAuthority(world), spout, { cargo: limeJuice });
        },
    });
    expect(mounted.filter((url) => url === bottleClink)).toHaveLength(1);
}, 30_000);

it("pays out a first planting even without a sale", async () => {
    await listOpeningSounds({
        afterOpening: (world) =>
            hearStreamedEvent(world, OpeningStepPaidEvent, {
                opening: OpeningStep.TreePlanted,
                coins: 15,
            }),
    });
    expect(mounted.filter((url) => url === holdfastCoin)).toHaveLength(1);
}, 30_000);

it("sounds one basket per station even when several fruit move on one tick", async () => {
    await listOpeningSounds({
        afterOpening: (world) => {
            const from = findSocket(world, 0)!;
            const to = world.query(PressTrait)[0];
            for (let fruit = 0; fruit < 3; fruit++) {
                hearStreamedEvent(world, CargoMovedEvent, {
                    from,
                    to: null,
                    cargo: lime.name,
                    data: null,
                });
                hearStreamedEvent(world, CargoMovedEvent, {
                    from: null,
                    to,
                    cargo: lime.name,
                    data: null,
                });
            }
        },
    });
    expect(
        mounted.filter((url) => url === pickup || url === fruitPlop),
    ).toEqual([pickup, fruitPlop]);
    // The dock opens with a 62 m view and zooms out to 72 m.
    expect(distances.get(pickup)).toBeGreaterThan(72);
}, 30_000);

it("answers fresh crew purchases and lets the press upgrade play its own chime", async () => {
    await listOpeningSounds({
        onJoin: (world) => {
            const { player } = join(world);
            writeIslandLog(requireAuthority(world), world, {
                action: IslandAction.Hired,
                thing: "worker",
                player,
            });
        },
        afterOpening: (world) => {
            const writer = requireAuthority(world);
            for (const [action, thing] of [
                [IslandAction.Hired, "worker"],
                [IslandAction.Leveled, "3"],
                [IslandAction.Trained, "picker:speed"],
                [IslandAction.Bought, IslandUpgrade.FasterHandle],
            ] as const)
                writeIslandLog(writer, world, { action, thing, player: null });
        },
    });
    expect(mounted.filter((url) => url !== rainLoop)).toEqual([
        invite,
        courseFinish,
        purchase,
    ]);
}, 30_000);
