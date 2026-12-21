import {
    hashNumbers,
    createQuery,
    defineSave,
    definePlugin,
    defineSystem,
    defineTrait,
    editList,
    findCharacter,
    findEntity,
    list,
    NpcMachineTrait,
    PlayerTrait,
    NpcTrait,
    Phase,
    readEach,
    readCommands,
    defineCommand,
    maxCommandBurst,
    maxCommandsPerSecond,
    readTrait,
    readUnixSeconds,
    setTrait,
    teleport,
    TransformTrait,
    type AuthoritativeStep,
    type DeepReadonly,
    type Entity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import { findCreditedPlayer } from "../workers/helpers";
import {
    CargoRefusal,
    readCargo,
    removeCargo,
    type CargoTransferCheckContext,
    type CargoTransferContext,
} from "@spawnite/engine/carrying";
import { boatRows, hasOpeningSailed } from "../dock/boat";
import { countSale } from "./chain";
import {
    calculateBottlePrice,
    findPressPart,
    readJuicery,
    createReceipt,
} from "./stations";
import { isFeatureOpen } from "./upgrades";
import { countOpenPresses } from "./hoppers";
import { countIslanders, isIslandPeopled } from "./stationUsers";
import { addSaleItem, creditTreasury, readTreasury } from "./treasury";
import { IslandFeature } from "../land/levels";
import { goldenRefusalLine, isGolden } from "./golden";
import { beachHutZone, isInZone } from "../land/layout";
import { Vector3 } from "three";
import { addContribution } from "../records/islandRecord";
import { OrderTrait } from "@spawnite/engine/orders";
import { OrderKind, OrderStage } from "../workers/helpers";

//  The tasting stand: a service rush
//  the crew starts at a beach cart. Customers walk up, each asks for one
//  juice the spouts hold, waiting in the hut while they hold no bottle a
//  waiting customer does not count on, then
//  waits with its patience, and takes the bottle a player walks in.
//  Each pays the island's price and a tip that grows with an unbroken
//  run; a miss ends the tips and takes nothing.
//  Cooking Fever's customers and Overcooked 2's run are the precedent.

/** A rush's size, from the players on the island as it starts. */
export enum RushSize {
    Crew = "crew",
    Solo = "solo",
}

/** A rush's customers in all, the places they wait at, in the order a
 *  customer takes a free one, and each customer's patience. */
export interface RushTerms {
    customers: number;
    places: readonly number[];
    patienceSeconds: number;
}

export const rushTerms: Record<RushSize, RushTerms> = {
    [RushSize.Crew]: { customers: 9, places: [1, 0, 2], patienceSeconds: 40 },
    [RushSize.Solo]: { customers: 6, places: [0, 2], patienceSeconds: 60 },
};

/** Seconds a customer takes from the beach hut to its place, facing the
 *  cart: about 2 s on its feet, the farthest place included, and the turn. */
export const walkInSeconds = 3;
/** Seconds at least between two customers setting off. */
export const setOffGapSeconds = 3;
/** Seconds a customer who left takes to walk off, after which it goes. */
export const walkOffSeconds = 12;
/** Seconds the stand rests after a rush before its bell rings again. */
export const restSeconds = 8 * 60;
/** Workers the stand takes at once: a crew rush keeps three places
 *  waiting, so a second worker fetches while the first serves. */
export const standWorkers = 2;
/** A run's tip, a step of this percent of its price for each customer
 *  served in a row, up to `tipSteps` steps. */
export const tipStepPercent = 15;
export const tipSteps = 4;

/** A customer of a rush: its id, its place, the boat row of the juice it
 *  asks for, when it set off, and when it left, served with its tip or
 *  not, or null while it is still there. */
export interface Customer {
    id: number;
    place: number;
    ask: number;
    setOffAtSeconds: number;
    leftAtSeconds: number | null;
    isServed: boolean;
    tip: number;
}

/** What the stand keeps: the rushes run, the longest run of customers
 *  served in a row, and the wall-clock second its bell rings again. */
export const StandTrait = defineTrait(
    "islandStand",
    { rushes: 0, bestRun: 0, readyAtSeconds: 0 },
    {
        types: {
            rushes: "uint32",
            bestRun: "uint8",
            readyAtSeconds: "float64",
        },
    },
);

export type Stand = DeepReadonly<TraitRecord<typeof StandTrait>>;

export const standSaves = defineSave({
    scopes: ["world"],
    each: StandTrait,
    version: 1,
});

/** The rush running now, never saved, so a room that restarts ends it:
 *  its number, 0 while none runs, its size, the customers set off so far,
 *  those still there or walking off, the run served in a row, whether
 *  customers still tip, the customers served, and when the next may set
 *  off. */
export const RushTrait = defineTrait(
    "islandRush",
    {
        rush: 0,
        size: (): RushSize => RushSize.Crew,
        setOff: 0,
        customers: list(
            (): Customer => ({
                id: 0,
                place: 0,
                ask: 0,
                setOffAtSeconds: 0,
                leftAtSeconds: null,
                isServed: false,
                tip: 0,
            }),
            Math.max(
                ...Object.values(rushTerms).map(({ customers }) => customers),
            ),
        ),
        run: 0,
        isTipping: true,
        served: 0,
        nextSetOffAtSeconds: 0,
    },
    {
        types: {
            rush: "uint32",
            setOff: "uint8",
            run: "uint8",
            served: "uint8",
        },
    },
);

export type Rush = DeepReadonly<TraitRecord<typeof RushTrait>>;

const standQuery = createQuery(StandTrait);

export function findStand(world: World) {
    return findEntity(world, standQuery);
}

/** Whether the stand stands: the island's level opens the shore, and
 *  the second boat has sailed. Read from the boat, so no flag is kept. */
export function isStandOpen(world: World) {
    return (
        isFeatureOpen(readJuicery(world), IslandFeature.Island) &&
        hasOpeningSailed(world)
    );
}

/** Whether a rush runs. */
export function isRushOn(rush: Rush | undefined) {
    return (rush?.rush ?? 0) > 0;
}

/** Whether the bell rings: the stand stands, no rush runs, and it has
 *  rested since the last. */
export function isBellReady(world: World, stand: Entity) {
    const record = readTrait(stand, StandTrait);
    return (
        !!record &&
        isStandOpen(world) &&
        !isRushOn(readTrait(stand, RushTrait)) &&
        readUnixSeconds(world) >= record.readyAtSeconds
    );
}

export function readArrivalSeconds(customer: DeepReadonly<Customer>) {
    return customer.setOffAtSeconds + walkInSeconds;
}

/** Whether `customer` stands at its place waiting, at `now`. */
export function isWaiting(customer: DeepReadonly<Customer>, now: number) {
    return (
        customer.leftAtSeconds === null && now >= readArrivalSeconds(customer)
    );
}

/** The share of its patience `customer` has left at `now`, from 1 as it
 *  arrives to 0. */
export function readPatienceShare(
    rush: Rush,
    customer: DeepReadonly<Customer>,
    now: number,
) {
    const { patienceSeconds } = rushTerms[rush.size];
    const waited = Math.max(0, now - readArrivalSeconds(customer));
    return Math.max(0, 1 - waited / patienceSeconds);
}

/** Whether `customer` takes a bottle at `now`: it waits at its place with
 *  patience left. The carry runs before the rush, so on the tick its
 *  patience runs out it still stands there, and takes nothing. */
export function isServable(
    rush: Rush,
    customer: DeepReadonly<Customer>,
    now: number,
) {
    return (
        isWaiting(customer, now) && readPatienceShare(rush, customer, now) > 0
    );
}

/** The juice `customer` asks for, by its bottle's cargo name. */
export function readAskedJuice(customer: DeepReadonly<Customer>) {
    return boatRows[customer.ask].juice.name;
}

/** The tip the `run`th customer served in a row gives on `price`, the
 *  juice's base price: a step for each, up to `tipSteps`, rounded up to
 *  a whole coin. Counted in whole percents before the one division, so
 *  no fraction of a percent sits a hair past a whole coin and rounds up. */
export function calculateTip(price: number, run: number) {
    const steps = Math.min(run, tipSteps);
    return Math.ceil((price * tipStepPercent * steps) / 100);
}

//  The rows `listSpareRows` reads into, and its counts of each row's
//  bottles at the spouts, in a server's hands and asked for, refilled by
//  the next read.
const spareRows: number[] = [];
const spoutCounts: number[] = [];
const carriedCounts: number[] = [];
const askedCounts: number[] = [];

const workerQuery = createQuery(OrderTrait);

/** The orders whose worker takes every bottle at its spout elsewhere: to the
 *  moored boat, the pavilion or the counter. */
const elsewhereKinds: readonly string[] = [
    OrderKind.Load,
    OrderKind.Deliver,
    OrderKind.Carry,
];

//  The spouts a worker walks to for elsewhere, refilled by `listSpareRows`.
const takenSpouts = new Set<Entity>();

/** Counts `goods`' bottles into `counts` by boat row, golden ones aside,
 *  which the stand turns away. */
function countBottles(goods: ReturnType<typeof readCargo>, counts: number[]) {
    for (const { cargo, data } of goods) {
        if (isGolden(data)) continue;
        const row = boatRows.findIndex(({ juice }) => juice.name === cargo);
        if (row >= 0) counts[row]++;
    }
}

function clearCounts(counts: number[]) {
    counts.length = boatRows.length;
    counts.fill(0);
}

/** The boat rows of the juices the presses' spouts hold a bottle of that
 *  none of `customers` still there counts on, at a spout no worker walks to
 *  for the boat, the pavilion or the counter; empty while there are none.
 *  A bottle a worker on its way to the stand carries covers a customer's
 *  ask, and never sets another off, since what the stand does not take
 *  goes on to the counter. A customer asks for what a worker can
 *  fetch at once, one bottle each. Refilled by the next read: copy what
 *  you keep. */
export function listSpareRows(
    world: World,
    customers: readonly DeepReadonly<Customer>[],
): readonly number[] {
    clearCounts(spoutCounts);
    clearCounts(carriedCounts);
    clearCounts(askedCounts);
    takenSpouts.clear();
    readEach(world, workerQuery, ([order], worker) => {
        if (order.kind === OrderKind.Serve && order.stage !== OrderStage.Sell)
            countBottles(readCargo(worker), carriedCounts);
        else if (
            order.stage === OrderStage.Fetch &&
            elsewhereKinds.includes(order.kind)
        ) {
            //  A delivery fetches from its stage's spout, which can differ
            //  from the one its order named.
            const spout = order.stageStation ?? order.station;
            if (spout) takenSpouts.add(spout);
        }
    });
    const open = countOpenPresses(readJuicery(world));
    for (let press = 0; press < open; press++) {
        const spout = findPressPart(world, { part: "spout", press });
        if (spout && !takenSpouts.has(spout))
            countBottles(readCargo(spout), spoutCounts);
    }
    for (const customer of customers)
        if (customer.leftAtSeconds === null) askedCounts[customer.ask]++;
    spareRows.length = 0;
    for (let row = 0; row < boatRows.length; row++) {
        const uncovered = Math.max(0, askedCounts[row] - carriedCounts[row]);
        if (spoutCounts[row] > uncovered) spareRows.push(row);
    }
    return spareRows;
}

/** The ask of customer `id`: one of `rows`, by the engine's hash of its id,
 *  so a test knows it and a replay draws it again. */
export function drawAsk(rows: readonly number[], id: number) {
    return rows[Math.floor(hashNumbers(id) * rows.length)];
}

/** Customers of one rush take ids from the rush's number on, this many
 *  apart, so every customer an island meets has an id of its own. */
const idsPerRush = 16;

function refuse(detail: string) {
    return { refusal: CargoRefusal.Refused, detail };
}

/** The stand takes a bottle a customer waiting there asks for, and leaves
 *  any other good in the player's arms with a line saying why. */
export function checkAtStand({
    world,
    to,
    item,
    accepted,
}: CargoTransferCheckContext) {
    const rush = to && readTrait(to, RushTrait);
    if (!rush || !to.has(StandTrait)) return null;
    if (!isRushOn(rush)) return refuse("Ring the bell to start a rush.");
    if (isGolden(item.data)) return refuse(goldenRefusalLine);
    const now = readUnixSeconds(world);
    let asking = 0;
    for (const customer of rush.customers)
        if (
            isServable(rush, customer, now) &&
            readAskedJuice(customer) === item.cargo
        )
            asking++;
    for (const { cargo } of accepted) if (cargo === item.cargo) asking--;
    return asking > 0 ? null : refuse("Nobody at the stand asks for that.");
}

/** A transfer into the stand, in the same transaction: each bottle goes to
 *  the customer asking for it with the least patience left, who pays its
 *  price and the run's tip into the treasury and leaves. */
export function serveAtStand({
    writer,
    world,
    to,
    carrier,
    items,
}: CargoTransferContext) {
    const rush = to && readTrait(to, RushTrait);
    if (!to || !rush || !to.has(StandTrait)) return null;
    const held = readTreasury(world);
    if (!held)
        throw new Error("stand.ts: the island has no treasury to sell into.");
    const now = readUnixSeconds(world);
    const customers = rush.customers.map((customer) => ({ ...customer }));
    let { run, served } = rush;
    //  A customer whose patience ran out this tick has missed already,
    //  though the rush sends it off after the carry: no bottle tips now.
    const isTipping =
        rush.isTipping &&
        !rush.customers.some(
            (customer) =>
                isWaiting(customer, now) &&
                readPatienceShare(rush, customer, now) <= 0,
        );
    const receipt = createReceipt();
    for (const item of items) {
        let chosen: Customer | undefined;
        for (const customer of customers)
            if (
                isServable(rush, customer, now) &&
                readAskedJuice(customer) === item.cargo &&
                (!chosen || customer.setOffAtSeconds < chosen.setOffAtSeconds)
            )
                chosen = customer;
        const price = calculateBottlePrice(world, item);
        //  checkAtStand refused it before the transfer began; a second
        //  look here, in the commit, so a customer is never served twice.
        if (!chosen || price === undefined)
            return refuse("Nobody at the stand asks for that.");
        if (isTipping) run++;
        //  On the juice's base price, as a full boat's bonus counts, so a
        //  dressed bottle or a hot afternoon never tips past the boat.
        const tip = isTipping
            ? calculateTip(boatRows[chosen.ask].bottlePrice, run)
            : 0;
        chosen.leftAtSeconds = now;
        chosen.isServed = true;
        chosen.tip = tip;
        served++;
        addSaleItem(receipt, { cargo: item.cargo, price: price + tip });
    }
    removeCargo(writer, to, { count: items.length });
    const kept = editList(writer, to, RushTrait.fields.customers);
    customers.forEach((customer, index) => {
        if (customer.isServed !== rush.customers[index].isServed)
            kept.set(index, customer);
    });
    setTrait(writer, to, RushTrait, { run, served, isTipping });
    if (carrier) countSale(writer, world, { carrier, count: items.length });
    const seller = carrier && findCreditedPlayer(world, carrier);
    if (seller)
        addContribution(writer, world, seller, { bottles: items.length });
    creditTreasury(writer, { held, receipt });
    return null;
}

/** Why the room refuses a tap's ring of the bell. */
export enum BellRefusal {
    /** The stand stands closed, rests after a rush, or runs one. */
    Resting = "resting",
}

/** Whether a customer waiting at the stand now asks for `cargo`. */
export function isAskedAtStand(world: World, cargo: string) {
    const stand = findStand(world);
    const rush = stand && readTrait(stand, RushTrait);
    if (!rush || !isRushOn(rush)) return false;
    const now = readUnixSeconds(world);
    return rush.customers.some(
        (customer) =>
            isServable(rush, customer, now) &&
            readAskedJuice(customer) === cargo,
    );
}

/** Whether a customer of the running rush who has not left asks for
 *  `cargo`, one still walking to the cart included: a bottle a worker must
 *  not take to the counter. */
export function isReservedAtStand(world: World, cargo: string) {
    const stand = findStand(world);
    const rush = stand && readTrait(stand, RushTrait);
    if (!rush || !isRushOn(rush)) return false;
    return rush.customers.some(
        (customer) =>
            customer.leftAtSeconds === null &&
            readAskedJuice(customer) === cargo,
    );
}

/** A tap's ring of the bell starts a rush, sized by the players on the
 *  island, for anyone, a visitor too, since a rush spends nothing. */
function ringBell(step: AuthoritativeStep) {
    for (const command of readCommands(step, tastingStand.commands.ringBell)) {
        const entity = findStand(step.world);
        if (!entity || !isBellReady(step.world, entity)) {
            command.refuse(BellRefusal.Resting);
            continue;
        }
        command.accept();
        const stand = readTrait(entity, StandTrait)!;
        setTrait(step, entity, StandTrait, { rushes: stand.rushes + 1 });
        setTrait(step, entity, RushTrait, {
            rush: stand.rushes + 1,
            size:
                countIslanders(step.world) > 1 ? RushSize.Crew : RushSize.Solo,
            setOff: 0,
            run: 0,
            isTipping: true,
            served: 0,
            nextSetOffAtSeconds: readUnixSeconds(step),
        });
        editList(step, entity, RushTrait.fields.customers).clear();
    }
}

/** The moment a customer's leaving is judged at, and whether anyone is
 *  on the island to serve it. */
interface LeaveOptions {
    now: number;
    isPeopled: boolean;
}

/** Whether `customer` leaves at `now`: its patience ran out, or nobody is
 *  on the island to serve it. */
function isLeaving(
    rush: Rush,
    customer: DeepReadonly<Customer>,
    { now, isPeopled }: LeaveOptions,
) {
    if (customer.leftAtSeconds !== null) return false;
    return (
        !isPeopled ||
        (isWaiting(customer, now) &&
            readPatienceShare(rush, customer, now) <= 0)
    );
}

/** Runs the rush on the wall clock: a customer whose patience ran out
 *  leaves and ends the tips, a free place sets the next customer off, a
 *  customer who left walks off, and the rush ends once nobody is left to
 *  come or nobody is on the island, which rests the stand. */
function runRush(step: AuthoritativeStep) {
    const entity = findStand(step.world);
    const rush = entity && readTrait(entity, RushTrait);
    //  An idle stand, the most ticks, allocates nothing.
    if (!entity || !rush || (!isRushOn(rush) && rush.customers.length === 0))
        return;
    const now = readUnixSeconds(step);
    const isPeopled = isIslandPeopled(step.world);
    const terms = rushTerms[rush.size];
    const occupied = rush.customers.filter(
        (customer) => customer.leftAtSeconds === null,
    ).length;
    const isSettingOff =
        isRushOn(rush) &&
        isPeopled &&
        rush.setOff < terms.customers &&
        occupied < terms.places.length &&
        now >= rush.nextSetOffAtSeconds &&
        //  Read last, so a step reads the spouts only once a customer could
        //  set off: it waits in the hut until a spout holds its bottle.
        listSpareRows(step.world, rush.customers).length > 0;
    const isChanging =
        isSettingOff ||
        //  A rush still waiting for its first customer ends as the last
        //  player leaves, with nobody there to leave.
        (isRushOn(rush) && !isPeopled) ||
        rush.customers.some(
            (customer) =>
                isLeaving(rush, customer, { now, isPeopled }) ||
                (customer.leftAtSeconds !== null &&
                    now >= customer.leftAtSeconds + walkOffSeconds),
        );
    if (!isChanging) return;
    let { isTipping, setOff, nextSetOffAtSeconds } = rush;
    const customers = editList(step, entity, RushTrait.fields.customers);
    //  From the end, so a removal moves no customer not yet read.
    for (let index = customers.length - 1; index >= 0; index--) {
        const customer = customers.items[index];
        if (
            customer.leftAtSeconds !== null &&
            now >= customer.leftAtSeconds + walkOffSeconds
        )
            customers.remove(index);
        else if (isLeaving(rush, customer, { now, isPeopled })) {
            //  A miss ends the tips; a rush that ends with nobody on the
            //  island misses nobody.
            if (isPeopled) isTipping = false;
            customers.set(index, { ...customer, leftAtSeconds: now });
        }
    }
    if (isSettingOff) {
        const taken = new Set(
            customers.items
                .filter((customer) => customer.leftAtSeconds === null)
                .map(({ place }) => place),
        );
        const place = terms.places.find((free) => !taken.has(free))!;
        const id = rush.rush * idsPerRush + setOff;
        customers.push({
            id,
            place,
            ask: drawAsk(listSpareRows(step.world, customers.items), id),
            setOffAtSeconds: now,
            leftAtSeconds: null,
            isServed: false,
            tip: 0,
        });
        setOff++;
        nextSetOffAtSeconds = now + setOffGapSeconds;
    }
    const isOver =
        isRushOn(rush) &&
        (!isPeopled ||
            (setOff >= terms.customers &&
                customers.items.every(
                    (customer) => customer.leftAtSeconds !== null,
                )));
    setTrait(step, entity, RushTrait, {
        rush: isOver ? 0 : rush.rush,
        isTipping,
        setOff,
        nextSetOffAtSeconds,
    });
    if (isOver) {
        const stand = readTrait(entity, StandTrait)!;
        setTrait(step, entity, StandTrait, {
            bestRun: Math.max(stand.bestRun, rush.run),
            readyAtSeconds: now + restSeconds,
        });
    }
}

const playerQuery = createQuery(PlayerTrait);
/** Metres in front of the hut's door a player's character is stood. */
const doorStep = 0.8;
//  Written in place on a move.
const outsideHut = new Vector3();

/** Steps any player's character found inside the beach hut out onto the
 *  sand in front of its door: one that stood there as the stand opened
 *  and the hut rose round it, which the bar across the door would shut
 *  in, or one a teleport put there. */
function clearHut(step: AuthoritativeStep) {
    if (!isStandOpen(step.world)) return;
    const [hutX, hutZ] = beachHutZone.centre;
    readEach(step.world, playerQuery, (_traits, player) => {
        const character = findCharacter(step.world, player);
        const position =
            character && readTrait(character, TransformTrait)?.position;
        if (!character || !position) return;
        if (!isInZone(beachHutZone, position.x, position.z)) return;
        outsideHut.set(
            hutX,
            position.y,
            hutZ + beachHutZone.size[1] / 2 + doorStep,
        );
        teleport(step, character, { position: outsideHut });
    });
}

/** A customer NPC's rush customer, by id. */
export const CustomerTrait = defineTrait("islandCustomer", { id: 0 });

/** The routines a customer runs, and the events the stand sends it as it
 *  is served or leaves unserved. */
export enum CustomerRoutine {
    Arrive = "arrive",
    Wait = "wait",
    Thank = "thank",
    Sigh = "sigh",
    Gone = "gone",
}

export const customerServedEvent = "served";
export const customerLeftEvent = "left";

const customerQuery = createQuery(CustomerTrait, NpcTrait);

/** Sends each customer NPC its event once its customer has left, served
 *  or not, so it thanks or sighs and walks off. */
function sendCustomers(step: AuthoritativeStep) {
    const entity = findStand(step.world);
    const rush = entity && readTrait(entity, RushTrait);
    if (!rush || rush.customers.length === 0) return;
    readEach(step.world, customerQuery, ([{ id }, npc], customerEntity) => {
        if (
            npc.routine !== CustomerRoutine.Arrive &&
            npc.routine !== CustomerRoutine.Wait
        )
            return;
        const customer = rush.customers.find((each) => each.id === id);
        if (!customer || customer.leftAtSeconds === null) return;
        readTrait(customerEntity, NpcMachineTrait)?.compiled?.machine.send(
            step,
            customerEntity,
            customer.isServed ? customerServedEvent : customerLeftEvent,
        );
    });
}

export const tastingStand = definePlugin(() => ({
    name: "tasting-stand",
    commands: {
        ringBell: defineCommand(
            {},
            {
                refusals: Object.values(BellRefusal),
                perSecond: maxCommandsPerSecond,
                burst: maxCommandBurst,
            },
        ),
    },
    systems: [
        defineSystem({
            name: "bell",
            phase: Phase.Rules,
            answers: ["ringBell"],
            description:
                "Starts a rush at the tasting stand on a tap's ring of its bell, once it has rested.",
            run: ringBell,
        }),
        defineSystem({
            name: "rush",
            phase: Phase.Rules,
            description:
                "Runs the stand's rush: patience, the next customer, walking off and the end.",
            run: runRush,
        }),
        defineSystem({
            name: "hut",
            phase: Phase.Rules,
            description:
                "Steps a player's character found inside the beach hut out in front of its door.",
            run: clearHut,
        }),
        defineSystem({
            name: "customers",
            phase: Phase.Rules,
            description:
                "Sends each customer NPC its thanks or its sigh once it has left.",
            run: sendCustomers,
        }),
    ],
}))();
