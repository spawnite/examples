// @vitest-environment node
import { expect, it } from "vitest";
import {
    readTrait,
    readUnixSeconds,
    findController,
    hashNumbers,
    requireAuthority,
    writeCommand,
    setTrait,
    type Entity,
} from "@spawnite/engine/core";
import { addCargo, readCargo, removeCargo } from "@spawnite/engine/carrying";
import { OrderTrait } from "@spawnite/engine/orders";
import { dropPlayer, setUnixSeconds } from "@spawnite/engine/testing";
import {
    CounterTrait,
    TreasuryTrait,
    findPressPart,
    SpoutTrait,
} from "../../src/juice/stations";
import { citrusTwist, limeJuice, orangeJuice } from "../../src/juice/cargo";
import { findTreasury } from "../../src/juice/treasury";
import {
    boatRows,
    BoatState,
    BoatTrait,
    findBoat,
    offerBonus,
} from "../../src/dock/boat";
import { readBottleBook } from "../../src/juice/bottleBook";
import { readContributions } from "../../src/records/islandRecord";
import { OrderRefusal } from "../../src/workers/workers";
import { readSpoutStand } from "../../src/workers/workplaces";
import { OrderKind } from "../../src/workers/helpers";
import {
    listTargetIslanders,
    readMostTapIslanders,
    TapKind,
} from "../../src/controls/tap";
import {
    counterSpot,
    plateau,
    tastingStandSpot,
    type Spot,
} from "../../src/land/layout";
import {
    calculateTip,
    checkAtStand,
    drawAsk,
    findStand,
    isStandOpen,
    restSeconds,
    RushSize,
    RushTrait,
    rushTerms,
    setOffGapSeconds,
    StandTrait,
    standWorkers,
    walkInSeconds,
    walkOffSeconds,
    type Rush,
    tastingStand,
} from "../../src/juice/stand";
import {
    checkpoint,
    join,
    openIsland,
    renderIsland,
    standAt,
    step,
    stepRendered,
    wait,
    type World,
    play,
    sendOrder,
    spawnWorker,
} from "../island";

//  The tasting stand with no room: a press of its bell starts a rush sized
//  by the players on the island, customers set off into its places and
//  wait, a bottle walked in serves the one asking for it at the island's
//  price and the run's tip, and a miss ends the tips and takes nothing.

const [standX, , standZ] = tastingStandSpot;
/** Beside the cart, within its reach. */
const atCart: Spot = [standX - 1.4, plateau, standZ];
/** Far from the cart, out of its reach. */
const away: Spot = [standX - 8, plateau, standZ];

const limeRow = boatRows.findIndex((row) => row.juice === limeJuice);
const orangeRow = boatRows.findIndex((row) => row.juice === orangeJuice);

/** Sails the opening's two boats, which opens the stand. */
function sailOpening(world: World) {
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        sailed: 2,
        arrivesAtSeconds: 2_000_000,
    });
    step(world);
}

/** Empties press `press`'s spout and fills it with a bottle of each
 *  row's juice, which the stand's customers ask for. */
function stockSpout(world: World, press: number, rows: number[]) {
    const spout = findPressPart(world, { part: "spout", press })!;
    const writer = requireAuthority(world);
    const held = readCargo(spout).length;
    if (held > 0) removeCargo(writer, spout, { count: held });
    addCargo(
        writer,
        spout,
        rows.map((row) => ({ cargo: boatRows[row].juice })),
    );
}

/** The island with its stand open, a lime and an orange in the first
 *  spout, and `players` on it, the first beside the cart. */
async function openStand(players = 1) {
    const island = await openIsland(null, 1_000_000);
    sailOpening(island.world);
    stockSpout(island.world, 0, [limeRow, orangeRow]);
    const joined = Array.from({ length: players }, (_, index) => {
        const seat = join(island.world, { name: ["Ada", "Ben", "Cy"][index] });
        standAt(seat.character, index === 0 ? atCart : away);
        return seat;
    });
    step(island.world);
    return {
        island,
        world: island.world,
        players: joined.map(({ player }) => player),
        characters: joined.map(({ character }) => character),
    };
}

const readRush = (world: World) => readTrait(findStand(world)!, RushTrait)!;
const readStand = (world: World) => readTrait(findStand(world)!, StandTrait)!;
const readCoins = (world: World) =>
    readTrait(findTreasury(world)!, TreasuryTrait)!.coins;

/** `character`'s player taps the bell in the stand's bubble. */
async function ring(world: World, character: Entity) {
    await renderIsland(world);
    writeCommand(requireAuthority(world), findController(world, character)!, {
        command: tastingStand.commands.ringBell,
        payload: {},
    });
    step(world);
}

/** The juices the rush's waiting customers ask for, by place. */
function readAsks(rush: Rush) {
    return rush.customers
        .filter((customer) => customer.leftAtSeconds === null)
        .map(({ place, ask }) => ({ place, ask }));
}

/** Gives `character` a bottle of each row's juice, in order. */
function give(world: World, character: Entity, rows: number[]) {
    addCargo(
        requireAuthority(world),
        character,
        rows.map((row) => ({ cargo: boatRows[row].juice })),
    );
}

/** Walks `character` to the cart once its station has rendered, and back
 *  out of its reach two seconds on. */
async function serve(world: World, character: Entity) {
    await stepRendered(world);
    standAt(character, atCart);
    step(world, 120);
    standAt(character, away);
    step(world);
}

it("stands only once the second boat sails, and rings for nobody before", async () => {
    const island = await openIsland(null, 1_000_000);
    const { character } = join(island.world);
    standAt(character, atCart);
    step(island.world);
    expect(isStandOpen(island.world)).toBe(false);
    await ring(island.world, character);
    expect(readRush(island.world).rush).toBe(0);

    sailOpening(island.world);
    expect(isStandOpen(island.world)).toBe(true);
    await ring(island.world, character);
    expect(readRush(island.world)).toMatchObject({
        rush: 1,
        size: RushSize.Solo,
    });
});

it("runs a crew rush for two players: three places, nine customers, set off three seconds apart", async () => {
    const { world, characters } = await openStand(2);
    //  A bottle for each place, whichever juice each draws.
    stockSpout(world, 0, [
        limeRow,
        orangeRow,
        limeRow,
        orangeRow,
        limeRow,
        orangeRow,
    ]);
    await ring(world, characters[0]);
    const terms = rushTerms[RushSize.Crew];
    expect(readRush(world)).toMatchObject({ size: RushSize.Crew, setOff: 1 });

    wait(world, setOffGapSeconds);
    wait(world, setOffGapSeconds);
    wait(world, setOffGapSeconds);
    const rush = readRush(world);
    expect(rush.setOff).toBe(terms.places.length);
    expect(rush.customers.map(({ place }) => place)).toEqual(terms.places);
    expect(
        rush.customers.map(
            ({ id, ask }) => ask === drawAsk([limeRow, orangeRow], id),
        ),
    ).toEqual([true, true, true]);
});

it("sets no customer off while every spout is empty, and the next once one holds a bottle", async () => {
    const { world, characters } = await openStand();
    stockSpout(world, 0, []);
    await ring(world, characters[0]);
    wait(world, setOffGapSeconds);
    expect(readRush(world)).toMatchObject({ rush: 1, setOff: 0 });

    stockSpout(world, 0, [limeRow]);
    step(world);
    expect(readRush(world).customers.map(({ ask }) => ask)).toEqual([limeRow]);
});

it("serves each waiting customer the bottle it asks for, at the island's price and the run's tip, into the treasury", async () => {
    const { world, characters } = await openStand();
    const [ada] = characters;
    await ring(world, ada);
    wait(world, setOffGapSeconds);
    wait(world, walkInSeconds);
    const asks = readAsks(readRush(world)).map(({ ask }) => ask);
    expect(asks).toHaveLength(2);

    standAt(ada, away);
    step(world);
    const before = readCoins(world);
    give(world, ada, asks);
    await serve(world, ada);

    const prices = asks.map((row) => boatRows[row].bottlePrice);
    const tips = prices.map((price, index) => calculateTip(price, index + 1));
    expect(readCargo(ada)).toEqual([]);
    expect(readCoins(world) - before).toBe(
        prices[0] + prices[1] + tips[0] + tips[1],
    );
    expect(readRush(world)).toMatchObject({ run: 2, served: 2 });
    expect(readContributions(world)[0]).toMatchObject({ bottles: 2 });
    expect(readBottleBook(world)!.filled.length).toBeGreaterThan(0);
});

it("tips on the juice's base price, as a full boat's bonus counts, so a dressed bottle raises its price and not its tip", async () => {
    const { world, characters } = await openStand();
    const [ada] = characters;
    await ring(world, ada);
    wait(world, setOffGapSeconds);
    wait(world, walkInSeconds);
    const asks = readAsks(readRush(world)).map(({ ask }) => ask);

    standAt(ada, away);
    step(world);
    const before = readCoins(world);
    addCargo(
        requireAuthority(world),
        ada,
        asks.map((row) => ({
            cargo: boatRows[row].juice,
            data: { labelled: true, premium: true },
        })),
    );
    await serve(world, ada);

    const bases = asks.map((row) => boatRows[row].bottlePrice);
    expect(readCoins(world) - before).toBe(
        bases[0] +
            2 +
            calculateTip(bases[0], 1) +
            (bases[1] + 2 + calculateTip(bases[1], 2)),
    );
});

it("pays a perfect crew rush less over the counter, a bottle, than a full boat's bonus, for every juice", () => {
    const { customers } = rushTerms[RushSize.Crew];
    for (const { bottlePrice } of boatRows) {
        let tips = 0;
        for (let run = 1; run <= customers; run++)
            tips += calculateTip(bottlePrice, run);
        expect(tips / customers).toBeLessThan(offerBonus * bottlePrice);
    }
});

it("serves the customers from a spout by a worker a tap on the stand sends", async () => {
    const { world, characters, players } = await openStand();
    const [ada] = characters;
    await ring(world, ada);
    wait(world, setOffGapSeconds);
    wait(world, walkInSeconds);
    const asks = readAsks(readRush(world)).map(({ ask }) => ask);
    standAt(ada, away);
    const worker = spawnWorker(world, 0, away);
    stockSpout(world, 0, asks);
    await stepRendered(world);

    expect(sendOrder(world, players[0], OrderKind.Serve)).toEqual({
        accepted: true,
    });
    standAt(worker, readSpoutStand(0));
    play(world, 2);
    standAt(worker, atCart);
    play(world, 2);

    expect(readCargo(worker)).toEqual([]);
    expect(readRush(world)).toMatchObject({ run: 2, served: 2 });
    expect(readContributions(world)[0]).toMatchObject({
        name: "Ada",
        bottles: 2,
    });
});

it("sends two workers to the stand, whichever spout their bottles come from, and a third is on the way", async () => {
    const { world, players, characters } = await openStand();
    const [ada] = characters;
    await ring(world, ada);
    wait(world, setOffGapSeconds);
    wait(world, walkInSeconds);
    const asks = readAsks(readRush(world)).map(({ ask }) => ask);
    standAt(ada, away);
    const worker = spawnWorker(world, 0, away);
    const second = spawnWorker(world, 1, away);
    const third = spawnWorker(world, 2, away);
    const bottles = asks.map((row) => ({ cargo: boatRows[row].juice }));
    stockSpout(world, 0, asks);
    await stepRendered(world);
    expect(sendOrder(world, players[0], OrderKind.Serve)).toEqual({
        accepted: true,
    });
    standAt(worker, readSpoutStand(0));
    play(world, 2);
    expect(readCargo(worker)).toHaveLength(bottles.length);
    addCargo(
        requireAuthority(world),
        findPressPart(world, { part: "spout", press: 1 })!,
        bottles,
    );
    await stepRendered(world);

    const stand = { kind: TapKind.Stand, index: 0 };
    expect(listTargetIslanders(world, stand).length).toBeLessThan(
        readMostTapIslanders(TapKind.Stand),
    );
    expect(sendOrder(world, players[0], OrderKind.Serve)).toEqual({
        accepted: true,
    });
    expect(listTargetIslanders(world, stand)).toHaveLength(
        readMostTapIslanders(TapKind.Stand),
    );
    const working = [second, third].filter((each) => each.has(OrderTrait));
    expect(working).toHaveLength(1);
    expect(sendOrder(world, players[0], OrderKind.Serve)).toEqual({
        accepted: false,
        reason: OrderRefusal.OnTheWay,
    });
    expect(
        [worker, second, third].filter((each) => each.has(OrderTrait)),
    ).toHaveLength(standWorkers);
});

it("serves a customer from the edge of the cart's reach on the counter's side, and sells nothing at the counter", async () => {
    const { world, characters } = await openStand();
    const [ada] = characters;
    await ring(world, ada);
    wait(world, setOffGapSeconds);
    wait(world, walkInSeconds);
    const [ask] = readAsks(readRush(world)).map(({ ask }) => ask);
    standAt(ada, away);
    step(world);
    give(world, ada, [ask]);
    await stepRendered(world);

    //  The cart's reach, 2 m, toward the counter.
    const [counterX, , counterZ] = counterSpot;
    const length = Math.hypot(counterX - standX, counterZ - standZ);
    standAt(ada, [
        standX + ((counterX - standX) / length) * 2,
        plateau,
        standZ + ((counterZ - standZ) / length) * 2,
    ]);
    step(world, 120);

    expect(readCargo(ada)).toEqual([]);
    expect(readRush(world).served).toBe(1);
    expect(world.queryFirst(CounterTrait)!.get(CounterTrait)!.sold).toBe(0);
});

it("tips a run's step of the price for each customer in a row, up to four, rounded up", () => {
    expect([1, 2, 3, 4, 5].map((run) => calculateTip(6, run))).toEqual([
        1, 2, 3, 4, 4,
    ]);
    expect([1, 2, 3, 4].map((run) => calculateTip(9, run))).toEqual([
        2, 3, 5, 6,
    ]);
    expect(calculateTip(10, 2)).toBe(3);
});

it("asks for the juices the spouts hold now, a customer a bottle", async () => {
    const { world, characters } = await openStand(2);
    stockSpout(world, 0, [orangeRow, orangeRow]);
    step(world);
    await ring(world, characters[0]);
    wait(world, setOffGapSeconds);
    wait(world, setOffGapSeconds);
    //  Two oranges, so the third place waits in the hut.
    expect(readRush(world).customers.map(({ ask }) => ask)).toEqual([
        orangeRow,
        orangeRow,
    ]);

    stockSpout(world, 0, [orangeRow, orangeRow, limeRow]);
    step(world);
    expect(readRush(world).customers.map(({ ask }) => ask)).toEqual([
        orangeRow,
        orangeRow,
        limeRow,
    ]);
});

it("sets no customer off on a spout a worker walks to for the counter", async () => {
    const { world, characters, players } = await openStand();
    const [ada] = characters;
    stockSpout(world, 0, [limeRow]);
    standAt(ada, away);
    spawnWorker(world, 0, away);
    await stepRendered(world);
    expect(sendOrder(world, players[0], OrderKind.Carry)).toEqual({
        accepted: true,
    });
    standAt(ada, atCart);
    await ring(world, ada);
    wait(world, setOffGapSeconds);

    expect(readRush(world)).toMatchObject({ rush: 1, setOff: 0 });
});

it("sets no customer off on a spout a loader walks to after the one its order named ran dry", async () => {
    const { world, characters, players } = await openStand();
    const [ada] = characters;
    setTrait(requireAuthority(world), findBoat(world)!, BoatTrait, {
        state: BoatState.Moored,
        asks: [4, 0, 0, 0],
        loaded: [0, 0, 0, 0],
        waitLeftSeconds: 300,
    });
    stockSpout(world, 0, [limeRow]);
    stockSpout(world, 1, []);
    standAt(ada, away);
    const worker = spawnWorker(world, 0, away);
    await stepRendered(world);
    expect(sendOrder(world, players[0], OrderKind.Load)).toEqual({
        accepted: true,
    });

    stockSpout(world, 0, []);
    stockSpout(world, 1, [limeRow]);
    step(world);
    const fetched = readTrait(worker, OrderTrait)?.stageStation;
    expect(fetched && readTrait(fetched, SpoutTrait)?.press).toBe(1);
    standAt(ada, atCart);
    await ring(world, ada);
    wait(world, setOffGapSeconds);

    expect(readRush(world)).toMatchObject({ rush: 1, setOff: 0 });
});

it("sets no customer off on a bottle a worker carries past the customers waiting", async () => {
    const { world, characters, players } = await openStand(2);
    const [ada] = characters;
    stockSpout(world, 0, [limeRow, limeRow]);
    await ring(world, ada);
    wait(world, setOffGapSeconds);
    wait(world, walkInSeconds);
    standAt(ada, away);
    const worker = spawnWorker(world, 0, away);
    await stepRendered(world);
    expect(sendOrder(world, players[0], OrderKind.Serve)).toEqual({
        accepted: true,
    });
    standAt(worker, readSpoutStand(0));
    play(world, 2);
    //  A lime past the two waiting, which the counter may take.
    give(world, worker, [limeRow]);
    wait(world, setOffGapSeconds);

    expect(readRush(world).customers).toHaveLength(2);
});

it("counts the bottles a worker walks to the stand, so the customers they serve keep theirs", async () => {
    const { world, characters, players } = await openStand(2);
    const [ada] = characters;
    stockSpout(world, 0, [limeRow, limeRow]);
    await ring(world, ada);
    wait(world, setOffGapSeconds);
    wait(world, walkInSeconds);
    expect(readRush(world).customers).toHaveLength(2);
    standAt(ada, away);
    const worker = spawnWorker(world, 0, away);
    await stepRendered(world);
    expect(sendOrder(world, players[0], OrderKind.Serve)).toEqual({
        accepted: true,
    });
    standAt(worker, readSpoutStand(0));
    play(world, 2);
    expect(readCargo(worker)).toHaveLength(2);

    //  The spout is empty and the worker holds the two waiting limes.
    stockSpout(world, 0, [limeRow]);
    wait(world, setOffGapSeconds);
    expect(readRush(world).customers).toHaveLength(3);
});

it("draws each ask evenly from the juices made", () => {
    const rows = [limeRow, orangeRow, 4];
    const counts = new Map<number, number>();
    for (let id = 0; id < 300; id++) {
        const ask = drawAsk(rows, id);
        counts.set(ask, (counts.get(ask) ?? 0) + 1);
    }
    for (const row of rows) expect(counts.get(row)).toBeGreaterThan(80);
});

it("draws each ask from the engine's hashNumbers of the customer's id, alike on a second island", async () => {
    const rows = [limeRow, orangeRow, 4];
    for (let id = 0; id < 40; id++)
        expect(drawAsk(rows, id)).toBe(
            rows[Math.floor(hashNumbers(id) * rows.length)],
        );

    const rushes = [];
    for (const _ of [0, 1]) {
        const { world, characters } = await openStand(2);
        stockSpout(world, 0, [limeRow, orangeRow, limeRow, orangeRow]);
        await ring(world, characters[0]);
        for (const _ of [0, 1, 2]) wait(world, setOffGapSeconds);
        rushes.push(readRush(world).customers);
    }
    expect(rushes[0]).toHaveLength(3);
    expect(rushes[1]).toEqual(rushes[0]);
});

it("leaves a bottle nobody asks for, and a golden one, in the player's arms", async () => {
    const { world, characters } = await openStand();
    const [ada] = characters;
    await ring(world, ada);
    wait(world, setOffGapSeconds);
    wait(world, walkInSeconds);
    const asks = readAsks(readRush(world)).map(({ ask }) => ask);
    //  The island knows no blend, so no customer asks for Citrus Twist.
    const unasked = boatRows.findIndex((row) => row.juice === citrusTwist);
    expect(asks).not.toContain(unasked);

    standAt(ada, away);
    step(world);
    addCargo(requireAuthority(world), ada, [
        { cargo: boatRows[asks[0]].juice, data: { golden: true } },
    ]);
    give(world, ada, [unasked]);
    await serve(world, ada);

    expect(readCargo(ada)).toEqual([
        { cargo: boatRows[asks[0]].juice.name, data: { golden: true } },
        { cargo: citrusTwist.name },
    ]);
    expect(readRush(world).served).toBe(0);
});

it("serves nobody whose patience ran out on the tick it runs out, before the rush sends it off", async () => {
    const { world, characters } = await openStand();
    const [ada] = characters;
    await ring(world, ada);
    wait(world, walkInSeconds);
    const [customer] = readRush(world).customers;
    const stand = findStand(world)!;
    //  Past its patience by a tenth of a second, with no step between: a
    //  transfer that lands this tick runs before the rush sends it off.
    setUnixSeconds(
        world,
        customer.setOffAtSeconds +
            walkInSeconds +
            rushTerms[RushSize.Solo].patienceSeconds +
            0.1,
    );
    expect(
        checkAtStand({
            world,
            from: ada,
            to: stand,
            carrier: ada,
            station: stand,
            item: { cargo: boatRows[customer.ask].juice.name },
            accepted: [],
        }),
    ).toMatchObject({ detail: "Nobody at the stand asks for that." });
});

it("tips nobody on the tick another customer's patience runs out", async () => {
    const { world, characters } = await openStand();
    const [ada] = characters;
    await ring(world, ada);
    wait(world, setOffGapSeconds);
    wait(world, walkInSeconds);
    const [first, second] = readRush(world).customers;
    standAt(ada, away);
    step(world);
    give(world, ada, [second.ask]);
    await stepRendered(world);
    const before = readCoins(world);
    //  The first customer's patience ran out a tenth of a second ago, the
    //  second's has three seconds left, and no step has run between: the
    //  bottle lands on the tick the rush would end the tips.
    setUnixSeconds(
        world,
        first.setOffAtSeconds +
            walkInSeconds +
            rushTerms[RushSize.Solo].patienceSeconds +
            0.1,
    );
    standAt(ada, atCart);
    step(world);

    expect(readRush(world).served).toBe(1);
    expect(readCoins(world) - before).toBe(boatRows[second.ask].bottlePrice);
});

it("ends the tips at a miss and takes nothing: later customers buy at the island's price", async () => {
    const { world, characters } = await openStand();
    const [ada] = characters;
    await ring(world, ada);
    wait(world, setOffGapSeconds);
    wait(world, walkInSeconds);
    standAt(ada, away);
    const before = readCoins(world);
    wait(world, rushTerms[RushSize.Solo].patienceSeconds + 1);

    expect(readCoins(world)).toBe(before);
    expect(readRush(world).isTipping).toBe(false);
    expect(
        readRush(world).customers.filter(
            ({ leftAtSeconds }) => leftAtSeconds !== null,
        ),
    ).toHaveLength(2);

    wait(world, setOffGapSeconds);
    wait(world, walkInSeconds);
    const [next] = readAsks(readRush(world));
    give(world, ada, [next.ask]);
    await serve(world, ada);
    expect(readCoins(world) - before).toBe(boatRows[next.ask].bottlePrice);
});

it("ends once every customer has come and gone, rests the stand, then rings again", async () => {
    const { world, characters } = await openStand();
    const [ada] = characters;
    await ring(world, ada);
    standAt(ada, away);
    const { customers, patienceSeconds } = rushTerms[RushSize.Solo];
    for (let wave = 0; wave < customers; wave++)
        wait(world, setOffGapSeconds + walkInSeconds + patienceSeconds);
    wait(world, walkOffSeconds);

    expect(readRush(world)).toMatchObject({ rush: 0, setOff: customers });
    expect(readRush(world).customers).toEqual([]);
    const { readyAtSeconds } = readStand(world);
    expect(readStand(world)).toMatchObject({ rushes: 1, bestRun: 0 });

    standAt(ada, atCart);
    await ring(world, ada);
    expect(readRush(world).rush).toBe(0);
    expect(readyAtSeconds - readUnixSeconds(world)).toBeGreaterThan(
        restSeconds - walkOffSeconds - 1,
    );
    wait(world, readyAtSeconds - readUnixSeconds(world) + 1);
    await ring(world, ada);
    expect(readRush(world).rush).toBe(2);
});

it("ends at once, missing nobody, when the last player leaves", async () => {
    const { world, players, characters } = await openStand();
    await ring(world, characters[0]);
    wait(world, setOffGapSeconds);
    dropPlayer(world, players[0]);
    step(world);

    expect(readRush(world).rush).toBe(0);
    expect(readRush(world).isTipping).toBe(true);
});

it("ends at once when the last player leaves before a spout fills", async () => {
    const { world, players, characters } = await openStand();
    stockSpout(world, 0, []);
    await ring(world, characters[0]);
    wait(world, setOffGapSeconds);
    dropPlayer(world, players[0]);
    step(world);

    expect(readRush(world)).toMatchObject({ rush: 0, setOff: 0 });
});

it("keeps the stand's record across a restart and ends the rush that ran", async () => {
    const { island, world, characters } = await openStand();
    await ring(world, characters[0]);
    wait(world, setOffGapSeconds);
    const saved = checkpoint(island);

    const { world: reopened } = await openIsland(saved, 1_000_100);
    expect(readStand(reopened)).toMatchObject({ rushes: 1 });
    expect(readRush(reopened)).toMatchObject({ rush: 0, customers: [] });
});
