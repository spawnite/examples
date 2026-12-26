import { act } from "react";
import {
    findTimeOfDay,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    stepUntil,
    type Entity,
    findCharacter,
    readTickRate,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import {
    type Scene,
    addPlayer,
    runAuthoritativeSystemForTest,
} from "@spawnite/engine/testing";
import { readVillagerDay } from "../../src/kits/diorama-village";
import { HillHouse, hillHouseRules } from "../../src/farm/hill";
import {
    JobCrateTrait,
    VillagerJob,
    VillagerJobTrait,
    JobTrait,
} from "../../src/farm/jobs";
import {
    SavedLandTrait,
    writeKeptJob,
    writeKeptMap,
} from "../../src/farm/keptLand";
import { type KeptJob, type KeptMapLand } from "../../src/farm/save";
import { FarmMap } from "../../src/farm/maps";
import { mineJob } from "../../src/farm/mineJob";
import { MineDoor, MineRoom } from "../../src/farm/mineRooms";
import { harbourPlaces } from "../../src/maps/harbourPlaces";
import { workshopPlaces } from "../../src/farm/requests";
import { villageBakery } from "../../src/farm/workshops";
import { mineInsidePlaces } from "../../src/maps/mineInsidePlaces";
import { farmDaySeconds } from "../../src/farm/closedTime";
import { readPlaceKey } from "../../src/farm/villagePatches";
import {
    leaveEarlier,
    shakeWith,
    standAt,
    type Farmyard,
    loadFarmWorld,
    standAtPost,
} from "./farmyard";
import {
    followSwitch,
    openMine,
    openMouth,
    standing,
    walkIn,
    type MineYard,
} from "./mineYard";
import { setClock } from "./harbourYard";
import { settleKeptMap } from "../../src/farm/keptRun";
import { expect } from "vitest";
import { mouthRules } from "../../src/farm/mineDoors";
import { MineInside } from "../../src/scenes/MineInside";
import { setTrait, addTrait } from "../writes";

//  The copper workings as Isla's tests stand them: the inside opened on
//  a farm whose harbour keeps her moved in and whose drift stands open,
//  shared by her standard tests and the jobs' port tests.

/** Where the farmer waits clear of her work and of the door: the south
 *  lane's west end, by its boulder. */
export const tunnelPosition: [number, number, number] = [-4.5, 1.5, 1];

/** A map's kept land with nothing on it, for what a test lays over it. */
const createKeptLand = (): KeptMapLand => ({
    cleared: [],
    open: [],
    plots: [],
    workshops: [],
    boards: [],
    residents: [],
    gatherables: [],
    barns: [],
    orchards: [],
    larders: [],
    houses: [],
    jobs: {},
    leftAtSeconds: 0,
    leftOnDay: 0,
    settledSeconds: 0,
    report: { stacked: {}, earned: {}, coins: 0 },
    pinned: {},
});

/** Keeps the harbour as the player left it, its board pinning `request`
 *  alone. */
export function keepHarbourAsking(
    { farm: { world } }: Pick<Farmyard, "farm">,
    request: string,
) {
    const [x, , z] = harbourPlaces.board;
    writeKeptMap(requireAuthority(world), world, {
        map: FarmMap.Harbour,
        part: {
            ...createKeptLand(),
            boards: [
                {
                    at: readPlaceKey(x, z),
                    slots: [{ request, waitedSeconds: null }],
                    reputation: 0,
                },
            ],
        },
    });
}

/** Keeps the village as the player left it, its bakery built. */
export function keepVillageBakery({ farm: { world } }: Pick<Farmyard, "farm">) {
    writeKeptMap(requireAuthority(world), world, {
        map: FarmMap.Village,
        part: {
            ...createKeptLand(),
            workshops: [
                {
                    at: workshopPlaces[villageBakery.name].at,
                    state: "idle",
                    units: 0,
                    stage: 0,
                    waitedSeconds: null,
                    good: "",
                },
            ],
        },
    });
}

/** Keeps the harbour with Isla moved into her hill house, as the
 *  player who filled the hill left it. */
export function writeIslaMovedIn(world: Farmyard["farm"]["world"]) {
    const kept = world.get(SavedLandTrait);
    if (!kept) throw new Error("the world keeps no land");
    const [x, , z] = hillHouseRules[HillHouse.Carter].position;
    setTrait(requireAuthority(world), world, SavedLandTrait, {
        maps: {
            ...kept.maps,
            [FarmMap.Harbour]: {
                ...createKeptLand(),
                residents: [readPlaceKey(x, z)],
            },
        },
    });
}

/** Isla, where the workings stand her. */
export function findIsla({ farm }: Pick<Farmyard, "farm">): Entity {
    const isla = farm.world
        .query(VillagerJobTrait)
        .find((each) => each.get(VillagerJobTrait)?.job === VillagerJob.Mine);
    if (!isla) throw new Error("Isla does not stand in the workings");
    return isla;
}

/** The farm hour a yard opens the workings at: Isla at her post. */
export const workingsHour = 8;

/** The workings on a world `record` loaded into, reached through the
 *  main mouth with the drift's paid open too and Isla moved in, at her
 *  post at `hour`. */
export async function openWorkings(
    scene: Scene,
    { record = null, hour = workingsHour }: WorkingsOptions = {},
) {
    const mine = await openMine(scene, record);
    writeIslaMovedIn(mine.farm.world);
    await openMouth(mine, MineDoor.West);
    await openMouth(mine, MineDoor.Main);
    const yard = await walkIn(scene, mine, MineDoor.Main);
    setClock(yard, 1, hour);
    await act(async () => undefined);
    stepUntil(
        yard.farm,
        () => !!readVillagerDay(findIsla(yard))?.isAtScheduledStop,
        { maxSeconds: 120 },
    );
    return yard;
}

/** What `openWorkings` takes: a record to load, and the farm hour. */
export interface WorkingsOptions {
    record?: unknown;
    hour?: number;
}

/** The workings with Isla hired by a handshake, at `hour`. */
export async function openWorkingMiner(
    scene: Scene,
    options: WorkingsOptions = {},
) {
    const yard = await openWorkings(scene, options);
    await shakeWith(yard, findIsla(yard), tunnelPosition);
    return yard;
}

/** Every copper ore, coal and stone her crate and her cart hold. */
export function countMinerGoods(yard: Pick<Farmyard, "farm">) {
    const crate = yard.farm.world
        .query(JobCrateTrait)
        .find((each) => each.get(JobCrateTrait)?.job === VillagerJob.Mine)
        ?.get(JobCrateTrait)?.goods;
    let total = countLoad(yard);
    for (const item of mineJob.goods) total += crate?.[item] ?? 0;
    return total;
}

/** Her job's waited-against-away comparison: the workings, opened
 *  working, her goods counted. */
export const minerPace = {
    map: FarmMap.MineInside,
    open: openWorkingMiner,
    count: countMinerGoods,
} as const;

/** Every good her cart holds, together. */
export function countLoad(yard: Pick<Farmyard, "farm">) {
    const isla = findIsla(yard);
    let total = 0;
    for (const item of mineJob.goods) total += countItem(isla, item);
    return total;
}

/** What `spendAwayFromWorkings` takes: the seconds away, and what to lay
 *  over her kept job as she is left, such as her cart. */
export interface WorkingsAwayOptions {
    seconds: number;
    job?: Partial<KeptJob>;
    /** The second since the leaving a settle runs the workings to before
     *  the walk back, as a load outside them does.
     *  @defaultValue none */
    settleAtSeconds?: number;
}

/** Walks out of the workings by the main door and back in, `seconds`
 *  away from them, the clock moved on by them as the time away would. */
export async function spendAwayFromWorkings(
    scene: Scene,
    yard: MineYard,
    { seconds, job, settleAtSeconds }: WorkingsAwayOptions,
) {
    await standAt(
        yard,
        standing(mineInsidePlaces.rooms[MineRoom.Workings].door),
    );
    const outside = await followSwitch(scene, yard);
    const { world } = outside.farm;
    if (job)
        writeKeptJob(requireAuthority(world), world, {
            map: FarmMap.MineInside,
            job: VillagerJob.Mine,
            fields: job,
        });
    leaveEarlier(outside, FarmMap.MineInside, seconds);
    if (settleAtSeconds !== undefined)
        runAuthoritativeSystemForTest(
            {
                world,
                step: (steps = 1) =>
                    stepSeconds(outside.farm, steps / readTickRate(world)),
            },
            (step) =>
                settleKeptMap(step, {
                    map: FarmMap.MineInside,
                    toSeconds: settleAtSeconds,
                }),
        );
    setTimeOfDay(
        requireAuthority(world),
        ((findTimeOfDay(world) ?? 0) + (seconds * 24) / farmDaySeconds) % 24,
    );
    const back = await walkIn(scene, outside, MineDoor.Main);
    stepSeconds(back.farm, 0.5);
    return back;
}

/** The workings at `hour`, with the drift and main mouth open and Isla at her cart. */
export async function openPreparedWorkings(scene: Scene, hour = workingsHour) {
    const { world, session } = loadFarmWorld(null);
    const authority = requireAuthority(world);
    writeIslaMovedIn(world);
    writeKeptMap(authority, world, {
        map: FarmMap.Mine,
        part: {
            ...createKeptLand(),
            leftAtSeconds: null,
            mouths: {
                [MineDoor.West]: (
                    mouthRules[MineDoor.West] ??
                    expect.unreachable("no drift mouth")
                ).buildStages,
                [MineDoor.Main]: (
                    mouthRules[MineDoor.Main] ??
                    expect.unreachable("no workings mouth")
                ).buildStages,
            },
        },
    });
    setTrait(authority, world, SavedLandTrait, { hour });
    const player = addPlayer(world, { name: "Ada" });
    session.attachPlayer(player, authority);
    const farm = await scene(MineInside, world);
    stepSeconds(farm, 0.5);
    await act(async () => undefined);
    const character = findCharacter(world, player);
    if (!character) throw new Error("no character in the workings");
    const yard = { farm, character, player, session };
    setClock(yard, 1, hour);
    standAtPost(farm, findIsla(yard));
    return yard;
}

/** The workings with Isla's hire already given. */
export async function openPreparedMiner(scene: Scene, hour = workingsHour) {
    const yard = await openPreparedWorkings(scene, hour);
    await standAt(yard, tunnelPosition);
    addTrait(requireAuthority(yard.farm.world), findIsla(yard), JobTrait);
    return yard;
}
