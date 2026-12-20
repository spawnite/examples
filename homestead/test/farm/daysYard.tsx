import { expect } from "vitest";
import { pauseDayClock, setTimeOfDay } from "@spawnite/engine";
import {
    hasTrait,
    InactiveTrait,
    NpcTrait,
    requireAuthority,
    stepSeconds,
    stepUntil,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { handName } from "../../src/farm/farmJob";
import {
    brookPlaces,
    farmExits,
    farmPlaces,
    tobinPlaces,
    villageDoors,
} from "../../src/farm/days";
import { FarmMap } from "../../src/farm/maps";
import { houseRules, VillageHouse } from "../../src/farm/houses";
import { RequestGiver } from "../../src/farm/requests";
import { FarmWorkPlace } from "../../src/farm/workPlaces";
import {
    readVillagerDay,
    VillagerTrait,
    type Place,
} from "../../src/kits/diorama-village";
import { standAtStop, type Farmyard } from "./farmyard";

//  The villagers' days as days.test and its extended sweep read them: an
//  hour inside each stop, and where each villager stands at it.

/** Out of play behind the door or the exit `behind` names. */
interface Behind {
    behind: string;
}

/** Where a villager stands at an hour: at a place in the open, indoors
 *  behind its door, or behind a named door or exit. */
type Expected = Place | "indoors" | Behind;

const isBehind = (expected: Expected): expected is Behind =>
    typeof expected === "object" && "behind" in expected;

/** Each villager's name and where they should be, at one hour. */
type HourCheck = Record<string, Expected>;

export const requireNpc = (
    { farm }: Pick<Farmyard, "farm">,
    name: string,
): Entity => {
    const npc = farm.world
        .query(NpcTrait)
        .find((entity) => entity.get(NpcTrait)?.name === name);
    if (!npc) throw new Error(`no ${name} on the map`);
    return npc;
};

/** Metres on the ground from `npc` to `place`. */
function measureFrom(npc: Entity, { at: [x, , z] }: Place) {
    const position = npc.get(TransformTrait)?.position;
    if (!position) throw new Error("no transform");
    return Math.hypot(position.x - x, position.z - z);
}

/** Holds the clock at `hour`, then steps until every villager of
 *  `check` keeps their stop, and reads where each one is. `isWalked`
 *  false stands each one at its stop as it sets out, in place of the
 *  walk there. */
function readAtHour(
    yard: Pick<Farmyard, "farm">,
    hour: number,
    check: HourCheck,
    isWalked: boolean,
) {
    const authority = requireAuthority(yard.farm.world);
    pauseDayClock(authority);
    setTimeOfDay(authority, hour);
    //  The schedule reads the new hour on the next step.
    stepSeconds(yard.farm, 0.1);
    const npcs = Object.entries(check).map(
        ([name, expected]) => [requireNpc(yard, name), expected] as const,
    );
    const isAtStop = (npc: Entity) => !!readVillagerDay(npc)?.isAtScheduledStop;
    const stood = new Set<Entity>();
    //  One behind an exit keeps a stop on another map, which it never
    //  reaches on this one.
    stepUntil(
        yard.farm,
        () => {
            if (!isWalked)
                for (const [npc] of npcs)
                    if (
                        !stood.has(npc) &&
                        !hasTrait(npc, InactiveTrait) &&
                        !isAtStop(npc)
                    ) {
                        stood.add(npc);
                        standAtStop(yard, npc);
                    }
            return npcs.every(([npc, expected]) =>
                isBehind(expected)
                    ? hasTrait(npc, InactiveTrait)
                    : isAtStop(npc),
            );
        },
        { maxSeconds: 60 },
    );
    return Object.fromEntries(
        Object.entries(check).map(([name, expected]) => {
            const npc = requireNpc(yard, name);
            if (expected === "indoors")
                return [name, hasTrait(npc, InactiveTrait) ? "indoors" : "out"];
            if (isBehind(expected))
                return [
                    name,
                    hasTrait(npc, InactiveTrait) &&
                    npc.get(VillagerTrait)?.insideDoor === expected.behind
                        ? expected
                        : "out",
                ];
            return [name, measureFrom(npc, expected) < 1 ? expected : "away"];
        }),
    );
}

/** `"9:30"` as the clock's hour, 9.5. */
const readHour = (time: string) => {
    const [hours = 0, minutes = 0] = time.split(":").map(Number);
    return hours + minutes / 60;
};

/** Expects each villager of `day` where it says at each of its hours,
 *  walked there, or stood there as each sets out where `isWalked` is
 *  false. */
export function expectDay(
    yard: Pick<Farmyard, "farm">,
    day: Record<string, HourCheck>,
    isWalked: boolean,
) {
    for (const [time, check] of Object.entries(day))
        expect(readAtHour(yard, readHour(time), check, isWalked), time).toEqual(
            check,
        );
}

//  An hour inside each stop, past the ten game minutes a boundary may
//  land late.
export const farmDay: Record<string, HourCheck> = {
    "9:00": {
        [handName]: farmPlaces.fields,
        [RequestGiver.Bram]: farmPlaces[FarmWorkPlace.Mill],
        [RequestGiver.Wren]: farmPlaces[FarmWorkPlace.Bakery],
        [RequestGiver.Marigold]: farmPlaces[FarmWorkPlace.Stall],
    },
    "12:30": {
        [handName]: farmPlaces.hazelMarket,
        [RequestGiver.Bram]: farmPlaces.bramMarket,
        [RequestGiver.Wren]: farmPlaces.wrenMarket,
        [RequestGiver.Marigold]: farmPlaces.board,
    },
    "22:00": {
        [handName]: "indoors",
        [RequestGiver.Bram]: "indoors",
        [RequestGiver.Wren]: "indoors",
        [RequestGiver.Marigold]: { behind: farmExits.road[FarmMap.Farm].name },
    },
};

const rowan = houseRules[VillageHouse.Farmhand].villager;
const alder = houseRules[VillageHouse.Woodcutter].villager;

/** Marigold on the village while she keeps the farm's stall. */
const marigoldOnTheFarm = {
    [RequestGiver.Marigold]: { behind: farmExits.road[FarmMap.Village].name },
};

export const villageDay: Record<string, HourCheck> = {
    "9:00": {
        [rowan]: brookPlaces.fields,
        [alder]: brookPlaces.woodlot,
        ...marigoldOnTheFarm,
    },
    "12:30": {
        [rowan]: brookPlaces.inn,
        [alder]: brookPlaces.inn,
        ...marigoldOnTheFarm,
    },
    "21:45": {
        [rowan]: brookPlaces.fireBenchWest,
        [alder]: brookPlaces.fireBenchSouth,
    },
    "23:00": {
        [rowan]: "indoors",
        [alder]: "indoors",
        [RequestGiver.Marigold]: { behind: villageDoors.inn.name },
    },
};

const elsie = houseRules[VillageHouse.Baker].villager;

/** Elsie on the village: at her bakery in the job's hours, the inn at
 *  noon, and home behind her door at night. */
export const elsieOnTheVillage: Record<string, HourCheck> = {
    "5:00": { [elsie]: "indoors" },
    "9:00": { [elsie]: brookPlaces.bakery },
    "12:30": { [elsie]: brookPlaces.inn },
    "15:00": { [elsie]: brookPlaces.bakery },
    "23:00": { [elsie]: "indoors" },
};

const tobin = houseRules[VillageHouse.CartDriver].villager;

/** Tobin on the village: at the larder after each trip, the inn at noon,
 *  home at night, and behind the road while he waits at the farm's
 *  crate. */
export const tobinOnTheVillage: Record<string, HourCheck> = {
    "8:00": { [tobin]: { behind: farmExits.road[FarmMap.Village].name } },
    "10:30": { [tobin]: tobinPlaces.larder },
    "12:30": { [tobin]: tobinPlaces.inn },
    "14:00": { [tobin]: { behind: farmExits.road[FarmMap.Village].name } },
    "16:30": { [tobin]: tobinPlaces.larder },
    "23:00": {
        [tobin]: { behind: villageDoors[VillageHouse.CartDriver].name },
    },
};

/** Tobin on the farm: at the crate before each trip, and behind the
 *  road the rest of the day. */
export const tobinOnTheFarm: Record<string, HourCheck> = {
    "8:00": { [tobin]: tobinPlaces.farm },
    "10:30": { [tobin]: { behind: farmExits.road[FarmMap.Farm].name } },
    "14:00": { [tobin]: tobinPlaces.farm },
    "23:00": { [tobin]: { behind: farmExits.road[FarmMap.Farm].name } },
};
