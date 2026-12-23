import {
    addTrait,
    createQuery,
    findEntity,
    removeTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { addItem, countItem } from "@spawnite/engine/inventory";
import {
    collectWorkshopBatch,
    FieldAct,
    measureFieldAct,
    startWorkshopBatch,
    WorkshopMachine,
} from "../kits/diorama-village";
import { FarmCrop, farmCrops } from "./crops";
import { FarmItem, itemPrices } from "./items";
import {
    deductWage,
    findJobCrate,
    findProductiveRate,
    isCarryingGoods,
    JobBlock,
    JobCrateTrait,
    JobHeldTrait,
    JobTrait,
    measureWalkWays,
    takeCrateGoods,
    readCrateRoom,
    readWage,
    VillagerJob,
    VillagerJobTrait,
    workCrate,
    type JobKind,
    type JobRate,
    type JobWork,
    type LeaveUnderWayOptions,
} from "./jobs";
import { defineCrateOutlet, readLandCrateRoom } from "./crateOutlet";
import { readStandingLand } from "./jobLand";
import { type JobLand, type StandingJobLand } from "./jobs/land";
import {
    findLarder,
    LarderKind,
    LarderTrait,
    readLarderRoom,
    readLarderRules,
    storeInLarder,
    takeFromLarder,
} from "./larder";
import { FarmMap, LeftMapTrait } from "./maps";
import { playFieldAct } from "./plot";
import {
    findWorkshop,
    isWorkshopBuilt,
    villageBakery,
    type Pastry,
} from "./workshops";

//  The village bakery, the baker's standing job: she takes each batch's
//  carrots and corn from the farmhand's crate and the rest from the
//  larder the player fills, bakes the
//  pastry the open requests need most, or else the dearest she can, and
//  stacks the pastries in a crate by the bakery. Graveyard Keeper's
//  zombies take one station's goods to the next, and The Settlers' and
//  Anno's carriers bring a chain's inputs to a building; here she walks
//  each batch's goods to the oven herself, so the player sees the
//  larder's goods become pastries. Her loop carries and sets down, and
//  never stoops.

/** The bakery job's numbers: the farm's rules. */
export const bakeryRules = {
    //  Six full batches after her wage, five pastries each: an evening's
    //  work from a filled larder, so the player comes back to a crate of
    //  them, and a night fills it whole while the larder holds out.
    /** The pastries the crate holds, every kind together. */
    crateRoom: 30,
};

/** Every pastry the village bakery bakes, its own good first. */
export const pastries: readonly Pastry[] = [
    villageBakery,
    ...villageBakery.alsoMakes,
];

/** What the bakery job stacks and carries to the crate. */
const bakeryGoods = {
    goods: pastries.map(({ output }) => output.item),
} as const;

/** Every pastry item, in the bakery's order. */
export const pastryItems: readonly FarmItem[] = bakeryGoods.goods;

/** Every item a pastry takes, which the baker carries to the oven. */
const pastryInputs: readonly FarmItem[] = [
    ...new Set(
        pastries.flatMap(({ inputs }) => inputs.map(({ item }) => item)),
    ),
];

/** The crops she takes from the farmhand's crate rather than the larder. */
const isFieldsCrop = (item: FarmItem) =>
    item === FarmItem.Carrot || item === FarmItem.Corn;

/** A batch the baker means to bake: the pastry and its units. */
export interface BakeryPlan {
    good: Pastry;
    units: number;
}

/** The units of `item` within her reach: what she carries, what the
 *  larder holds, and the farmhand's crate's for a crop. */
function countReachable(land: JobLand, item: FarmItem) {
    const larder = land.readLarderGoods(LarderKind.Bakery);
    const fields = isFieldsCrop(item)
        ? land.readCrateGoods(VillagerJob.Fields)
        : null;
    return (
        land.countBag(VillagerJob.Bakery, item) +
        (larder?.[item] ?? 0) +
        (fields?.[item] ?? 0)
    );
}

/** The units of `good` the goods in her reach bake, up to its most. */
function countPlanUnits(land: JobLand, good: Pastry) {
    let units = good.most;
    for (const { item, count } of good.inputs)
        units = Math.min(units, Math.floor(countReachable(land, item) / count));
    return units;
}

//  Written in place by each read.
const nextPlan: BakeryPlan = { good: villageBakery, units: 0 };

/** The batch the baker bakes next, from what she carries, the larder and
 *  the farmhand's crate: the pastry the pinned requests need most, less
 *  what her crate holds of it, or else the dearest she can, as many as a
 *  batch takes; or null where she can bake none. A read, for the step and
 *  a page alike; the record is scratch, rewritten by the next read. */
export function readBakeryPlan(land: JobLand): Readonly<BakeryPlan> | null {
    const pinned = land.readPinnedItems();
    const stacked = land.readCrateGoods(VillagerJob.Bakery);
    let best: Pastry | null = null;
    let bestNeed = 0;
    let bestPrice = -1;
    let bestUnits = 0;
    for (const good of pastries) {
        const { item } = good.output;
        const units = countPlanUnits(land, good);
        if (units < 1) continue;
        const need = Math.max(0, (pinned[item] ?? 0) - (stacked?.[item] ?? 0));
        const price = itemPrices[item] ?? 0;
        if (need < bestNeed || (need === bestNeed && price <= bestPrice))
            continue;
        best = good;
        bestNeed = need;
        bestPrice = price;
        bestUnits = units;
    }
    if (!best) return null;
    nextPlan.good = best;
    nextPlan.units = bestUnits;
    return nextPlan;
}

/** The units of `item` `plan` takes in all. */
function readPlanCount(plan: Readonly<BakeryPlan> | null, item: FarmItem) {
    if (!plan) return 0;
    const input = plan.good.inputs.find((each) => each.item === item);
    return input ? input.count * plan.units : 0;
}

/** Whether the baker carries an input `plan` does not take, or more of
 *  one than it takes, which she puts back in the larder. */
const isCarryingSpare = (baker: Entity, plan: Readonly<BakeryPlan> | null) =>
    pastryInputs.some(
        (item) => countItem(baker, item) > readPlanCount(plan, item),
    );

//  The stores her bag sends her to for a plan, and what each gives,
//  written in place by `readFetches`.
const fetches = {
    larder: false,
    fields: false,
    fromLarder: {} as Partial<Record<FarmItem, number>>,
    fromFields: {} as Partial<Record<FarmItem, number>>,
};
const owed: Partial<Record<FarmItem, number>> = {};

/** Takes what `plan` still owes from a store's `goods` into `from`, crops
 *  only where `isCropsOnly`. */
function fetchFrom(
    plan: Readonly<BakeryPlan>,
    goods: Readonly<Partial<Record<FarmItem, number>>> | null,
    from: Partial<Record<FarmItem, number>>,
    isCropsOnly: boolean,
) {
    for (const { item } of plan.good.inputs) {
        if (isCropsOnly && !isFieldsCrop(item)) continue;
        const taken = Math.min(
            owed[item] ?? 0,
            (goods?.[item] ?? 0) - (from[item] ?? 0),
        );
        if (taken <= 0) continue;
        from[item] = (from[item] ?? 0) + taken;
        owed[item] = (owed[item] ?? 0) - taken;
    }
}

/** The stores the baker walks to on `land` for `plan`, and what each
 *  gives, in the order `readBakeryWork` sends her: a spare back to the
 *  larder where it has room, then for the first input she lacks, the
 *  fields crate for a crop it holds, else the larder, each store giving
 *  all it holds of what she lacks. */
function readFetches(land: JobLand, plan: Readonly<BakeryPlan>) {
    fetches.larder = fetches.fields = false;
    for (const item of pastryInputs) {
        delete fetches.fromLarder[item];
        delete fetches.fromFields[item];
        owed[item] =
            readPlanCount(plan, item) - land.countBag(VillagerJob.Bakery, item);
    }
    const larder = land.readLarderGoods(LarderKind.Bakery);
    const fields = land.readCrateGoods(VillagerJob.Fields);
    let stocked = 0;
    for (const count of Object.values(larder ?? {})) stocked += count ?? 0;
    const visitLarder = () => {
        fetches.larder = true;
        fetchFrom(plan, larder, fetches.fromLarder, false);
    };
    if (
        larder &&
        readLarderRules(land.world).room > stocked &&
        pastryInputs.some((item) => (owed[item] ?? 0) < 0)
    )
        visitLarder();
    for (;;) {
        const lacked = plan.good.inputs.find(
            ({ item }) => (owed[item] ?? 0) > 0,
        )?.item;
        if (lacked === undefined) break;
        const isFields =
            isFieldsCrop(lacked) &&
            (fields?.[lacked] ?? 0) > (fetches.fromFields[lacked] ?? 0);
        //  A store she has been to gives no more.
        if (isFields ? fetches.fields : fetches.larder) break;
        if (isFields) {
            fetches.fields = true;
            fetchFrom(plan, fields, fetches.fromFields, true);
        } else visitLarder();
    }
    return fetches;
}

/** The first input of `plan` she still lacks, or null where she carries
 *  every one. */
function findLackedInput(baker: Entity, plan: Readonly<BakeryPlan>) {
    for (const { item, count } of plan.good.inputs)
        if (countItem(baker, item) < count * plan.units) return item;
    return null;
}

/** Whether the bakery works or holds a batch that is not the baker's:
 *  the player's own, which she leaves alone. */
const isPlayersBatch = (workshop: Entity) =>
    !workshop.has(JobHeldTrait) &&
    (workshop.has(WorkshopMachine.is.working) ||
        workshop.has(WorkshopMachine.is.ready));

/** The village bakery, or undefined where none stands. */
const findVillageBakery = (world: World) =>
    findWorkshop(world, villageBakery.name);

//  Written in place by each read.
const nextWork: JobWork = { station: null, blocked: null };

/** Sends the baker to `station`, or writes why she waits. */
function setWork(station: Entity | null, blocked: JobBlock | null = null) {
    nextWork.station = station;
    nextWork.blocked = blocked;
    return nextWork;
}

/** What the baker does next, the chain's far end first so the goods move
 *  on: pastries to the crate, her ready batch out of the oven, a spare
 *  input back to the larder, a batch's full inputs into the oven, then
 *  the next input she lacks from the farmhand's crate or the larder. She
 *  gathers the next batch while one bakes. A full crate stops the job; a
 *  batch of the player's in the oven waits on the player. */
export function readBakeryWork(world: World, baker: Entity): JobWork {
    const crate = findJobCrate(world, VillagerJob.Bakery);
    if (!crate || readCrateRoom(world, crate, bakeryRules.crateRoom) === 0)
        return setWork(null, JobBlock.CrateFull);
    if (isCarryingGoods(baker, bakeryGoods)) return setWork(crate);
    const workshop = findVillageBakery(world);
    if (!workshop || workshop.has(WorkshopMachine.is.unbuilt))
        return setWork(null);
    if (workshop.has(JobHeldTrait) && workshop.has(WorkshopMachine.is.ready))
        return setWork(workshop);
    const isOvenBusy = isPlayersBatch(workshop);
    const plan = readBakeryPlan(readStandingLand(world));
    const larder = findLarder(world);
    if (
        larder &&
        readLarderRoom(world, larder) > 0 &&
        isCarryingSpare(baker, plan)
    )
        return setWork(larder);
    if (!plan)
        return setWork(
            null,
            isOvenBusy
                ? JobBlock.BakeryBusy
                : workshop.has(JobHeldTrait)
                  ? null
                  : JobBlock.LarderEmpty,
        );
    const lacked = findLackedInput(baker, plan);
    if (lacked === null) {
        if (workshop.has(WorkshopMachine.is.idle)) return setWork(workshop);
        return setWork(null, isOvenBusy ? JobBlock.BakeryBusy : null);
    }
    const fields = findJobCrate(world, VillagerJob.Fields);
    if (
        isFieldsCrop(lacked) &&
        (fields?.get(JobCrateTrait)?.goods[lacked] ?? 0) > 0
    )
        return setWork(fields ?? null);
    return setWork(larder ?? null);
}

/** The lacked share of each input of `plan` from `source`, by `take`;
 *  whether any came. */
function gatherInputs(
    baker: Entity,
    plan: Readonly<BakeryPlan>,
    take: (item: FarmItem, count: number) => number,
) {
    let isTaken = false;
    for (const { item, count } of plan.good.inputs) {
        const lacked = count * plan.units - countItem(baker, item);
        if (lacked > 0 && take(item, lacked) > 0) isTaken = true;
    }
    return isTaken;
}

//  The larder's scratch: what she puts back, written in place by each act.
const spares: Partial<Record<FarmItem, number>> = {};

/** At the larder: puts back what her batch does not take, then takes
 *  what it lacks of the larder's goods; whether she did either. */
function workLarder(step: AuthoritativeStep, larder: Entity, baker: Entity) {
    const plan = readBakeryPlan(readStandingLand(step.world));
    for (const item of pastryInputs) {
        const spare = countItem(baker, item) - readPlanCount(plan, item);
        if (spare > 0) spares[item] = spare;
        else delete spares[item];
    }
    let isWorked =
        storeInLarder(step, larder, { from: baker, goods: spares }) > 0;
    if (
        plan &&
        //  Any good it holds, a crop she put back included.
        gatherInputs(baker, plan, (item, count) => {
            const taken = takeFromLarder(step, larder, { item, count });
            if (taken > 0) addItem(step, baker, { item, count: taken });
            return taken;
        })
    )
        isWorked = true;
    if (isWorked) playFieldAct(step, baker, larder, FieldAct.HandOver);
    return isWorked;
}

/** At the farmhand's crate: takes the carrots and corn her batch lacks;
 *  whether she took any. */
function workFieldsCrate(
    step: AuthoritativeStep,
    crate: Entity,
    baker: Entity,
) {
    const plan = readBakeryPlan(readStandingLand(step.world));
    if (
        !plan ||
        !gatherInputs(baker, plan, (item, count) => {
            if (!isFieldsCrop(item)) return 0;
            const taken = takeCrateGoods(step, crate, { item, count });
            if (taken > 0) addItem(step, baker, { item, count: taken });
            return taken;
        })
    )
        return false;
    playFieldAct(step, baker, crate, FieldAct.HandOver);
    return true;
}

/** At the oven: takes her ready batch out, keeping her wage, or puts in
 *  the batch she planned, by its name, so a spare she carries never
 *  turns the oven to another pastry; whether she did either. */
function workOven(step: AuthoritativeStep, workshop: Entity, baker: Entity) {
    //  Read again on arrival: the goods in reach may have grown the batch
    //  while she walked, and she fetches the rest first.
    const plan = readBakeryPlan(readStandingLand(step.world));
    if (workshop.has(JobHeldTrait) && workshop.has(WorkshopMachine.is.ready)) {
        const taken = collectWorkshopBatch(step, workshop, baker);
        if (!taken) return false;
        removeTrait(step, workshop, JobHeldTrait);
        deductWage(step, baker, taken);
    } else if (
        plan &&
        findLackedInput(baker, plan) === null &&
        workshop.has(WorkshopMachine.is.idle) &&
        startWorkshopBatch(step, workshop, baker, { good: plan.good }) > 0
    )
        addTrait(step, workshop, JobHeldTrait, { job: VillagerJob.Bakery });
    else return false;
    playFieldAct(step, baker, workshop, FieldAct.HandOver);
    return true;
}

/** One act of the baker's at `station`; whether she did one. A station
 *  or a baker on a map the player left is not hers to work. */
function workBakery(step: AuthoritativeStep, station: Entity, baker: Entity) {
    if (station.has(LeftMapTrait) || baker.has(LeftMapTrait)) return false;
    if (station.has(LarderTrait)) return workLarder(step, station, baker);
    const crate = station.get(JobCrateTrait);
    if (crate?.job === VillagerJob.Bakery)
        return workCrate(step, station, baker, {
            goods: bakeryJob.goods,
            room: bakeryRules.crateRoom,
        });
    if (crate?.job === VillagerJob.Fields)
        return workFieldsCrate(step, station, baker);
    return workOven(step, station, baker);
}

/** Whether the village bakery stands built, which the job needs. */
const isBakeryOpen = (world: World) =>
    isWorkshopBuilt(world, villageBakery.name);

/** Seconds a hand-over at a station takes her. */
const handOverSeconds = measureFieldAct(FieldAct.HandOver).seconds;

//  Written in place by each read: the pace, and the batch it counts,
//  which the run spends after counting it.
const bakeryRate: JobRate = {
    labourSeconds: 0,
    readySeconds: 0,
    longestStepSeconds: 0,
    batchGoods: {},
};
const ratePlan: BakeryPlan = { good: villageBakery, units: 0 };

/** The baker's pace through skipped time: a batch is one bake of the
 *  batch she would bake now, from the goods in her reach, her wage kept.
 *  Her labour is a hand-over at the larder, at the farmhand's crate where
 *  the batch takes a crop, two at the oven and one at her crate, and the
 *  walks there and back from the oven, with no fetch for a batch she
 *  carries. She gathers the next batch while
 *  one bakes, so a batch comes as fast as the longer of her labour and
 *  the bake allows. A batch of the player's in the oven stops the run, as
 *  it stops her by day. */
function readBakeryRate(land: JobLand): JobRate | null {
    const workshop = land.readWorkshop(villageBakery.name);
    const oven = workshop?.place;
    const isOvenFree =
        !!workshop &&
        !workshop.isUnbuilt &&
        !workshop.isPaused &&
        !(workshop.heldBy === null && (workshop.isWorking || workshop.isReady));
    const larder = land.findLarderPlace(LarderKind.Bakery);
    const crate = land.findCratePlace(VillagerJob.Bakery);
    const plan = readBakeryPlan(land);
    if (!oven || !larder || !crate || !plan || !isOvenFree) return null;
    const { item } = plan.good.output;
    const yieldUnits = plan.units - readWage(plan.units);
    //  While her batch in the oven holds room in the crate, a new batch
    //  runs only where it fits beside it whole, so none of it waits in her
    //  bag to take that room once play resumes.
    const reserved = readOvenYield(land);
    if (
        reserved > 0 &&
        readLandCrateRoom(land, VillagerJob.Bakery, bakeryRules.crateRoom) -
            reserved <
            yieldUnits
    )
        return null;
    ratePlan.good = plan.good;
    ratePlan.units = plan.units;
    const speed = land.readVillager(VillagerJob.Bakery)?.speed ?? 0;
    const fields = land.findCratePlace(VillagerJob.Fields);
    const [crateThere, crateBack] = measureWalkWays({
        speed,
        from: oven,
        to: crate,
    });
    //  Goods she carries already, such as those she gathered as the player
    //  left, take no walk to fetch.
    const visits = readFetches(land, plan);
    let labour = 3 * handOverSeconds + crateThere + crateBack;
    let longestLeg = Math.max(crateThere, crateBack);
    //  From idle she fetches, then bakes from her put-in. The larder
    //  stands within her reach of her post, so a fetch from it alone walks
    //  only back. The fields' crate stands down the lane, so a fetch there
    //  walks out to it too, and one through both stores walks out to and
    //  back from each, no shorter than her way from one to the other.
    let fill = 0;
    if (visits.larder) {
        const [there, back] = measureWalkWays({
            speed,
            from: oven,
            to: larder,
        });
        labour += handOverSeconds + there + back;
        longestLeg = Math.max(longestLeg, there, back);
        fill += handOverSeconds + (visits.fields ? there : 0) + back;
    }
    if (visits.fields) {
        const [there, back] = fields
            ? measureWalkWays({ speed, from: oven, to: fields })
            : [Infinity, Infinity];
        labour += handOverSeconds + there + back;
        longestLeg = Math.max(longestLeg, there, back);
        fill += handOverSeconds + there + back;
    }
    for (const good of bakeryGoods.goods) delete bakeryRate.batchGoods[good];
    bakeryRate.batchGoods[item] = yieldUnits;
    bakeryRate.labourSeconds = labour;
    bakeryRate.fillSeconds = fill;
    //  The take-out, her next batch's put-in and the carry to the crate.
    bakeryRate.landingSeconds = 2 * handOverSeconds + crateThere;
    bakeryRate.readySeconds = plan.good.seconds;
    bakeryRate.longestStepSeconds = longestLeg + handOverSeconds;
    return findProductiveRate(bakeryRate, bakeryGoods.goods);
}

//  What her claim took, written in place by each claim.
const claimed: Partial<Record<FarmItem, number>> = {};

/** Claims the batch the rate last counted as she starts it: its inputs
 *  from what she carries first, then from the stores `readFetches` sends
 *  her to; what it took. */
function claimBakeryBatch(step: AuthoritativeStep, land: JobLand) {
    const job = VillagerJob.Bakery;
    const { fromLarder, fromFields } = readFetches(land, ratePlan);
    for (const item in claimed) delete claimed[item as FarmItem];
    for (const { item, count } of ratePlan.good.inputs) {
        const carried = Math.min(
            count * ratePlan.units,
            land.countBag(job, item),
        );
        if (carried > 0)
            land.removeBagGoods(step, job, { item, count: carried });
        claimed[item] =
            carried +
            land.takeLarderGoods(step, LarderKind.Bakery, {
                item,
                count: fromLarder[item] ?? 0,
            }) +
            land.takeCrateGoods(step, VillagerJob.Fields, {
                item,
                count: fromFields[item] ?? 0,
            });
    }
    ratePlan.units = 0;
    return claimed;
}

/** The pastries her batch in the oven, working or ready, stacks after
 *  her wage, or 0 where the oven holds no batch of hers. */
function readOvenYield(land: JobLand) {
    const oven = land.readWorkshop(villageBakery.name);
    if (!oven || oven.heldBy === null) return 0;
    return oven.units - readWage(oven.units);
}

/** The seconds from the run's start until her batch in the oven comes
 *  ready: the bake it had left then, none where it stood ready, or null
 *  where the land cannot say. */
function readOvenSecondsLeft(land: JobLand) {
    const oven = land.readWorkshop(villageBakery.name);
    if (!oven || oven.heldBy === null) return null;
    return oven.leftSeconds ?? (oven.isReady && oven.wasReady ? 0 : null);
}

/** The pastry and units whose inputs `claimed` holds whole, or null. */
function findClaimedBatch(
    claimed: Readonly<Partial<Record<FarmItem, number>>>,
) {
    for (const good of pastries) {
        const [first] = good.inputs;
        const units = first ? (claimed[first.item] ?? 0) / first.count : 0;
        if (
            Number.isInteger(units) &&
            units > 0 &&
            good.inputs.every(
                ({ item, count }) => claimed[item] === count * units,
            ) &&
            pastryInputs.every(
                (item) =>
                    (claimed[item] ?? 0) === 0 ||
                    good.inputs.some((input) => input.item === item),
            )
        )
            return { good, units };
    }
    return null;
}

/** Leaves her batch in the oven with the bake it has left, where the run
 *  had put it in by its end; whether it did. */
// ponytail: a batch from idle a settle cut reads its ready second with
// its take-out and carry folded in, so it is left that much more bake.
// Keeping the start in the save lifts it, as for the cut near a shift.
function leaveBakeryUnderWay(
    step: AuthoritativeStep,
    land: StandingJobLand,
    { claimed, readyInSeconds, stack }: LeaveUnderWayOptions,
) {
    const batch = findClaimedBatch(claimed);
    if (!batch || readyInSeconds >= batch.good.seconds) return false;
    //  Her batch the oven held as the span began came out before this one
    //  went in, so it lands now, into the room the run kept for it.
    const oven = land.readWorkshop(villageBakery.name);
    //  A name no pastry has leaves the oven busy, so the batch goes back.
    const earlier =
        oven?.heldBy === VillagerJob.Bakery &&
        (oven.isWorking || oven.isReady) &&
        pastries.find(({ name }) => name === (oven.good || villageBakery.name));
    if (earlier) {
        const { item, count } = earlier.output;
        const made = oven.units * count;
        const due = made - readWage(made);
        land.emptyWorkshop(step, VillagerJob.Bakery, villageBakery.name);
        const rest = due - stack(item, due);
        if (rest > 0)
            land.addBagGoods(step, VillagerJob.Bakery, { item, count: rest });
    }
    return land.fillWorkshop(step, VillagerJob.Bakery, villageBakery.name, {
        good: batch.good,
        units: batch.units,
        leftSeconds: Math.max(0, readyInSeconds),
    });
}

/** The baker's job on the village: the larder's goods and the farmhand's
 *  carrots and corn baked into pastries, stacked in the crate by the
 *  bakery. */
export const bakeryJob: JobKind = {
    map: FarmMap.Village,
    goods: bakeryGoods.goods,
    carries: pastryInputs,
    outlet: defineCrateOutlet(VillagerJob.Bakery, bakeryRules.crateRoom),
    isOpen: isBakeryOpen,
    hireLine: "Hire to run the bakery",
    readMissing: (world) =>
        isBakeryOpen(world) ? null : "Runs the bakery once it is built",
    stackLine: "Stacking pastries",
    readWork: readBakeryWork,
    work: workBakery,
    readRate: readBakeryRate,
    claimBatch: claimBakeryBatch,
    readReservedRoom: readOvenYield,
    readReservedSeconds: readOvenSecondsLeft,
    leaveUnderWay: leaveBakeryUnderWay,
};

const bakers = createQuery(VillagerJobTrait, JobTrait);

/** The baker while she holds her job, on the map whose scene stands, or
 *  undefined. */
const findWorkingBaker = (world: World) =>
    findEntity(
        world,
        bakers,
        (villager) =>
            villager.get(VillagerJobTrait)?.job === VillagerJob.Bakery,
    );

/** Whether the baker holds her job now, on the map whose scene stands. */
export const isBakerWorking = (world: World) => !!findWorkingBaker(world);

//  Auto's scratch: the goods in her bag and the larder not yet set aside
//  for a pastry, by every input the fields do not grow, written in place
//  by each read.
const unclaimed: Partial<Record<FarmItem, number>> = {};
const stockInputs = pastryInputs.filter((item) => !isFieldsCrop(item));

/** The pastries in the order the baker prefers them with no request, the
 *  dearest first, as the oven tries them. */
const preferredPastries: readonly Pastry[] = [
    ...villageBakery.alsoMakes,
    villageBakery,
];

/** Fills `unclaimed` with the goods the baker's bag and the larder on
 *  `land` hold. */
function readUnclaimedStock(land: JobLand) {
    const larder = land.readLarderGoods(LarderKind.Bakery);
    for (const item of stockInputs)
        unclaimed[item] =
            (larder?.[item] ?? 0) + land.countBag(VillagerJob.Bakery, item);
}

/** Sets aside the units of `good` the unclaimed goods support, up to
 *  `most`, and returns them, so a good two pastries share is counted
 *  once. */
function claimStockedUnits(good: Pastry, most: number) {
    let units = most;
    for (const { item, count } of good.inputs)
        if (!isFieldsCrop(item))
            units = Math.min(units, Math.floor((unclaimed[item] ?? 0) / count));
    for (const { item, count } of good.inputs)
        if (!isFieldsCrop(item))
            unclaimed[item] = (unclaimed[item] ?? 0) - count * units;
    return units;
}

//  Auto's per-pastry scratch: the units the pinned requests still ask,
//  and those of them the stock covers, by pastry, in the bakery's order,
//  and the pastries' places in the order she serves the requests.
const asked: number[] = pastries.map(() => 0);
const coveredAsked: number[] = pastries.map(() => 0);
const requestOrder: number[] = pastries.map((_good, index) => index);

/** The stall's price of the pastry at `index`. */
const readPastryPrice = (index: number) => {
    const item = pastries[index]?.output.item;
    return item ? (itemPrices[item] ?? 0) : 0;
};

/** Orders two pastries' places as the baker serves requests: the larger
 *  unmet request first, then the dearer, as `readBakeryPlan` chooses. */
const compareRequests = (one: number, other: number) =>
    (asked[other] ?? 0) - (asked[one] ?? 0) ||
    readPastryPrice(other) - readPastryPrice(one);

/** Adds to `needed` the carrots and corn the bakery needs, for each
 *  pastry a crop goes into: the units the pinned requests still ask, less
 *  what her crate holds, and, while the baker works, the units her bag
 *  and the larder hold the other goods for beyond those, up to a batch.
 *  The goods go to the requests first, the largest unmet one first, and
 *  then to the dearest pastry, as she bakes them. A request's crops count
 *  whatever the larder holds, since the player fills it for the request;
 *  past the requests, Auto grows only crops she can bake. */
export function addBakeryCropNeeds(
    land: JobLand,
    needed: Record<FarmCrop, number>,
) {
    const pinned = land.readPinnedItems();
    const stacked = land.readCrateGoods(VillagerJob.Bakery);
    const baker = !!land.readVillager(VillagerJob.Bakery)?.isWorking;
    if (baker) readUnclaimedStock(land);
    pastries.forEach((good, index) => {
        const { item } = good.output;
        asked[index] = Math.max(
            0,
            (pinned[item] ?? 0) - (stacked?.[item] ?? 0),
        );
    });
    requestOrder.sort(compareRequests);
    for (const index of requestOrder) {
        const good = pastries[index];
        coveredAsked[index] =
            baker && good
                ? claimStockedUnits(
                      good,
                      Math.min(asked[index] ?? 0, good.most),
                  )
                : 0;
    }
    for (const good of preferredPastries) {
        const index = pastries.indexOf(good);
        const extra = baker
            ? claimStockedUnits(good, good.most - (coveredAsked[index] ?? 0))
            : 0;
        const units = Math.max(
            asked[index] ?? 0,
            (coveredAsked[index] ?? 0) + extra,
        );
        if (units === 0) continue;
        for (const { item, count } of good.inputs)
            for (const crop of Object.values(FarmCrop))
                if (farmCrops[crop].item === item)
                    needed[crop] += count * units;
    }
}
