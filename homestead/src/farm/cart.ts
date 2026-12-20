import {
    createQuery,
    defineTrait,
    emitEvent,
    findEntity,
    InactiveTrait,
    InteractedEvent,
    Not,
    readEach,
    readEvents,
    setTrait,
    TransformTrait,
    type Authority,
    type AuthoritativeStep,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import { FieldAct, measureFieldAct } from "../kits/diorama-village";
import {
    holdVillager,
    setVillagerSchedule,
    VillagerTrait,
} from "../kits/diorama-village/townsfolk";
import { villagePlaces } from "../maps/villagePlaces";
import { cartTripHours, cartWaitHours, tobinDay, tobinMissedDay } from "./days";
import { handName } from "./farmJob";
import { readHouseStageAnywhere } from "./guide";
import { houseRules, readHouseRepairTitle, VillageHouse } from "./houses";
import { FarmItem } from "./items";
import {
    JobCrateTrait,
    JobGivenEvent,
    JobTrait,
    readWage,
    wageEvery,
    VillagerJob,
    VillagerJobTrait,
} from "./jobs";
import { LarderKind, LarderTrait, readLarderRules } from "./larder";
import { FarmMap, FarmMapTrait, LeftMapTrait } from "./maps";
import { isActing, playFieldAct } from "./plot";
import { readFarmHours } from "./farmHours";
import { countArrivalRun } from "./arrival";
import { settleKeptMapAt } from "./keptRun";
import {
    readKeptMap,
    SavedLandTrait,
    writeKeptJob,
    writeKeptMap,
} from "./keptLand";
import {
    countUp,
    createEmptyNightRun,
    DayTallyTrait,
    isBeforeDayTally,
} from "./tally";
import { readUpgradeStep, Upgrade, upgradeRules } from "./upgrades";
import { readPlaceKey } from "./villagePatches";

//  Tobin's cart, the farm's rules and not the kit's: he loads Hazel's
//  bread at the farm's crate, pulls his cart down the road and unloads it
//  into the village bakery's larder, twice a day by the clock. Township
//  and Hay Day show each vehicle's cargo, its departure and its arrival;
//  Anno's players find a route that supplies too little hard to read, so
//  a trip that cannot run is missed with a reason the posts say in
//  words. Every number here is a first pick, to tune after playing.

/** The cart's numbers. */
export const cartRules = {
    /** Loaves the cart holds: half Hazel's crate, two batches of bread
     *  puddings. Two full trips put 20 in the larder, 4 of the 24 his
     *  wage. */
    room: 12,
    /** Game hours from leaving the farm to the unload at the larder. The
     *  walk is about 0.8 h at a villager's pace, so the unload never
     *  lands before he does. */
    roadHours: 1,
    /** Game hours before a trip Tobin stands at the farm's crate. */
    waitHours: cartWaitHours,
    /** The hours each day's trips leave the farm, from the job's hours. */
    tripHours: cartTripHours,
};

/** The loaves the cart holds a trip with `bought` of the cartwright's
 *  steps: `cartRules.room`, then each step's. */
export const readCartRoomAtStep = (bought: number) =>
    bought > 0
        ? upgradeRules[Upgrade.Cart].steps[bought - 1].effect
        : cartRules.room;

/** The loaves the cart holds a trip, as the cartwright's steps bought
 *  raise it. */
export const readCartRoom = (world: World) =>
    readCartRoomAtStep(readUpgradeStep(world, Upgrade.Cart));

/** Why a trip was missed. */
export enum CartMiss {
    /** The farm's crate held no bread as it was due to leave. */
    CrateEmpty = "crate-empty",
    /** The larder had no room for bread: its bread shelf or its whole room was full. */
    LarderFull = "larder-full",
}

/** What the posts say of each missed trip, in a player's words. */
export const cartMissLines: Record<CartMiss, string> = {
    [CartMiss.CrateEmpty]: "No bread",
    [CartMiss.LarderFull]: "No room for bread",
};

/** The last missed trip: why, and the farm hour it was due. */
export interface MissedTrip {
    reason: CartMiss;
    atHours: number;
}

/** On the world: Tobin's cart, one for the whole game, since Tobin is
 *  another entity on each map. Whether he holds the job, the loaves on
 *  the cart and how many of them are his wage still due, the farm hour
 *  they were loaded at, the next trip's farm hour, the last missed trip,
 *  the loaves delivered all told, and how many of them the player had
 *  seen as they last stood on the village. Farm hours are
 *  `readFarmHours`', which a load keeps. */
export const CartTrait = defineTrait("cart", {
    isHired: false,
    load: 0,
    wageDue: 0,
    loadedAtHours: null as number | null,
    nextTripAtHours: null as number | null,
    missed: (): MissedTrip | null => null,
    delivered: 0,
    seenDelivered: 0,
});

/** The cart's record, as the world holds it. */
export type CartRecord = TraitRecord<typeof CartTrait>;

/** On Tobin, on each map: the villager whose press gives the cart's
 *  job. */
export const CarterTrait = defineTrait("carter", {});

/** On the cart's post at each end of its trips. */
export const CartPostTrait = defineTrait("cartPost", {});

/** The farm hour of the first trip after `afterHours`. */
export function findNextTripHours(afterHours: number) {
    const day = Math.floor(afterHours / 24);
    for (let next = day; ; next += 1)
        for (const hour of cartRules.tripHours) {
            const at = next * 24 + hour;
            if (at > afterHours) return at;
        }
}

const standingCrates = createQuery(JobCrateTrait, Not(LeftMapTrait));
const standingLarders = createQuery(LarderTrait, Not(LeftMapTrait));

/** The farm's crate where the farm stands, or undefined. */
const findStandingCrate = (world: World) =>
    findEntity(
        world,
        standingCrates,
        (crate) => crate.get(JobCrateTrait)?.job === VillagerJob.Farm,
    );

/** The village bakery's larder where the village stands, or undefined:
 *  the harbour's store is a larder too, which the cart never fills. */
const findStandingLarder = (world: World) =>
    findEntity(
        world,
        standingLarders,
        (larder) => larder.get(LarderTrait)?.kind === LarderKind.Bakery,
    );

/** The arrival card's place for the cart's deliveries, counted once an
 *  arrival. */
const cartArrivalPlace = "cart";

/** The larder's place in the village's kept land. */
const larderPlace = readPlaceKey(
    villagePlaces.larder[0],
    villagePlaces.larder[2],
);

/** The loaves in the farm's crate: its own where the farm stands, else
 *  the farm's kept land's. */
export function readCrateBread(world: World) {
    const crate = findStandingCrate(world);
    if (crate) return crate.get(JobCrateTrait)?.goods[FarmItem.Bread] ?? 0;
    return (
        world.get(SavedLandTrait)?.maps[FarmMap.Farm]?.jobs[VillagerJob.Farm]
            ?.crate[FarmItem.Bread] ?? 0
    );
}

/** The goods on the larder's shelves: its own where the village stands,
 *  else the village's kept land's. */
export function readLarderGoods(
    world: World,
): Readonly<Partial<Record<FarmItem, number>>> {
    const larder = findStandingLarder(world);
    if (larder) return larder.get(LarderTrait)?.goods ?? {};
    return (
        world
            .get(SavedLandTrait)
            ?.maps[FarmMap.Village]?.larders.find(
                ({ at }) => at === larderPlace,
            )?.goods ?? {}
    );
}

/** The loaves the larder has room for: its room less every good it
 *  holds, and no more than bread's own share, as the cooper's larder
 *  bought raises both. */
export function readLarderBreadRoom(world: World) {
    const goods = readLarderGoods(world);
    const { room, goodRoom } = readLarderRules(world);
    let units = 0;
    for (const count of Object.values(goods)) units += count ?? 0;
    return Math.max(
        0,
        Math.min(room - units, goodRoom - (goods[FarmItem.Bread] ?? 0)),
    );
}

/** Puts `loaves` in the farm's crate, its own or the kept land's: a
 *  playtest's step, as Hazel's work would. False where neither stands, as
 *  on a farm the player has not been on yet. */
export function fillFarmCrate(writer: Authority, world: World, loaves: number) {
    const crate = findStandingCrate(world);
    if (crate) {
        setTrait(writer, crate, JobCrateTrait, {
            goods: {
                ...crate.get(JobCrateTrait)?.goods,
                [FarmItem.Bread]: loaves,
            },
        });
        return true;
    }
    const job = readKeptMap(world, FarmMap.Farm)?.jobs[VillagerJob.Farm];
    if (!job) return false;
    writeKeptJob(writer, world, {
        map: FarmMap.Farm,
        job: VillagerJob.Farm,
        fields: { crate: { ...job.crate, [FarmItem.Bread]: loaves } },
    });
    return true;
}

/** Takes `count` loaves from the farm's crate, its own or the kept
 *  land's. */
function takeCrateBread(step: AuthoritativeStep, count: number) {
    const crate = findStandingCrate(step.world);
    if (crate) {
        const goods = { ...crate.get(JobCrateTrait)?.goods };
        goods[FarmItem.Bread] = (goods[FarmItem.Bread] ?? 0) - count;
        if (goods[FarmItem.Bread] === 0) delete goods[FarmItem.Bread];
        setTrait(step, crate, JobCrateTrait, { goods });
        return;
    }
    const job = readKeptMap(step.world, FarmMap.Farm)?.jobs[VillagerJob.Farm];
    const goods = { ...job?.crate };
    goods[FarmItem.Bread] = (goods[FarmItem.Bread] ?? 0) - count;
    if (goods[FarmItem.Bread] === 0) delete goods[FarmItem.Bread];
    writeKeptJob(step, step.world, {
        map: FarmMap.Farm,
        job: VillagerJob.Farm,
        fields: { crate: goods },
    });
}

/** Puts `count` loaves on the larder's shelves, its own or the kept
 *  land's. */
function storeLarderBread(step: AuthoritativeStep, count: number) {
    const larder = findStandingLarder(step.world);
    if (larder) {
        const goods = { ...larder.get(LarderTrait)?.goods };
        goods[FarmItem.Bread] = (goods[FarmItem.Bread] ?? 0) + count;
        setTrait(step, larder, LarderTrait, { goods });
        return;
    }
    const part = step.world.get(SavedLandTrait)?.maps[FarmMap.Village];
    if (!part) return;
    const kept = part.larders.find(({ at }) => at === larderPlace);
    const goods = { ...kept?.goods };
    goods[FarmItem.Bread] = (goods[FarmItem.Bread] ?? 0) + count;
    writeKeptMap(step, step.world, {
        map: FarmMap.Village,
        part: {
            ...part,
            larders: [
                ...part.larders.filter(({ at }) => at !== larderPlace),
                { at: larderPlace, goods },
            ],
        },
    });
}

/** Whether Hazel holds the farm's job, on the farm or in its kept
 *  land, so the cart has bread to carry. */
export function isHazelWorking(world: World) {
    const crate = findStandingCrate(world);
    if (crate)
        return !!findEntity(
            world,
            standingHands,
            (hand) => hand.get(VillagerJobTrait)?.job === VillagerJob.Farm,
        );
    return (
        world.get(SavedLandTrait)?.maps[FarmMap.Farm]?.jobs[VillagerJob.Farm]
            ?.working ?? false
    );
}

const standingHands = createQuery(
    VillagerJobTrait,
    JobTrait,
    Not(LeftMapTrait),
);

/** Why the cart's job cannot be given yet, in a player's words, or null
 *  where it can: Tobin moves in once his house is whole, and Hazel's
 *  bread is what the cart carries. The house goes by its landmark, as
 *  the goal plate, the book and its own plate name it before he is met. */
export function readCartHireBlock(world: World) {
    const tobin = houseRules[VillageHouse.CartDriver];
    if (
        readHouseStageAnywhere(world, VillageHouse.CartDriver) <
        tobin.buildStages
    )
        return `The cart needs a driver. ${readHouseRepairTitle(tobin)} in the village.`;
    return isHazelWorking(world)
        ? null
        : `The cart needs ${handName}'s bread. Hire ${handName}.`;
}

/** Whether no map waits for its scene, so a crate or a larder is read
 *  where it is kept; the plugin runs the cart once the land is whole. */
const isCartSettled = (world: World) =>
    world.get(FarmMapTrait)?.requested === null;

const standingPosts = createQuery(CartPostTrait, Not(LeftMapTrait));
//  Tobin indoors or on the other map stays an entity out of play.
const standingCarters = createQuery(
    CarterTrait,
    Not(LeftMapTrait),
    Not(InactiveTrait),
);

/** Where the guide's goal of the cart's first run stands on the map whose
 *  scene stands: Tobin until he holds the job, where he stands here in
 *  play, and else the cart's post, which says when the next trip leaves
 *  or what his hire waits on. */
export const findCartGoal = (world: World) =>
    (world.get(CartTrait)?.isHired
        ? undefined
        : findEntity(world, standingCarters)) ??
    findEntity(world, standingPosts);

/** Unloads the cart at the larder: what the larder has room for goes on
 *  its shelves. Tobin's wage is one loaf in six of each load, taken as
 *  its bread goes in: one for every five that go in, and the rest of it
 *  once the last of its bread goes in, so a load paid over two unloads pays
 *  what one would. An unload the larder has no room for is missed with
 *  why, the load kept on the cart for the next trip. */
function unloadCart(
    step: AuthoritativeStep,
    cart: CartRecord,
    atHours: number,
) {
    //  A village the player left runs to the unload's hour first, so its
    //  baker bakes the bread from that hour on.
    if (!findStandingLarder(step.world))
        settleKeptMapAt(step, { map: FarmMap.Village, atHours });
    const bread = cart.load - cart.wageDue;
    const unloaded = Math.min(bread, readLarderBreadRoom(step.world));
    const wage =
        unloaded === bread
            ? cart.wageDue
            : Math.min(cart.wageDue, Math.floor(unloaded / (wageEvery - 1)));
    if (unloaded > 0) storeLarderBread(step, unloaded);
    const isSeen = step.world.get(FarmMapTrait)?.map === FarmMap.Village;
    const delivered = cart.delivered + unloaded;
    setTrait(step, step.world, CartTrait, {
        load: cart.load - unloaded - wage,
        wageDue: cart.wageDue - wage,
        loadedAtHours: null,
        delivered,
        seenDelivered: isSeen ? delivered : cart.seenDelivered,
        missed:
            unloaded === 0
                ? { reason: CartMiss.LarderFull, atHours }
                : cart.missed,
    });
    const tally = step.world.get(DayTallyTrait);
    //  An unload a settle ran from before the day's tally began, such as
    //  a load's closed time before the day it turned to, belongs to no
    //  night report.
    if (tally && unloaded > 0 && !isBeforeDayTally(step.world, atHours)) {
        const carted = { ...tally.carted };
        countUp(carted, FarmItem.Bread, unloaded);
        setTrait(step, step.world, DayTallyTrait, { carted });
    }
}

/** Leaves the farm on the trip due at `atHours`: loads what the crate
 *  holds up to the cart's room and the larder's room for bread, or
 *  misses the trip with why. Each end the player is off runs on to that
 *  hour first, so the crate holds what Hazel baked by it and the larder
 *  what the baker left. */
function leaveOnTrip(
    step: AuthoritativeStep,
    cart: CartRecord,
    atHours: number,
) {
    if (!findStandingCrate(step.world))
        settleKeptMapAt(step, { map: FarmMap.Farm, atHours });
    if (!findStandingLarder(step.world))
        settleKeptMapAt(step, { map: FarmMap.Village, atHours });
    const larderRoom = readLarderBreadRoom(step.world);
    const room = Math.min(readCartRoom(step.world), larderRoom) - cart.load;
    const crate = readCrateBread(step.world);
    const loaded = Math.max(0, Math.min(crate, room));
    const next = findNextTripHours(atHours);
    //  A trip runs only where it can move bread: a full larder misses it
    //  whatever the cart still holds.
    if (larderRoom <= 0 || (loaded === 0 && cart.load === 0)) {
        const reason =
            larderRoom <= 0 ? CartMiss.LarderFull : CartMiss.CrateEmpty;
        setTrait(step, step.world, CartTrait, {
            nextTripAtHours: next,
            missed: { reason, atHours },
        });
        return;
    }
    if (loaded > 0) takeCrateBread(step, loaded);
    setTrait(step, step.world, CartTrait, {
        load: cart.load + loaded,
        wageDue: cart.wageDue + readWage(loaded),
        loadedAtHours: atHours,
        nextTripAtHours: next,
        missed: null,
    });
}

/** Runs every unload and trip the farm's clock has passed, in their
 *  order, on whichever map the player stands, so the time away and a
 *  devtools jump run the same trips waiting would. A trip leaves only
 *  while Tobin holds the job; a load on the road unloads whatever. A
 *  load's moved clock runs the trips of its closed time too, after the
 *  map's jobs have run through it, as the land's restore waits for them.
 *  A village the player left settles to each unload's hour, so its baker
 *  bakes a delivery from that hour.
 *  ponytail: on a village the load opened on, a delivery lands after the
 *  baker's run through the closed time, so she bakes it only once the
 *  player plays: fewer pastries than waiting, never more. The cart's
 *  trips as events on that run's timeline would lift it. */
export function runCart(step: AuthoritativeStep) {
    const { world } = step;
    if (!isCartSettled(world)) return;
    const now = readFarmHours(world);
    //  Before this tick's unloads, which the player standing on the
    //  village sees.
    countUnseenDelivered(step);
    for (;;) {
        const cart = world.get(CartTrait);
        if (!cart) return;
        const unloadAt =
            cart.loadedAtHours === null
                ? Infinity
                : cart.loadedAtHours + cartRules.roadHours;
        const leaveAt =
            cart.isHired && cart.nextTripAtHours !== null
                ? cart.nextTripAtHours
                : Infinity;
        if (Math.min(unloadAt, leaveAt) > now) break;
        if (unloadAt <= leaveAt) unloadCart(step, cart, unloadAt);
        else leaveOnTrip(step, cart, leaveAt);
    }
}

/** The day Tobin keeps by the cart's record: at the farm's crate
 *  through a missed trip's hours until a trip loads again, else his
 *  own. */
export const readTobinDay = (cart: CartRecord | undefined) =>
    cart?.missed ? tobinMissedDay : tobinDay;

const carterDays = createQuery(CarterTrait, VillagerTrait, Not(LeftMapTrait));

/** Gives Tobin the day the cart's record calls for, on whichever map he
 *  stands: the switch is not saved and his villager mounts with his own
 *  day, so a load or a map's mount sets it again from the record. */
export function setTobinDay(step: AuthoritativeStep) {
    const schedule = readTobinDay(step.world.get(CartTrait));
    readEach(step.world, carterDays, (_, tobin) =>
        setVillagerSchedule(step, tobin, schedule),
    );
}

/** Counts the loaves the cart carried into the larder while the player
 *  was off the village into the village's arrival card, once, and marks
 *  them seen. */
function countUnseenDelivered(step: AuthoritativeStep) {
    const { world } = step;
    const cart = world.get(CartTrait);
    if (
        !cart ||
        world.get(FarmMapTrait)?.map !== FarmMap.Village ||
        cart.seenDelivered === cart.delivered
    )
        return;
    const run = createEmptyNightRun();
    countUp(run.carted, FarmItem.Bread, cart.delivered - cart.seenDelivered);
    countArrivalRun(step, world, { place: cartArrivalPlace, run });
    setTrait(step, world, CartTrait, { seenDelivered: cart.delivered });
}

/** Gives Tobin the cart's job with a handshake at a press on him on
 *  either map, where Hazel's bread can fill it; nothing once he holds it
 *  or while a shake still plays. The next trip is the first after the
 *  hire. */
export function takeCartPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const presser = record.by;
        const cart = step.world.get(CartTrait);
        if (
            !entity?.has(CarterTrait) ||
            !presser ||
            !cart ||
            cart.isHired ||
            isActing(step.world, entity) ||
            isActing(step.world, presser) ||
            readCartHireBlock(step.world)
        )
            continue;
        setTrait(step, step.world, CartTrait, {
            isHired: true,
            nextTripAtHours: findNextTripHours(readFarmHours(step.world)),
            missed: null,
        });
        const presserAt = presser.get(TransformTrait)?.position;
        if (presserAt)
            holdVillager(step, entity, {
                seconds: measureFieldAct(FieldAct.HandOver).seconds,
                faceTo: presserAt,
            });
        playFieldAct(step, presser, entity, FieldAct.HandOver);
        playFieldAct(step, entity, presser, FieldAct.HandOver);
        emitEvent(step, JobGivenEvent, { entity });
    }
}
