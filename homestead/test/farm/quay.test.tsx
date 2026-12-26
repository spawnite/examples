import { act } from "react";
import { expect } from "vitest";
import {
    InteractTrait,
    findTimeOfDay,
    readTickRate,
    requireAuthority,
    setTimeOfDay,
    stepSeconds,
    stepUntil,
    writeCommand,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import {
    pressInteract,
    runAuthoritativeSystemForTest,
} from "@spawnite/engine/testing";
import {
    BuildStageTrait,
    readStageCost,
    sleepBeats,
} from "../../src/kits/diorama-village";
import { farm } from "../../src/farm/farm.plugin";
import {
    GuideStep,
    GuideTrait,
    TrackedGoodTrait,
    TrackedStepTrait,
} from "../../src/farm/guide";
import { FarmItem } from "../../src/farm/items";
import { FarmMap } from "../../src/farm/maps";
import { harbourRequests } from "../../src/farm/requests";
import { RequestBoardTrait } from "../../src/kits/diorama-village";
import {
    findMarkingMoment,
    GuideMoment,
    guideMoments,
    MomentsTrait,
} from "../../src/farm/moments";
import { readStallWorth } from "../../src/farm/orders";
import {
    BerthTrait,
    isQuayBuilt,
    QuayTrait,
    readDayOrder,
    readShipCoins,
    readShipPay,
    quayRules,
    loadShip,
    readNextDockHours,
    readShipPhase,
    ShipPhase,
    shipOrders,
    shipRules,
} from "../../src/farm/quay";
import { readFarmHours } from "../../src/farm/farmHours";
import { innNightPrice, reportSeconds } from "../../src/farm/sleep";
import { DayTallyTrait, NightReportTrait } from "../../src/farm/tally";
import { FarmCalendarTrait } from "../../src/farm/weather";
import { formatHour } from "../../src/farm/HarbourQuay";
import { readShipCrates } from "../../src/farm/GuideMoments";
import {
    readOrderParts,
    readShownOrder,
} from "../../src/farm/guide/hud/GoalCard";
import { isAskMarking } from "../../src/farm/track";
import { BestOrderTrait, OrderKind } from "../../src/farm/bestOrder";
import {
    findBerth,
    openBuiltQuay,
    readQuayShip,
    readShip,
    requireQuay,
    setClock,
} from "./harbourYard";
import { harbourPlaces } from "../../src/maps/harbourPlaces";
import {
    findDoor,
    give,
    it,
    onRoad,
    openSavedHarbour,
    press,
    readCoins,
    readRecord,
    standAt,
    standAtDoorAt,
    swingSeconds,
    walkRoad,
    type Farmyard,
} from "./farmyard";
import { setTrait } from "../writes";
import { untilCommitted } from "../runInAct";

//  The harbour quay: a site the player pays to finish in stages, then a
//  ship a day with an order, paid by the stall's price as it loads and
//  a bonus when full, on the farm's clock through a night, the time away
//  and a closed game.

type Yard = Pick<Farmyard, "farm" | "character" | "player">;

/** Stands at the pier's head and presses the berth. */
async function loadFromBag(yard: Yard) {
    await standAt(yard, harbourPlaces.berthSide);
    press(yard, findBerth(yard));
}

/** Sleeps the night at the village's inn from nine in the evening, paid,
 *  to the morning's report, and wakes. Returns the report's day. */
async function sleepAtInn(yard: Yard) {
    give(yard, {}, innNightPrice);
    await standAtDoorAt(yard, 21);
    press(yard, findDoor(yard));
    stepSeconds(yard.farm, sleepBeats.fallSeconds + sleepBeats.darkSeconds);
    const report = yard.farm.world.get(NightReportTrait)?.day;
    stepSeconds(yard.farm, reportSeconds + sleepBeats.riseSeconds + 0.2);
    await untilCommitted(yard.farm);
    await act(async () => undefined);
    return report;
}

const readHour = ({ farm }: Pick<Farmyard, "farm">) =>
    findTimeOfDay(farm.world) ?? expect.unreachable("no clock");

//  Each order's pay worked out by hand from the stall's prices, bread 20,
//  apple pie 14, bread pudding 48, corn muffin 34 and carrot cake 20, and
//  doubled, so a change to the sum fails here.
const expectedCoins = {
    "bakers-run": 512,
    "inn-supply": 328,
    feast: 672,
    loaves: 480,
};

it("prices every ship's order at double the stall's price for its goods", () => {
    expect(
        Object.fromEntries(
            shipOrders.map((order) => [order.name, readShipCoins(order)]),
        ),
    ).toEqual(expectedCoins);
    expect(shipRules.bonus).toBe(1);
    for (const order of shipOrders) {
        const goods = Object.values(order.items).reduce((a, b) => a + b, 0);
        expect(goods, order.name).toBeGreaterThanOrEqual(10);
        expect(Object.keys(order.items).length, order.name).toBeLessThanOrEqual(
            3,
        );
    }
    expect(readDayOrder(5, false)).toBe(shipOrders[5 % shipOrders.length]);
});

it("raises the quay's site a stage at each press that pays one, refuses a short one, and at the last opens the gate and docks the first ship", async ({
    scene,
}) => {
    const yard = await openSavedHarbour(scene, null);
    setClock(yard, 3, 21);
    const quay = requireQuay(yard);
    expect(isQuayBuilt(quay)).toBe(false);
    expect(yard.farm.world.query(BerthTrait)).toHaveLength(0);

    const first = readStageCost(quayRules, 0);
    give(yard, first.items, first.coins - 1);
    await standAt(yard, harbourPlaces.quayGateSide);
    expect(quay.get(InteractTrait)?.prompt).toMatch(/^Build the quay · /);
    press(yard, quay);
    expect(quay.get(BuildStageTrait)?.stage).toBe(0);

    give(yard, {}, 1);
    stepSeconds(yard.farm, swingSeconds);
    await standAt(yard, harbourPlaces.quayGateSide);
    press(yard, quay);
    expect(quay.get(BuildStageTrait)?.stage).toBe(1);
    expect(countItem(yard.character, FarmItem.Wood)).toBe(0);

    for (let stage = 1; stage < quayRules.buildStages; stage++) {
        const share = readStageCost(quayRules, stage);
        give(yard, share.items, share.coins);
        stepSeconds(yard.farm, swingSeconds);
        await standAt(yard, harbourPlaces.quayGateSide);
        press(yard, quay);
    }
    await untilCommitted(yard.farm);
    await act(async () => undefined);
    expect(isQuayBuilt(quay)).toBe(true);
    expect(readCoins(yard)).toBe(0);
    //  Opened at nine in the evening of day 3, the first ship stays its
    //  twelve hours, to nine the next morning, whatever the timetable.
    expect(readShip(yard)).toEqual({
        order: readDayOrder(3, false).name,
        dockedAtHours: expect.closeTo(3 * 24 + 21, 0),
        sailsAtHours: expect.closeTo(3 * 24 + 21 + shipRules.firstShipHours, 0),
        loaded: {},
        sailedAtHours: null,
    });
    expect(yard.farm.world.query(BerthTrait)).toHaveLength(1);
}, 120_000);

it("pays a full ship the stall's price as each crate loads and the bonus with the last, and the ship sails at once", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, { day: 1 });
    const order = readDayOrder(1, false);
    expect(readShip(yard)?.order).toBe(order.name);
    const [first, ...rest] = Object.entries(order.items) as [
        FarmItem,
        number,
    ][];
    if (!first) expect.unreachable("an order with no goods");

    give(yard, { [first[0]]: first[1] + 2 });
    await loadFromBag(yard);
    expect(countItem(yard.character, first[0])).toBe(2);
    expect(readCoins(yard)).toBe(readStallWorth({ [first[0]]: first[1] }));
    expect(readShipPay(readShip(yard) ?? expect.unreachable())).toEqual({
        paid: readStallWorth({ [first[0]]: first[1] }),
        toCome: readShipCoins(order) - readStallWorth({ [first[0]]: first[1] }),
    });

    give(yard, Object.fromEntries(rest));
    await loadFromBag(yard);
    expect(readCoins(yard)).toBe(readShipCoins(order));
    //  It casts off with every crate, takes no more, and sails out of the
    //  water before the berth is free.
    expect(readQuayShip(yard)).toMatchObject({
        loaded: order.items,
        sailedAtHours: expect.closeTo(readFarmHours(yard.farm.world), 1),
    });
    give(yard, order.items);
    await loadFromBag(yard);
    expect(readCoins(yard)).toBe(readShipCoins(order));
    stepUntil(yard.farm, () => readQuayShip(yard) === null, {
        maxSeconds: 20,
    });
    //  A full ship sails early, and no second docks the same day.
    stepSeconds(yard.farm, 1);
    expect(readQuayShip(yard)).toBeNull();
    setClock(yard, 2, 7.5);
    expect(readShip(yard)?.order).toBe(readDayOrder(2, false).name);
}, 120_000);

//  Day 3's ship asks for bread alone.
const breadDay = 3;

it("pays a short ship the stall's price for what loaded and nothing more as it sails at its hour, and a press with none of its goods loads nothing", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, { day: breadDay });
    expect(readDayOrder(breadDay, false).items).toEqual({
        [FarmItem.Bread]: 12,
    });
    give(yard, { [FarmItem.Wheat]: 5 });
    await loadFromBag(yard);
    expect(readShip(yard)?.loaded).toEqual({});
    //  The berth says what the ship wants, as a refused hire says what
    //  it lacks, and its press reads "Load" again once the bag holds it.
    const readBerthPrompt = () => findBerth(yard).get(InteractTrait)?.prompt;
    expect(readBerthPrompt()).toBe("None in your bag");

    give(yard, { [FarmItem.Bread]: 2 });
    await untilCommitted(yard.farm);
    await act(async () => undefined);
    expect(readBerthPrompt()).toBe("Load the ship");
    await loadFromBag(yard);
    expect(readShip(yard)?.loaded).toEqual({ [FarmItem.Bread]: 2 });
    expect(readCoins(yard)).toBe(2 * 20);

    //  It casts off at its hour, whatever step reads it.
    setClock(yard, breadDay, shipRules.sailHour + 0.05);
    expect(readQuayShip(yard)).toMatchObject({
        loaded: { [FarmItem.Bread]: 2 },
        sailedAtHours: breadDay * 24 + shipRules.sailHour,
    });
    expect(readShip(yard)).toBeNull();
    expect(readCoins(yard)).toBe(2 * 20);
    //  The evening and the night stand empty.
    setClock(yard, breadDay, 23);
    expect(readShip(yard)).toBeNull();
    setClock(yard, breadDay, 3);
    expect(readShip(yard)).toBeNull();
}, 120_000);

it("loads nothing on the step the ship's hour comes, and counts a dawn the calendar has not yet turned to the new day", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, { day: breadDay });
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    await standAt(yard, harbourPlaces.berthSide);
    give(yard, { [FarmItem.Bread]: 2 });
    //  The press and the hour land on one step, the presses first.
    setTimeOfDay(authority, shipRules.sailHour);
    press(yard, findBerth(yard));
    expect(readCoins(yard)).toBe(0);
    expect(countItem(yard.character, FarmItem.Bread)).toBe(2);
    expect(readShip(yard)).toBeNull();

    //  The step the clock passes dawn reads the new day before the
    //  calendar turns, so a ship docked then keeps its twelve hours.
    setTrait(authority, world, FarmCalendarTrait, {
        day: breadDay + 1,
        isNight: true,
    });
    setTimeOfDay(authority, 6.2);
    expect(readFarmHours(world)).toBeCloseTo((breadDay + 2) * 24 + 6.2);
}, 60_000);

it("keeps a partly loaded ship through a walk to the village and back inside its day, and finds the next day's ship, empty, past a night away", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, { day: breadDay, hour: 8 });
    give(yard, { [FarmItem.Bread]: 3 });
    await loadFromBag(yard);
    const village = await walkRoad(
        scene,
        yard,
        onRoad(FarmMap.Harbour, FarmMap.Village),
    );
    setClock(village, breadDay, 15);
    const back = await walkRoad(
        scene,
        village,
        onRoad(FarmMap.Village, FarmMap.Harbour),
    );
    expect(readShip(back)?.loaded).toEqual({ [FarmItem.Bread]: 3 });

    const away = await walkRoad(
        scene,
        back,
        onRoad(FarmMap.Harbour, FarmMap.Village),
    );
    //  A night slept on the village jumps the clock to the next morning.
    setClock(away, breadDay + 1, 9);
    const after = await walkRoad(
        scene,
        away,
        onRoad(FarmMap.Village, FarmMap.Harbour),
    );
    //  Docked at seven while the player was away, it stands moored.
    expect(readShip(after)).toMatchObject({
        order: readDayOrder(breadDay + 1, false).name,
        dockedAtHours: (breadDay + 1) * 24 + shipRules.dockHour,
        loaded: {},
    });
    expect(readCoins(after)).toBe(3 * 20);
}, 180_000);

it("keeps the quay's stage, its ship's load and the day's sailed ship through a closed game", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, { day: breadDay, hour: 10 });
    give(yard, { [FarmItem.Bread]: 4 });
    await loadFromBag(yard);
    const record = readRecord(yard.session);
    await yard.farm.unmount();

    const next = await openSavedHarbour(scene, record);
    expect(isQuayBuilt(requireQuay(next))).toBe(true);
    expect(readShip(next)).toMatchObject({
        order: readDayOrder(breadDay, false).name,
        loaded: { [FarmItem.Bread]: 4 },
    });

    //  The ship filled and sailed, the day's next save loads it gone, and
    //  no second docks before its hour.
    give(next, { [FarmItem.Bread]: 8 });
    await loadFromBag(next);
    expect(readShip(next)).toBeNull();
    const sailed = readRecord(next.session);
    await next.farm.unmount();
    //  A reload as it sails out keeps it sailing, with its crates.
    const reloaded = await openSavedHarbour(scene, sailed);
    expect(readQuayShip(reloaded)).toMatchObject({
        loaded: { [FarmItem.Bread]: 12 },
        sailedAtHours: expect.any(Number),
    });
    stepUntil(reloaded.farm, () => readQuayShip(reloaded) === null, {
        maxSeconds: 20,
    });
    expect(readHour(reloaded)).toBeLessThan(shipRules.sailHour);
    expect(readShip(reloaded)).toBeNull();
    expect(requireQuay(reloaded).get(QuayTrait)?.lastDockedDay).toBe(breadDay);
}, 120_000);

it("files a full ship's crates and bonus in the night's report apart from the stall's sales, and docks no ship through two nights away but the morning's at seven", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, { day: breadDay, hour: 8 });
    give(yard, { [FarmItem.Bread]: 12 });
    await loadFromBag(yard);
    expect(readShip(yard)).toBeNull();

    const village = await walkRoad(
        scene,
        yard,
        onRoad(FarmMap.Harbour, FarmMap.Village),
    );
    const day = await sleepAtInn(village);
    expect(day).toMatchObject({
        sold: {},
        saleCoins: 0,
        shipped: { [FarmItem.Bread]: 12 },
        shipCoins: expectedCoins.loaves,
    });
    //  A second night on the village skips the next day's ship whole.
    expect(village.farm.world.get(FarmCalendarTrait)?.day).toBe(breadDay + 1);
    await sleepAtInn(village);
    expect(village.farm.world.get(FarmCalendarTrait)?.day).toBe(breadDay + 2);

    const back = await walkRoad(
        scene,
        village,
        onRoad(FarmMap.Village, FarmMap.Harbour),
    );
    expect(readHour(back)).toBeLessThan(shipRules.dockHour);
    expect(readShip(back)).toBeNull();
    expect(readCoins(back)).toBe(expectedCoins.loaves);
    //  Two game minutes short of the docking, in place of the wait from
    //  the wake.
    setTimeOfDay(requireAuthority(back.farm.world), shipRules.dockHour - 0.03);
    stepUntil(back.farm, () => readHour(back) >= shipRules.dockHour + 0.05, {
        maxSeconds: 120,
    });
    expect(readShip(back)).toMatchObject({
        order: readDayOrder(breadDay + 2, false).name,
        loaded: {},
    });
}, 300_000);

it("marks the berth at the first ship the player meets with its goods, before a waiting special request, until a crate is loaded, and then the board", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, { day: breadDay });
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, MomentsTrait, {
        due: [],
        done: guideMoments.filter(
            (moment) =>
                moment !== GuideMoment.Ship &&
                moment !== GuideMoment.SpecialRequest,
        ),
        crop: null,
    });
    //  The board's lesson waits beside the ship's, as on a first visit.
    const [board] = world.query(RequestBoardTrait);
    const slots = board?.get(RequestBoardTrait)?.slots ?? [];
    if (!board || !slots[0]) throw new Error("the harbour has no board");
    setTrait(authority, board, RequestBoardTrait, {
        slots: [
            { ...slots[0], request: harbourRequests[0].name },
            ...slots.slice(1),
        ],
    });
    setTrait(authority, yard.farm.world, GuideTrait, { step: GuideStep.Done });
    give(yard, { [FarmItem.Bread]: 1 });
    stepSeconds(yard.farm, 0.2);
    expect(findMarkingMoment(yard.farm.world)).toEqual({
        moment: GuideMoment.Ship,
        target: findBerth(yard),
    });

    await loadFromBag(yard);
    stepSeconds(yard.farm, 0.2);
    expect(yard.farm.world.get(MomentsTrait)?.done).toContain(GuideMoment.Ship);
    //  The board's lesson takes the marker back.
    expect(findMarkingMoment(yard.farm.world)?.moment).toBe(
        GuideMoment.SpecialRequest,
    );
}, 60_000);

it("reads a ship's passage from its record and the farm's hour: coming in, berthed, leaving and gone", () => {
    const { arriveHours, leaveHours } = shipRules;
    //  Docked at 100, the hour it came in from; cast off at 105, or not.
    const cases: [number | null, number, ShipPhase][] = [
        [null, 100, ShipPhase.Coming],
        [null, 100 + arriveHours / 2, ShipPhase.Coming],
        [null, 100 + arriveHours, ShipPhase.Berthed],
        [null, 111.9, ShipPhase.Berthed],
        [105, 105, ShipPhase.Leaving],
        [105, 105 + leaveHours / 2, ShipPhase.Leaving],
        [105, 105 + leaveHours, ShipPhase.Gone],
    ];
    for (const [sailedAtHours, now, phase] of cases)
        expect(
            readShipPhase({ dockedAtHours: 100, sailedAtHours }, now),
            `cast off at ${sailedAtHours}, read at ${now}`,
        ).toBe(phase);
});

it("takes no load while the ship comes in, and one once it is berthed", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, { day: breadDay, hour: 6.9 });
    expect(readQuayShip(yard)).toBeNull();
    setClock(yard, breadDay, shipRules.dockHour + 0.02);
    expect(readShip(yard)?.dockedAtHours).toBe(
        breadDay * 24 + shipRules.dockHour,
    );
    give(yard, { [FarmItem.Bread]: 2 });
    await loadFromBag(yard);
    expect(readShip(yard)?.loaded).toEqual({});
    //  The rule refuses it too, whatever presses: a script or a view.
    expect(
        runAuthoritativeSystemForTest(
            {
                world: yard.farm.world,
                step: (steps = 1) =>
                    stepSeconds(
                        yard.farm,
                        steps / readTickRate(yard.farm.world),
                    ),
            },
            (step) => loadShip(step, requireQuay(yard), yard.character),
        ),
    ).toBeNull();
    expect(readCoins(yard)).toBe(0);
    setClock(yard, breadDay, shipRules.dockHour + shipRules.arriveHours + 0.02);
    await loadFromBag(yard);
    expect(readShip(yard)?.loaded).toEqual({ [FarmItem.Bread]: 2 });
}, 60_000);

it("frees the berth from a sailing ship only once it has sailed clear, and then brings the day's ship in, or finds it berthed after a jump", async ({
    scene,
}) => {
    //  The first ship, opened at nine in the evening of day 3, sails at
    //  nine the next morning.
    const first = {
        order: readDayOrder(3, false).name,
        dockedAtHours: 3 * 24 + 21,
        sailsAtHours: 4 * 24 + 9,
        loaded: {},
        sailedAtHours: null,
    };
    const openFirst = async () => {
        const yard = await openBuiltQuay(scene, { day: 3, hour: 21 });
        setTrait(
            requireAuthority(yard.farm.world),
            requireQuay(yard),
            QuayTrait,
            {
                ship: first,
                lastDockedDay: 3,
            },
        );
        return yard;
    };
    const yard = await openFirst();
    setClock(yard, 4, 9.1);
    expect(readQuayShip(yard)).toMatchObject({
        order: first.order,
        sailedAtHours: first.sailsAtHours,
    });
    expect(readShip(yard)).toBeNull();
    give(yard, readDayOrder(4, false).items);
    await loadFromBag(yard);
    expect(readCoins(yard)).toBe(0);
    const clearAt = first.sailsAtHours + shipRules.leaveHours;
    setClock(yard, 4, 9 + shipRules.leaveHours + 0.05);
    const next = readShip(yard);
    expect(next).toMatchObject({
        order: readDayOrder(4, false).name,
        dockedAtHours: expect.closeTo(clearAt, 5),
    });
    expect(
        readShipPhase(
            next ?? expect.unreachable(),
            readFarmHours(yard.farm.world),
        ),
    ).toBe(ShipPhase.Coming);
    await yard.farm.unmount();

    //  A return at eleven finds the day's ship berthed since 09:12.
    const later = await openFirst();
    setClock(later, 4, 11);
    const found = readShip(later) ?? expect.unreachable("no ship at eleven");
    expect(found.dockedAtHours).toBeCloseTo(clearAt, 5);
    expect(readShipPhase(found, readFarmHours(later.farm.world))).toBe(
        ShipPhase.Berthed,
    );
}, 120_000);

it("keeps the ship's lesson waiting through a crate loaded while the guide's goal held the marker, and teaches it at the next ship it marks or the player tracks past", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, { day: breadDay });
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    setTrait(authority, world, MomentsTrait, {
        due: [],
        done: guideMoments.filter((moment) => moment !== GuideMoment.Ship),
        crop: null,
    });
    //  The guide still leads to the village's elder, a goal a walk away.
    setTrait(authority, world, GuideTrait, { step: GuideStep.MeetElder });
    stepSeconds(yard.farm, 0.2);
    expect(findMarkingMoment(world)?.moment).not.toBe(GuideMoment.Ship);
    give(yard, { [FarmItem.Bread]: 1 });
    await loadFromBag(yard);
    stepSeconds(yard.farm, 0.2);
    expect(world.get(MomentsTrait)?.done).not.toContain(GuideMoment.Ship);

    //  Once the goal is met, the berth takes the marker, and a crate ends
    //  the lesson.
    setTrait(authority, world, GuideTrait, { step: GuideStep.Done });
    stepSeconds(yard.farm, 0.2);
    expect(findMarkingMoment(world)?.moment).toBe(GuideMoment.Ship);
    give(yard, { [FarmItem.Bread]: 1 });
    await loadFromBag(yard);
    stepSeconds(yard.farm, 0.2);
    expect(world.get(MomentsTrait)?.done).toContain(GuideMoment.Ship);
}, 60_000);

//  The player's own ask holds the marker, so the docked ship counts
//  marked for it: a good the bag row tracks, or the Route tab's "Load the
//  first ship" pressed, which a full load sails off within its step.
it.for([
    ["a tracked good", false],
    ["a pressed Route step, with a full load", true],
] as const)(
    "ends the ship's lesson at a crate loaded while %s holds the marker",
    { timeout: 60_000 },
    async ([, isPressed], { scene }) => {
        const yard = await openBuiltQuay(scene, { day: breadDay });
        const { world } = yard.farm;
        const authority = requireAuthority(world);
        //  A press takes a step the chain has not passed.
        setTrait(authority, world, GuideTrait, {
            step: isPressed ? GuideStep.LoadShip : GuideStep.Done,
        });
        setTrait(authority, world, MomentsTrait, {
            due: [],
            done: guideMoments.filter((moment) => moment !== GuideMoment.Ship),
            crop: null,
        });
        if (isPressed)
            writeCommand(authority, yard.player, {
                command: farm.commands.trackStep,
                payload: { step: GuideStep.LoadShip },
            });
        else
            setTrait(authority, world, TrackedGoodTrait, {
                item: FarmItem.Wood,
                until: 99,
            });
        stepSeconds(yard.farm, 0.2);
        expect(isAskMarking(world)).toBe(true);
        if (isPressed)
            expect(world.get(TrackedStepTrait)?.end).toBe(GuideStep.LoadShip);
        give(
            yard,
            isPressed
                ? readDayOrder(breadDay, false).items
                : { [FarmItem.Bread]: 1 },
        );
        await loadFromBag(yard);
        stepSeconds(yard.farm, 0.2);
        if (isPressed) expect(readShip(yard)).toBeNull();
        expect(world.get(MomentsTrait)?.done).toContain(GuideMoment.Ship);
    },
);

it("ends the ship's lesson at a full load on the step after the berth first takes the marker", async ({
    scene,
}) => {
    //  Stood at the berth before the day's ship docks, so the berth's
    //  first marker lands within the steps the case watches.
    const yard = await openBuiltQuay(scene, { day: breadDay, hour: 6.9 });
    const { world } = yard.farm;
    const authority = requireAuthority(world);
    give(yard, readDayOrder(breadDay, false).items);
    await standAt(yard, harbourPlaces.berthSide);
    setTrait(authority, world, GuideTrait, { step: GuideStep.Done });
    setTrait(authority, world, MomentsTrait, {
        due: [],
        done: guideMoments.filter((moment) => moment !== GuideMoment.Ship),
        crop: null,
    });
    setTimeOfDay(authority, shipRules.dockHour);
    stepUntil(
        yard.farm,
        () => findMarkingMoment(world)?.moment === GuideMoment.Ship,
        { maxSeconds: 20 },
    );
    expect(world.get(MomentsTrait)?.isShipMarked).toBe(false);
    pressInteract(world, yard.character, findBerth(yard));
    stepSeconds(yard.farm, 0.2);
    expect(readShip(yard)).toBeNull();
    expect(world.get(MomentsTrait)?.done).toContain(GuideMoment.Ship);
}, 60_000);

it("reads the next ship's hour for the board: today's 07:00 before it, the moment the water clears after a ship sails past it, and tomorrow's once today's has docked", () => {
    const { dockHour, sailHour, leaveHours } = shipRules;
    const day = 4;
    const at = (hour: number) => day * 24 + hour;
    //  The first ship, opened the evening before, casts off at 09:00.
    const sailing = {
        order: readDayOrder(day - 1, false).name,
        dockedAtHours: at(-3),
        sailsAtHours: at(9),
        loaded: {},
        sailedAtHours: at(9),
    };
    const cases: [
        string,
        Parameters<typeof readNextDockHours>[0],
        number,
        number,
    ][] = [
        [
            "before 07:00",
            { ship: null, lastDockedDay: day - 1 },
            at(5),
            at(dockHour),
        ],
        [
            "the first ship sailing at 09:00",
            { ship: sailing, lastDockedDay: day - 1 },
            at(9.05),
            at(9 + leaveHours),
        ],
        [
            "today's ship docked",
            { ship: null, lastDockedDay: day },
            at(10),
            at(24 + dockHour),
        ],
        [
            "past the sail hour",
            { ship: null, lastDockedDay: day - 1 },
            at(sailHour + 1),
            at(24 + dockHour),
        ],
        [
            "a ship clearing the water after the sail hour",
            {
                ship: { ...sailing, sailedAtHours: at(sailHour - 0.1) },
                lastDockedDay: day - 1,
            },
            at(sailHour - 0.05),
            at(24 + dockHour),
        ],
    ];
    for (const [label, quay, now, next] of cases)
        expect(
            readNextDockHours(quay, { day, nowHours: now }),
            label,
        ).toBeCloseTo(next, 5);
});

it("keeps a full ship sailing out through a reload, pays nothing again, and docks the day's ship as the water clears", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, { day: 3, hour: 21 });
    //  The first ship, filled and cast off at 08:57, before its 09:00.
    const castOff = 4 * 24 + 8.95;
    const first = {
        order: readDayOrder(3, false).name,
        dockedAtHours: 3 * 24 + 21,
        sailsAtHours: 4 * 24 + 9,
        loaded: readDayOrder(3, false).items,
        sailedAtHours: castOff,
    };
    setTrait(requireAuthority(yard.farm.world), requireQuay(yard), QuayTrait, {
        ship: first,
        lastDockedDay: 3,
    });
    setClock(yard, 4, 9);
    const coins = readCoins(yard);
    const tally = yard.farm.world.get(DayTallyTrait);
    const record = readRecord(yard.session);
    await yard.farm.unmount();

    const next = await openSavedHarbour(scene, record);
    expect(readQuayShip(next)).toMatchObject({
        loaded: first.loaded,
        sailedAtHours: castOff,
    });
    expect(readCoins(next)).toBe(coins);
    expect(next.farm.world.get(DayTallyTrait)).toEqual(tally);
    setClock(next, 4, 8.95 + shipRules.leaveHours + 0.02);
    expect(readShip(next)).toMatchObject({
        order: readDayOrder(4, false).name,
        dockedAtHours: expect.closeTo(castOff + shipRules.leaveHours, 5),
    });
    expect(readCoins(next)).toBe(coins);
}, 120_000);

it("formats the board's hours as a clock's, on any day and across midnight", () => {
    const cases: [number, string][] = [
        [7, "7:00"],
        [4 * 24 + 7, "7:00"],
        [37 * 24 + 9.2, "9:12"],
        [4 * 24 + 7 + 59.75 / 60, "8:00"],
        [4 * 24 + 23 + 59.9 / 60, "0:00"],
    ];
    for (const [farmHours, clock] of cases)
        expect(formatHour(farmHours), `${farmHours}`).toBe(clock);
});

it("counts the ship on the plate as the ship's card does, loaded over asked, away from the berth, and leaves it to the card beside it", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, { day: breadDay });
    give(yard, { [FarmItem.Bread]: 2 });
    await loadFromBag(yard);
    //  At the berth the ship's card counts each crate, so the plate does
    //  not, whatever the bag holds.
    give(yard, { [FarmItem.Bread]: 3 });
    expect(readShipCrates(yard.farm.world)).toBeNull();

    await standAt(yard, harbourPlaces.quayGateSide);
    //  The day's ship asks 12 loaves, 2 of them loaded.
    expect(readShipCrates(yard.farm.world)).toEqual({
        name: "loaves",
        crates: [[FarmItem.Bread, 2, 12]],
    });
}, 60_000);

it("leaves the ship's numbers to its card on the best-paying order's plate at the berth, and counts loaded and the bag away from it", async ({
    scene,
}) => {
    const yard = await openBuiltQuay(scene, { day: breadDay });
    const { world } = yard.farm;
    give(yard, { [FarmItem.Bread]: 2 });
    await loadFromBag(yard);
    give(yard, { [FarmItem.Bread]: 3 });
    setTrait(requireAuthority(world), world, BestOrderTrait, {
        held: { kind: OrderKind.Ship, name: "loaves" },
    });
    //  What the plate draws: the words alone, with no number in them.
    const beside = readOrderParts(readShownOrder(world));
    expect(beside?.counts).toEqual([]);
    expect(beside?.pictures).toBeUndefined();
    expect(beside?.words.gain).not.toMatch(/\d/);

    //  Away from the card, what can be delivered now: loaded and the bag,
    //  and what loading still pays.
    await standAt(yard, harbourPlaces.quayGateSide);
    const away = readOrderParts(readShownOrder(world));
    expect(away?.counts).toMatchObject([{ label: "Bread", have: 5, need: 12 }]);
    expect(away?.words.gain).toMatch(/^\d+ coins/);
}, 60_000);
