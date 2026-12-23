import type { Position } from "@spawnite/engine";
import { MathUtils } from "three";
import {
    defineDoors,
    defineExits,
    definePlaces,
    defineSchedule,
    windmillProportions,
    type Door,
    type Place,
    type Places,
    type Schedule,
    type ScheduleEntry,
} from "../kits/diorama-village";
import {
    bakeryOffset,
    bakeryPosition,
    bakeryShape,
    cottagePosition,
    cottageShape,
    counterPosition,
    farmCartPost,
    fieldsPostPosition,
    keeperPosition,
    millOffset,
    millPosition,
} from "../maps/farmPlaces";
import harbour from "../maps/harbour.json";
import {
    craftLots,
    harbourPlaces,
    forgeAnvilStand,
    forgeTurnRadians,
    readLotPoint,
    type CraftLot,
} from "../maps/harbourPlaces";
import {
    readVillagePropPosition,
    requireVillageProp,
    villagePlaces,
} from "../maps/villagePlaces";
import {
    readRoomPoint,
    workingsSpots,
    type RoomCell,
} from "../maps/mineInsidePlaces";
import { HillHouse, hillHouseRules } from "./hill";
import { MineRoom } from "./mineRooms";
import { houseRules, VillageHouse } from "./houses";
import { VillagerJob } from "./jobs";
import { Shop } from "./upgrades";
import { FarmMap, requireRoad } from "./maps";
import { FarmWorkPlace } from "./workPlaces";

//  Each villager's day, as Stardew Valley's schedules give one: a home
//  behind a door, a work post and an outing by the clock, so the player
//  finds anyone by the hour. A shopkeeper lives where they work, as
//  Stardew Valley's Pierre, Clint and Robin do: Wren over the bakery and
//  Bram in the mill. The village's two eat at the inn at noon and sit
//  on the benches at the square's fire pit in the evening, as a village
//  gathers at its fire after work.

/** Metres out from a house's front its door's step stands, as the kit's
 *  `house` steps it. */
const doorStep = 0.9;

/** A door's step `depth / 2 + doorStep` south of a building's middle,
 *  `offset` east of it, its door facing south, toward the camera. */
const stepBefore = (
    [x, , z]: Position,
    { depth, offset = 0 }: { depth: number; offset?: number },
): Position => [x + offset, 0, z + depth / 2 + doorStep];

/** A door that faces south, toward the camera, as every door here does. */
const facingSouth = Math.PI;

/** Facing west, at 0 facing north and turning toward the east. */
const facingWest = Math.PI / 2;

//  The windmill's door sits in its tower's foot, so its step stands that
//  far and a little out from the tower's middle.
const millTowerMiddle: Position = [
    millPosition[0] + millOffset[0],
    0,
    millPosition[2] + millOffset[2],
];
const bakeryMiddle: Position = [
    bakeryPosition[0] + bakeryOffset[0],
    0,
    bakeryPosition[2] + bakeryOffset[2],
];

/** The farm's doors: Hazel's cottage, the bakery and the mill. */
export const farmDoors = defineDoors({
    cottage: {
        step: stepBefore(cottagePosition, {
            depth: cottageShape.depth,
            offset: cottageShape.doorOffset,
        }),
        facingRadians: facingSouth,
    },
    bakery: {
        step: stepBefore(bakeryMiddle, {
            depth: bakeryShape.depth,
            offset: bakeryShape.doorOffset,
        }),
        facingRadians: facingSouth,
    },
    mill: {
        step: stepBefore(millTowerMiddle, {
            depth: windmillProportions.footRadius * 2,
            offset: 0,
        }),
        facingRadians: facingSouth,
    },
});

/** A noon post at `(x, z)` before the stall, facing its counter, at 0
 *  facing -z. */
const atMarket = (x: number, z: number) => ({
    at: [x, 0, z] as Position,
    facingRadians: Math.atan2(
        -(counterPosition[0] - x),
        -(counterPosition[2] - z),
    ),
});

/** The farm's places, each a handle a schedule names. The work posts
 *  carry the names the farm's work rule reads, `FarmWorkPlace`'s. */
export const farmPlaces = definePlaces({
    hazelHome: { door: farmDoors.cottage },
    wrenHome: { door: farmDoors.bakery },
    bramHome: { door: farmDoors.mill },
    /** Hazel's post north of the home plot, where her job's rounds
     *  start, clear of its east side, where the player works it. */
    fields: { at: fieldsPostPosition, wander: 0.6 },
    //  The miller's and the baker's posts keep their strolls 1.2 m off
    //  every press point, so a press there finds the building.
    [FarmWorkPlace.Mill]: {
        at: [millPosition[0] + 2.4, 0, millPosition[2] - 0.4],
        wander: 1.2,
    },
    /** On the road before the bakery, between its door and the crate. */
    [FarmWorkPlace.Bakery]: {
        at: [bakeryPosition[0] + 1.45, 0, bakeryPosition[2] + 1.25],
        wander: 0.6,
    },
    [FarmWorkPlace.Stall]: {
        at: [keeperPosition[0], 0, keeperPosition[2]],
        facingRadians: facingSouth,
    },
    //  Where the farm's folk buy their lunch: a row south-west of the
    //  stall's counter, clear of where the player sells and of Marigold
    //  at the board, each a post of its own so nobody bumps.
    hazelMarket: atMarket(6.6, 5.2),
    wrenMarket: atMarket(7.8, 4.8),
    bramMarket: atMarket(9, 4.4),
    /** Past the request board's east end, where Marigold reads the
     *  cards at noon, clear of its west end, where the player reads them,
     *  and of the cards' face, so she hides none from the camera. */
    board: { at: [6, 0, 3.7], wander: 0.6 },
});

/** The village's houses with a resident who keeps a day. */
type DayHouse =
    | VillageHouse.Farmhand
    | VillageHouse.Woodcutter
    | VillageHouse.Baker
    | VillageHouse.CartDriver;

/** The step of `house`'s door, from its middle and its depth. */
const readHouseStep = (house: DayHouse) =>
    stepBefore(houseRules[house].position, { depth: houseRules[house].depth });

/** The village's doors: Rowan's, Alder's, Elsie's and Tobin's houses,
 *  and the inn's, where Marigold lodges. */
export const villageDoors = defineDoors({
    inn: {
        step: [
            villagePlaces.innDoor[0],
            0,
            villagePlaces.innDoor[2] + doorStep,
        ],
        facingRadians: facingSouth,
    },
    [VillageHouse.Farmhand]: {
        step: readHouseStep(VillageHouse.Farmhand),
        facingRadians: facingSouth,
    },
    [VillageHouse.Woodcutter]: {
        step: readHouseStep(VillageHouse.Woodcutter),
        facingRadians: facingSouth,
    },
    [VillageHouse.Baker]: {
        step: readHouseStep(VillageHouse.Baker),
        facingRadians: facingSouth,
    },
    [VillageHouse.CartDriver]: {
        step: readHouseStep(VillageHouse.CartDriver),
        facingRadians: facingSouth,
    },
});

/** The step of hill house `house`'s door, from its middle and its depth. */
const readHillHouseStep = (house: HillHouse) =>
    stepBefore(hillHouseRules[house].position, {
        depth: hillHouseRules[house].depth,
    });

/** The harbour's hill houses' doors, each to the lane before it. */
export const hillDoors = defineDoors({
    [HillHouse.Stallkeeper]: {
        step: readHillHouseStep(HillHouse.Stallkeeper),
        facingRadians: facingSouth,
    },
    [HillHouse.QuayHand]: {
        step: readHillHouseStep(HillHouse.QuayHand),
        facingRadians: facingSouth,
    },
    [HillHouse.Carter]: {
        step: readHillHouseStep(HillHouse.Carter),
        facingRadians: facingSouth,
    },
});

/** The door of `house` its resident keeps a day behind, or undefined for
 *  a house whose resident keeps none yet. */
export function findHouseDoor(
    house: VillageHouse | HillHouse,
): Door | undefined {
    switch (house) {
        case VillageHouse.Farmhand:
        case VillageHouse.Woodcutter:
        case VillageHouse.Baker:
        case VillageHouse.CartDriver:
            return villageDoors[house];
        case HillHouse.Stallkeeper:
        case HillHouse.QuayHand:
        case HillHouse.Carter:
            return hillDoors[house];
        default:
            return undefined;
    }
}

//  Metres before a bench's middle its sitter's feet rest: the seat's
//  front edge is 0.23 m out, and a seated figure's feet stand a thigh
//  ahead of its hips.
const benchFeetReach = 0.4;

/** A seat on the bench `name` of village.json: its sitter's feet before
 *  the seat, facing the way the bench faces. The kit's bench faces +z
 *  unturned and a villager -z, so the villager turns half a turn from it. */
function onBench(name: string) {
    const [x, , z] = readVillagePropPosition(name, "bench");
    const yawRadians = MathUtils.degToRad(
        requireVillageProp(name, "bench").yaw ?? 0,
    );
    const at: Position = [
        x + Math.sin(yawRadians) * benchFeetReach,
        0,
        z + Math.cos(yawRadians) * benchFeetReach,
    ];
    return { at, facingRadians: yawRadians - Math.PI };
}

const [innDoorX, , innDoorZ] = villagePlaces.innDoor;

/** The village's places, each a handle a schedule names. */
/** Metres east and south of the bakery's crate a customer stands. */
const counterOffset: [number, number] = [2.2, 0.3];

export const brookPlaces = definePlaces({
    rowanHome: { door: villageDoors[VillageHouse.Farmhand] },
    alderHome: { door: villageDoors[VillageHouse.Woodcutter] },
    elsieHome: { door: villageDoors[VillageHouse.Baker] },
    /** On the bakery's path, south of its door and its larder, where
     *  the baker waits out a bake, clear of the oven, the larder and the
     *  crate, which the player presses. */
    bakery: {
        at: [villagePlaces.larder[0] - 1, 0, villagePlaces.larder[2] + 2.4],
        wander: 0.3,
    },
    /** South-east of the fields' crate, where the farmhand's rounds
     *  start, clear of the crate, which the player presses. */
    fields: {
        at: [
            villagePlaces.crates.fields[0] + 1,
            0,
            villagePlaces.crates.fields[2] + 2.8,
        ],
        wander: 0.6,
    },
    /** On the grass between the woods and the woodlot, south-west of the
     *  woodlot's crate, where the woodcutter's rounds start, clear of the
     *  crate, which the player presses. */
    woodlot: {
        at: [
            villagePlaces.crates.woodlot[0] - 2.4,
            0,
            villagePlaces.crates.woodlot[2] - 1.8,
        ],
        wander: 0.6,
    },
    /** Before the inn, west of its door, where the village eats at noon. */
    inn: { at: [innDoorX - 1.6, 0, innDoorZ + 1.6], wander: 1 },
    /** On the square's benches, which face its fire pit from the west
     *  and the south. */
    fireBenchWest: onBench("square-bench-west"),
    fireBenchSouth: onBench("square-bench-south"),
    /** East of the village bakery's crate, facing it, where a customer
     *  takes a pastry: 2 m and more from the crate and the larder, so a
     *  press there finds them and not the customer. */
    bakeryCounter: {
        at: [
            villagePlaces.crates.bakery[0] + counterOffset[0],
            0,
            villagePlaces.crates.bakery[2] + counterOffset[1],
        ],
        //  Toward the crate, at 0 facing -z.
        facingRadians: Math.atan2(...counterOffset),
    },
});

/** Where a bakery customer's visit stands, which `customers.ts` reads. */
export const bakeryCounter = brookPlaces.bakeryCounter;

/** The places a villager sits at, whose view draws it seated there. */
export const seats: ReadonlySet<Place> = new Set([
    brookPlaces.fireBenchWest,
    brookPlaces.fireBenchSouth,
]);

const [harbourInnX, harbourY, harbourInnZ] = harbourPlaces.innDoor;
const [storeX, , storeZ] = harbourPlaces.store;

/** The harbour's places for the hill's villagers, each a handle a
 *  schedule names: their homes, the produce stall, the quay's lane and
 *  the inn. */
export const hillPlaces = definePlaces({
    posyHome: { door: hillDoors[HillHouse.Stallkeeper] },
    corinHome: { door: hillDoors[HillHouse.QuayHand] },
    /** Behind the produce stall's counter, facing the square. */
    stall: {
        at: harbourPlaces.produceTill,
        facingRadians: facingSouth,
        wander: 0,
    },
    /** On the quay's lane west of the store, where the quay hand's loads
     *  start, clear of the store, which the player presses. */
    quay: { at: [storeX - 1.6, harbourY, storeZ + 1], wander: 0.6 },
    /** Before the harbour's inn, west of its door, where the town eats at
     *  noon. */
    inn: { at: [harbourInnX - 1.6, harbourY, harbourInnZ + 1.6], wander: 1 },
});

/** A job villager's hours, in the day clock's hours: from the start of
 *  work, a break at noon, and the end of work. Open for the maintainer,
 *  who weighs a slept night that gives less against villagers the
 *  player can find by the hour. */
export interface JobHours {
    start: number;
    noon: number;
    afterNoon: number;
    end: number;
}

/** The hours every job villager keeps: half past six to nine in the
 *  evening, with an hour at noon, the design page's proposal. */
export const jobHours: JobHours = {
    start: 6.5,
    noon: 12,
    afterNoon: 13,
    end: 21,
};

/** The hours a villager with an evening keeps it after work, before
 *  home: the village's two at the fire until half past ten. */
export const eveningHours = 1.5;

/** The hours a villager keeps an errand after work, before the evening:
 *  the walk from the village's far side to the bakery is about three
 *  quarters of an hour, so an hour leaves time at its counter. */
export const afterWorkHours = 1;

/** What `defineJobDay` takes: the villager's home, work post, noon
 *  outing, an errand after work, and evening, which a villager with none
 *  goes home for. */
interface JobDayOptions<Of extends Places> {
    places: Of;
    home: Of[keyof Of] & Place;
    work: Of[keyof Of] & Place;
    noon: Of[keyof Of] & Place;
    afterWork?: Of[keyof Of] & Place;
    evening?: Of[keyof Of] & Place;
    hours?: JobHours;
}

/** A job villager's day: home, work from `hours.start`, the noon outing,
 *  work again, the errand after work and the evening where it has them,
 *  then home. */
export function defineJobDay<Of extends Places>(
    name: string,
    {
        places,
        home,
        work,
        noon,
        afterWork,
        evening,
        hours = jobHours,
    }: JobDayOptions<Of>,
): Schedule<Of> {
    const stops: [ScheduleEntry<Of>, ...ScheduleEntry<Of>[]] = [
        { fromHour: hours.start, place: work },
        { fromHour: hours.noon, place: noon },
        { fromHour: hours.afterNoon, place: work },
    ];
    let hour = hours.end;
    if (afterWork) {
        stops.push({ fromHour: hour, place: afterWork });
        hour += afterWorkHours;
    }
    if (evening) {
        stops.push({ fromHour: hour, place: evening });
        hour += eveningHours;
    }
    stops.push({ fromHour: hour, place: home });
    return defineSchedule(name, places, stops);
}

/** The workings' landing cell, inside its door, where Isla comes in. */
const workingsLanding: RoomCell = [7, 9];

/** A post in the workings on cell `cell` of its grid, facing
 *  `facingRadians`. */
const inWorkings = (cell: RoomCell, facingRadians: number) => ({
    at: readRoomPoint(MineRoom.Workings, cell),
    facingRadians,
    scene: FarmMap.MineInside,
});

/** Isla's places: home behind her hill house's door on the harbour, her
 *  post north of her cart in the workings, where her rounds start, and
 *  the lane east of the cart at noon, out of the tunnel's way. */
export const islaPlaces = definePlaces({
    home: { door: hillDoors[HillHouse.Carter], scene: FarmMap.Harbour },
    workings: {
        ...inWorkings(workingsSpots.cart.stance, facingSouth),
        wander: 0.6,
    },
    noon: inWorkings([12, 8], facingWest),
});

/** The job villagers' days, by their job. */
export const jobDays: Partial<Record<VillagerJob, Schedule>> = {
    [VillagerJob.Farm]: defineJobDay("hazel", {
        places: farmPlaces,
        home: farmPlaces.hazelHome,
        work: farmPlaces.fields,
        noon: farmPlaces.hazelMarket,
    }),
    [VillagerJob.Fields]: defineJobDay("rowan", {
        places: brookPlaces,
        home: brookPlaces.rowanHome,
        work: brookPlaces.fields,
        noon: brookPlaces.inn,
        evening: brookPlaces.fireBenchWest,
    }),
    [VillagerJob.Woodlot]: defineJobDay("alder", {
        places: brookPlaces,
        home: brookPlaces.alderHome,
        work: brookPlaces.woodlot,
        noon: brookPlaces.inn,
        evening: brookPlaces.fireBenchSouth,
    }),
    [VillagerJob.Bakery]: defineJobDay("elsie", {
        places: brookPlaces,
        home: brookPlaces.elsieHome,
        work: brookPlaces.bakery,
        noon: brookPlaces.inn,
    }),
    [VillagerJob.Stall]: defineJobDay("posy", {
        places: hillPlaces,
        home: hillPlaces.posyHome,
        work: hillPlaces.stall,
        noon: hillPlaces.inn,
    }),
    [VillagerJob.Quay]: defineJobDay("corin", {
        places: hillPlaces,
        home: hillPlaces.corinHome,
        work: hillPlaces.quay,
        noon: hillPlaces.inn,
    }),
    //  She eats by her cart rather than walk two maps to the square.
    [VillagerJob.Mine]: defineJobDay("isla", {
        places: islaPlaces,
        home: islaPlaces.home,
        work: islaPlaces.workings,
        noon: islaPlaces.noon,
    }),
};

/** The bakery customers' days while the village bakery serves them,
 *  by their job: the noon outing or an errand after work at its counter,
 *  as `customers.ts` sets them. Rowan takes his lunch there in place of
 *  the inn, and Alder calls on the way to the fire. */
export const customerDays: Partial<Record<VillagerJob, Schedule>> = {
    [VillagerJob.Fields]: defineJobDay("rowan-bakery", {
        places: brookPlaces,
        home: brookPlaces.rowanHome,
        work: brookPlaces.fields,
        noon: brookPlaces.bakeryCounter,
        evening: brookPlaces.fireBenchWest,
    }),
    [VillagerJob.Woodlot]: defineJobDay("alder-bakery", {
        places: brookPlaces,
        home: brookPlaces.alderHome,
        work: brookPlaces.woodlot,
        noon: brookPlaces.inn,
        afterWork: brookPlaces.bakeryCounter,
        evening: brookPlaces.fireBenchSouth,
    }),
};

/** The place each job's work keeps its villager at: a job gives them work
 *  only while they keep it. */
export const jobPlaces: Partial<Record<VillagerJob, Place>> = {
    [VillagerJob.Farm]: farmPlaces.fields,
    [VillagerJob.Fields]: brookPlaces.fields,
    [VillagerJob.Woodlot]: brookPlaces.woodlot,
    [VillagerJob.Bakery]: brookPlaces.bakery,
    [VillagerJob.Stall]: hillPlaces.stall,
    [VillagerJob.Quay]: hillPlaces.quay,
    [VillagerJob.Mine]: islaPlaces.workings,
};

/** Bram's day: the mill from half past six, the market at noon, home in
 *  the mill when work ends. */
export const bramDay = defineJobDay("bram", {
    places: farmPlaces,
    home: farmPlaces.bramHome,
    work: farmPlaces[FarmWorkPlace.Mill],
    noon: farmPlaces.bramMarket,
});

/** Wren's day: the bakery from half past six, the market at noon, home
 *  over the bakery when work ends. */
export const wrenDay = defineJobDay("wren", {
    places: farmPlaces,
    home: farmPlaces.wrenHome,
    work: farmPlaces[FarmWorkPlace.Bakery],
    noon: farmPlaces.wrenMarket,
});

/** Where the farm's road leaves `from` for `to`, on the ground. */
const readRoadStep = (from: FarmMap, to: FarmMap): Position => {
    const [x, , z] = requireRoad(from, to).position;
    return [x, 0, z];
};

/** The road between the farm and the village, for a villager who lives on
 *  one and works on the other: each end where the player's road leaves
 *  its map, facing into it. */
export const farmExits = defineExits({
    road: [
        {
            scene: FarmMap.Farm,
            step: readRoadStep(FarmMap.Farm, FarmMap.Village),
            facingRadians: 0,
        },
        {
            scene: FarmMap.Village,
            step: readRoadStep(FarmMap.Village, FarmMap.Farm),
            facingRadians: Math.PI,
        },
    ],
});

//  ponytail: the kit walks a villager through no scene between two, so
//  Isla's exits join the harbour to the inside and she is never seen on
//  the mountainside; an exit that leads through a scene between lifts it.
/** The road between the harbour and the mine's inside, for Isla, who
 *  lives on the harbour and works in the workings: the harbour's end
 *  where its road to the mine leaves, and the inside's at the workings'
 *  landing, facing in. */
export const mineExits = defineExits({
    //  Named apart from the farm's road: a pair's name is the kit's key.
    mineRoad: [
        {
            scene: FarmMap.Harbour,
            step: harbourPlaces.mineRoad,
            //  Facing south, back down the lane from the road's end.
            facingRadians: facingSouth,
        },
        {
            scene: FarmMap.MineInside,
            step: readRoomPoint(MineRoom.Workings, workingsLanding),
            //  Facing north, into the room from its door.
            facingRadians: 0,
        },
    ],
});

const stall = farmPlaces[FarmWorkPlace.Stall];

/** Marigold's places: the stall and the board on the farm, and her room
 *  at the village inn. */
export const marigoldPlaces = definePlaces({
    stall: {
        at: stall.at,
        facingRadians: stall.facingRadians,
        scene: FarmMap.Farm,
    },
    board: {
        at: farmPlaces.board.at,
        wander: farmPlaces.board.wander,
        scene: FarmMap.Farm,
    },
    inn: { door: villageDoors.inn, scene: FarmMap.Village },
});

/** The hour Marigold leaves the inn, so the road brings her to the stall
 *  about the hour the farm's work starts. */
const marigoldLeavesHour = 6;

/** Marigold's day: she lodges at the village inn and walks the farm's
 *  road each morning to the stall, keeps the board at noon, and walks
 *  home when work ends, as a market keeper comes in from the town. */
export const marigoldDay = defineSchedule("marigold", marigoldPlaces, [
    { fromHour: marigoldLeavesHour, place: marigoldPlaces.stall },
    { fromHour: jobHours.noon, place: marigoldPlaces.board },
    { fromHour: jobHours.afterNoon, place: marigoldPlaces.stall },
    { fromHour: jobHours.end, place: marigoldPlaces.inn },
]);

/** The hours each day's cart trips leave the farm: two and a half hours
 *  into work, and two after the noon break, so each unloads within the
 *  same stretch of the job's hours. */
export const cartTripHours = [
    jobHours.start + 2.5,
    jobHours.afterNoon + 2,
] as const;

/** Game hours before a trip Tobin stands at the farm's crate, so the road
 *  from home or the inn brings him there in time. */
export const cartWaitHours = 2;

/** Tobin's places: home behind his door on the village, his post by the
 *  farm's crate where the cart loads, his post by the village larder
 *  where it unloads, and the inn at noon. Each by its scene, so the kit
 *  walks him over the farm's road between them. */
export const tobinPlaces = definePlaces({
    home: {
        door: villageDoors[VillageHouse.CartDriver],
        scene: FarmMap.Village,
    },
    /** East of the farm's crate, facing south-east, as `farmCartPost`
     *  says. */
    farm: {
        at: [farmCartPost[0], 0, farmCartPost[2]],
        facingRadians: facingSouth + Math.PI / 4,
        scene: FarmMap.Farm,
    },
    /** East of the bakery's crate, facing the larder, as the village's
     *  `cartPost` says. */
    larder: {
        at: [villagePlaces.cartPost[0], 0, villagePlaces.cartPost[2]],
        facingRadians: facingWest,
        scene: FarmMap.Village,
    },
    inn: {
        at: brookPlaces.inn.at,
        wander: brookPlaces.inn.wander,
        scene: FarmMap.Village,
    },
});

const [morningTrip, afternoonTrip] = cartTripHours;

/** Tobin's day: home until he walks to the farm's crate before the
 *  morning's trip, the cart pulled to the larder as it leaves, the inn
 *  at noon, the farm's crate again before the afternoon's trip, the
 *  larder, and home when work ends. */
export const tobinDay = defineSchedule("tobin", tobinPlaces, [
    { fromHour: morningTrip - cartWaitHours, place: tobinPlaces.farm },
    { fromHour: morningTrip, place: tobinPlaces.larder },
    { fromHour: jobHours.noon, place: tobinPlaces.inn },
    { fromHour: afternoonTrip - cartWaitHours, place: tobinPlaces.farm },
    { fromHour: afternoonTrip, place: tobinPlaces.larder },
    { fromHour: jobHours.end, place: tobinPlaces.home },
]);

/** Tobin's day after a missed trip: his own with the farm's crate in
 *  place of the larder, so he waits there with the cart for the next
 *  trip rather than pulling it down the road for nothing. */
export const tobinMissedDay = defineSchedule("tobin-missed", tobinPlaces, [
    { fromHour: morningTrip - cartWaitHours, place: tobinPlaces.farm },
    { fromHour: jobHours.noon, place: tobinPlaces.inn },
    { fromHour: afternoonTrip - cartWaitHours, place: tobinPlaces.farm },
    { fromHour: jobHours.end, place: tobinPlaces.home },
]);

/** The radians a door on a front turned `turnRadians` from the south
 *  faces, as `facingSouth` faces a front to the south. */
const readFrontFacing = (turnRadians: number) =>
    Math.atan2(-Math.sin(turnRadians), -Math.cos(turnRadians));

/** The harbour's inn on harbour.json, where the smith lodges. */
const harbourInn = harbour.props.inn;

/** The harbour's doors: each craft street shop's, where its keeper
 *  lives over the shop as Stardew Valley's Pierre does, and the inn's on
 *  the square, where the smith lodges, since his forge stands open. */
export const harbourDoors = defineDoors({
    [Shop.Cooper]: {
        step: readLotPoint(craftLots.cooper, doorStep),
        facingRadians: readFrontFacing(craftLots.cooper.turnRadians),
    },
    [Shop.Cartwright]: {
        step: readLotPoint(craftLots.cartwright, doorStep),
        facingRadians: readFrontFacing(craftLots.cartwright.turnRadians),
    },
    [Shop.Tinker]: {
        step: readLotPoint(craftLots.tinker, doorStep),
        facingRadians: readFrontFacing(craftLots.tinker.turnRadians),
    },
    harbourInn: {
        step: stepBefore([harbourInn.position[0], 0, harbourInn.position[1]], {
            depth: harbourInn.fields.depth,
        }),
        facingRadians: facingSouth,
    },
});

/** A keeper's post beside `lot`'s door, a step out and to the door's
 *  right from the lane, facing the lane, so the door stays clear. */
const besideShopDoor = (lot: CraftLot) => ({
    at: readLotPoint(lot, doorStep, 1.4),
    facingRadians: readFrontFacing(lot.turnRadians),
});

/** The square's middle stall, where the street's folk buy their lunch. */
const middleStall = harbour.props["stall-middle"].position;

/** A noon post at `(x, z)` by the square's middle stall, facing it. */
const atMiddleStall = (x: number, z: number) => ({
    at: [x, 0, z] as Position,
    facingRadians: Math.atan2(-(middleStall[0] - x), -(middleStall[1] - z)),
});

/** The harbour's places, each a handle a schedule names: the street's
 *  homes, its counters and the forge, and lunch at the square. */
export const harbourDayPlaces = definePlaces({
    cooperHome: { door: harbourDoors[Shop.Cooper] },
    cartwrightHome: { door: harbourDoors[Shop.Cartwright] },
    tinkerHome: { door: harbourDoors[Shop.Tinker] },
    smithHome: { door: harbourDoors.harbourInn },
    cooperCounter: besideShopDoor(craftLots.cooper),
    cartwrightCounter: besideShopDoor(craftLots.cartwright),
    tinkerCounter: besideShopDoor(craftLots.tinker),
    forge: {
        at: forgeAnvilStand,
        facingRadians: readFrontFacing(forgeTurnRadians),
    },
    //  Round the middle stall's west, east and south, clear of its
    //  benches, which face it from the south.
    cooperLunch: atMiddleStall(2.4, 1.2),
    cartwrightLunch: atMiddleStall(6.6, 1.2),
    tinkerLunch: atMiddleStall(2.2, -0.6),
    smithLunch: atMiddleStall(6.8, -0.6),
});

/** Each shop's keeper's day: the counter beside the door in the job
 *  villagers' hours, lunch at the square's middle stall, home over the
 *  shop when work ends. */
export const shopDays: Record<Shop, Schedule> = {
    [Shop.Cooper]: defineJobDay("hollis", {
        places: harbourDayPlaces,
        home: harbourDayPlaces.cooperHome,
        work: harbourDayPlaces.cooperCounter,
        noon: harbourDayPlaces.cooperLunch,
    }),
    [Shop.Cartwright]: defineJobDay("dunstan", {
        places: harbourDayPlaces,
        home: harbourDayPlaces.cartwrightHome,
        work: harbourDayPlaces.cartwrightCounter,
        noon: harbourDayPlaces.cartwrightLunch,
    }),
    [Shop.Tinker]: defineJobDay("ivy", {
        places: harbourDayPlaces,
        home: harbourDayPlaces.tinkerHome,
        work: harbourDayPlaces.tinkerCounter,
        noon: harbourDayPlaces.tinkerLunch,
    }),
};

/** Garrick's day: the anvil from half past six, lunch at the square,
 *  his room at the harbour's inn when work ends. */
export const smithDay = defineJobDay("garrick", {
    places: harbourDayPlaces,
    home: harbourDayPlaces.smithHome,
    work: harbourDayPlaces.forge,
    noon: harbourDayPlaces.smithLunch,
});
