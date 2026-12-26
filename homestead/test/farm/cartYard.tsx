import {
    DayClockTrait,
    findTimeOfDay,
    readTickRate,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
} from "@spawnite/engine/core";
import type { Scene } from "@spawnite/engine/testing";
import { expect } from "vitest";
import { readVillagerDay } from "../../src/kits/diorama-village";
import { barnRules } from "../../src/farm/barn";
import {
    cartRules,
    CartTrait,
    findNextTripHours,
    type CartRecord,
} from "../../src/farm/cart";
import { jobHours } from "../../src/farm/days";
import { FarmItem } from "../../src/farm/items";
import { JobCrateTrait, JobTrait, VillagerJob } from "../../src/farm/jobs";
import { SavedLandTrait } from "../../src/farm/keptLand";
import { createEmptySavedJob, type KeptMapLand } from "../../src/farm/save";
import { FarmMap } from "../../src/farm/maps";
import { readFarmHours } from "../../src/farm/farmHours";
import { readPlaceKey } from "../../src/farm/villagePatches";
import { cottagePosition } from "../../src/maps/farmPlaces";
import { Farm } from "../../src/scenes/Farm";
import { Village } from "../../src/scenes/Village";
import {
    farmRoadPosition,
    findJobCrate,
    leaveEarlier,
    loadFarmWorld,
    openFarm,
    openRoad,
    openSavedFarm,
    travel,
    type Farmyard,
} from "./farmyard";
import { buildWorkshops, findCrate, findHand } from "./farmJobYard";
import { addTrait, setTrait } from "../writes";
import { commitWrites } from "../runInAct";

//  The farm with Hazel on her job and Tobin on his, left for the village
//  or waited on, shared by the cart's standard file off the farm and its
//  extended day.

export const [morningTrip, afternoonTrip] = cartRules.tripHours;

/** Just past a trip's hour, so the trip has left and not unloaded. */
export const past = 0.02;

/** The loaves of one full bake, her wage kept, which a round of her home
 *  plot gives. */
export const hazelsBatch = 7;

export type Yard = Pick<Farmyard, "farm">;

export const readCart = ({ farm }: Yard): CartRecord => {
    const cart = farm.world.get(CartTrait);
    if (!cart) throw new Error("no cart on the world");
    return cart;
};

/** Hires Tobin as the clock stands. */
export function hireTobin({ farm }: Yard) {
    setTrait(requireAuthority(farm.world), farm.world, CartTrait, {
        isHired: true,
        nextTripAtHours: findNextTripHours(readFarmHours(farm.world)),
    });
}

/** The farm with Hazel on her job from the start of her day, `loaves` in
 *  her crate. */
export async function openHiredFarm(scene: Scene, loaves = 0) {
    const { world, session } = loadFarmWorld(null);
    const authority = requireAuthority(world);
    //  A resident restored at opening starts at the current stop.
    //  The cart cases need Hazel at work when the player leaves.
    const [x, , z] = cottagePosition;
    setTrait(authority, world, SavedLandTrait, {
        hour: jobHours.afterNoon + 0.5,
        maps: {
            [FarmMap.Farm]: {
                ...createKeptFarm(),
                residents: [readPlaceKey(x, z)],
                leftAtSeconds: null,
            },
        },
    });
    const yard = await openFarm(scene, Farm, { world });
    session.attachPlayer(yard.player, authority);
    buildWorkshops(yard);
    const hand = findHand(yard);
    if (!hand) throw new Error("Hazel did not return to the farm");
    expect(readVillagerDay(hand)).toMatchObject({
        place: "fields",
        isAtScheduledStop: true,
    });
    addTrait(authority, hand, JobTrait);
    setTrait(authority, findCrate(yard), JobCrateTrait, {
        goods: loaves > 0 ? { [FarmItem.Bread]: loaves } : {},
    });
    setTimeOfDay(authority, jobHours.start);
    return { ...yard, session };
}

/** What `leaveHiredFarm` takes: the loaves in the crate, and whether the
 *  cart is hired. */
export interface LeaveOptions {
    loaves?: number;
    isCarted?: boolean;
}

/** The farm left at the start of Hazel's day for the village, the cart
 *  hired there where `isCarted`. */
export async function leaveHiredFarm(
    scene: Scene,
    { loaves = 0, isCarted = true }: LeaveOptions = {},
) {
    const farm = await openHiredFarm(scene, loaves);
    const village = await travel(scene, farm, farmRoadPosition);
    if (isCarted) hireTobin(village);
    return { ...village, session: farm.session };
}

/** The game seconds of `hours` on the world's day clock. */
export function readHoursSeconds({ farm }: Yard, hours: number) {
    const day = farm.world.queryFirst(DayClockTrait)?.get(DayClockTrait);
    if (!day) throw new Error("no day clock");
    return (hours * day.dayLengthSeconds) / 24;
}

/** What `passTo` takes: the map the player is off, whose time away runs
 *  with the clock. */
export interface PassOptions {
    /** @defaultValue the farm */
    map?: FarmMap;
}

/** Moves the clock and `map`'s time away to `hour` together. Step at dusk
 *  and dawn so the calendar counts each new day. The cart settles all
 *  trips due at each jump. */
export function passTo(
    yard: Yard,
    hour: number,
    { map = FarmMap.Farm }: PassOptions = {},
) {
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    const start = findTimeOfDay(world) ?? 0;
    const hoursUntil = (target: number) => (((target - start) % 24) + 24) % 24;
    const total = hoursUntil(hour);
    const boundaries = [barnRules.dawnHour, barnRules.duskHour]
        .map(hoursUntil)
        .filter((distance) => distance > 0 && distance < total)
        .sort((left, right) => left - right);
    let passed = 0;
    for (const distance of [...boundaries, total]) {
        leaveEarlier(yard, map, readHoursSeconds(yard, distance - passed));
        setTimeOfDay(authority, start + distance);
        stepSeconds(yard.farm, 1 / readTickRate(world));
        passed = distance;
    }
}

/** Sends a trip at `hour`, off the cart's own hours, as the playtest's
 *  "Send a trip now" does; the loaves it left with. */
export function sendTrip(yard: Yard, hour: number) {
    const { world } = yard.farm;
    passTo(yard, hour);
    setTrait(requireAuthority(world), world, CartTrait, {
        nextTripAtHours: readFarmHours(world),
    });
    stepSeconds(yard.farm, 0.05);
    return readCart(yard).load;
}

/** A farm's kept land with nothing on it, for a job laid over it. */
const createKeptFarm = (): KeptMapLand => ({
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

/** Keeps Hazel on the farm's job in the farm's kept land, as a farm left
 *  with her at work keeps it, for a test on another map. */
export function keepHazelWorking({ farm }: Yard) {
    const { world } = farm;
    const land = world.get(SavedLandTrait);
    setTrait(requireAuthority(world), world, SavedLandTrait, {
        maps: {
            ...land?.maps,
            [FarmMap.Farm]: {
                ...createKeptFarm(),
                jobs: {
                    [VillagerJob.Farm]: {
                        working: true,
                        carried: {},
                        held: [],
                        crate: {},
                    },
                },
            },
        },
    });
}

type FarmWorld = Farmyard["farm"]["world"];

/** Lays `fields` over the world's cart. */
export const setCart = (world: FarmWorld, fields: Partial<CartRecord>) =>
    setTrait(requireAuthority(world), world, CartTrait, fields);

/** The world's cart, which must stand. */
export const readWorldCart = (world: FarmWorld) => {
    const cart = world.get(CartTrait);
    if (!cart) throw new Error("no cart on the world");
    return cart;
};

/** Puts the clock at `hour` and steps a second, so the cart runs what it
 *  passed. */
export function runTo({ farm }: Yard, hour: number) {
    setTimeOfDay(requireAuthority(farm.world), hour);
    stepSeconds(farm, 1);
}

/** Hires Tobin as the clock stands, the morning's trip next. */
export function hireBefore(yard: Yard, hour: number) {
    runTo(yard, hour);
    setCart(yard.farm.world, {
        isHired: true,
        nextTripAtHours: findNextTripHours(readFarmHours(yard.farm.world)),
    });
}

/** The farm with `loaves` in Hazel's crate, the road open. */
export async function openFarmWithBread(scene: Scene, loaves: number) {
    const yard = await openSavedFarm(scene, null);
    await commitWrites(yard.farm, () => {
        openRoad(yard);
        setTrait(
            requireAuthority(yard.farm.world),
            findJobCrate(yard, VillagerJob.Farm),
            JobCrateTrait,
            { goods: { [FarmItem.Bread]: loaves } },
        );
    });
    return yard;
}

/** The village opened on a new farm whose kept land holds `loaves` in
 *  Hazel's crate, as a farm left with them keeps it, Tobin hired before
 *  the morning's trip. */
export async function openVillageFed(scene: Scene, loaves: number) {
    const { world, session } = loadFarmWorld(null);
    const authority = requireAuthority(world);
    setTrait(authority, world, SavedLandTrait, {
        maps: {
            [FarmMap.Farm]: {
                ...createKeptFarm(),
                jobs: {
                    [VillagerJob.Farm]: {
                        ...createEmptySavedJob(),
                        crate: { [FarmItem.Bread]: loaves },
                    },
                },
            },
        },
    });
    const village = await openFarm(scene, Village, { world });
    session.attachPlayer(village.player, authority);
    hireBefore(village, morningTrip - 1);
    return { ...village, session };
}
