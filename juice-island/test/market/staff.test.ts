import { expect, it } from "vitest";
import { Shopper } from "../../src/market/customers";
import { trees, type Source } from "../../src/market/goods";
import { compostAnchor } from "../../src/market/grove/anchors";
import {
    marketSites,
    marketSpots,
    type MarketSpot,
} from "../../src/market/layout";
import {
    MarketAction,
    MarketProduct,
    MarketSite,
    MarketStage,
    type Market,
    type MarketMove,
    type MarketPerson,
} from "../../src/market/market";
import { displays } from "../../src/market/MarketFloor";
import { productDisplays } from "../../src/market/products";
import { MarketSession } from "../../src/market/session";
import { openWalls, type Wall } from "../../src/market/shore";
import { Staff } from "../../src/market/staff";

const tick = 1 / 60;
const { Lime, Bottle, Pop, Orange } = MarketProduct;

function hire(change: Partial<Market>) {
    const session = new MarketSession();
    const staff = new Staff();
    const { market } = session;
    Object.assign(market, { started: true, slots: 5, ...change });
    const moves: MarketMove[] = [];
    function step() {
        session.seconds += tick;
        session.moves.length = 0;
        staff.advance(session, tick);
        moves.push(...session.moves);
    }
    return {
        session,
        staff,
        market,
        moves,
        step,
        wait(seconds: number) {
            for (let count = Math.round(seconds / tick); count > 0; count--)
                step();
        },
        /** Skip the walk in and stand the helper at a working point. */
        place(body: MarketPerson, [x, z]: MarketSpot) {
            Object.assign(body, { stage: MarketStage.Idle, x, z });
        },
        order(product: MarketProduct, wanted: number) {
            const { shoppers } = session.customers;
            const shopper = new Shopper(shoppers.length + 4, product, wanted);
            shoppers.push(shopper);
            return shopper.body;
        },
    };
}

/** Everyone hired, every plot planted, and the picker at a bare tree. */
function hireAll(change: Partial<Market> = {}) {
    const crew = hire({
        built: 15,
        orangeTrees: 3,
        secondRunner: true,
        ...change,
    });
    crew.place(crew.staff.picker, marketSites[trees[0].site]);
    return crew;
}

const fruitSites = trees.map(({ site }) => site);

it("walks both runners and the picker in from the ferry at three metres a second", () => {
    const { staff, step } = hire({
        built: 15,
        orangeTrees: 1,
        secondRunner: true,
    });
    const crew = [staff.runner, staff.secondRunner, staff.picker];
    expect(crew.map(({ number }) => number)).toEqual([1, 2, 3]);
    for (let count = 0; count < 8 * 60; count++) {
        const before = crew.map(({ x, z }) => [x, z]);
        step();
        crew.forEach(({ x, z }, index) => {
            const [lastX, lastZ] = before[index];
            // The first step moves over to the arrivals' side of the pier.
            if (lastZ === marketSpots.ferry[1]) return;
            expect(Math.hypot(x - lastX, z - lastZ)).toBeLessThan(0.0501);
        });
    }
    for (const body of crew) {
        expect(body.stage).toBe(MarketStage.Idle);
        expect(body.z).toBeGreaterThan(-1.16);
    }
});

it("walks a whole crew off the ferry one behind the other after a reload", () => {
    const { staff, step } = hire({
        built: 15,
        orangeTrees: 1,
        secondRunner: true,
    });
    const crew = [staff.runner, staff.secondRunner, staff.picker];
    const pairs = [
        [staff.runner, staff.secondRunner],
        [staff.secondRunner, staff.picker],
        [staff.runner, staff.picker],
    ];
    let gap = Infinity;
    for (let count = 0; count < 9 * 60; count++) {
        step();
        for (const [one, other] of pairs) {
            if (other.z === marketSpots.ferry[1]) continue;
            gap = Math.min(gap, Math.hypot(one.x - other.x, one.z - other.z));
        }
    }
    expect(crew.every(({ stage }) => stage === MarketStage.Idle)).toBe(true);
    expect(gap).toBeGreaterThan(0.6);
});

it("keeps everyone waiting on the ferry until their price is paid", () => {
    const { staff, wait } = hire({ built: 8, firstFruit: 4 });
    wait(3);
    for (const body of [staff.runner, staff.secondRunner, staff.picker])
        expect([body.x, body.z]).toEqual([...marketSpots.ferry]);
});

it.each([
    {
        name: "the dearest goods with no buyer waiting",
        stock: { firstFruit: 4, firstOrange: 4, spout: 2, frozenPops: 1 },
        orders: [],
        product: Pop,
        site: MarketSite.Freezer,
    },
    {
        name: "juice before raw fruit",
        stock: { firstFruit: 4, firstOrange: 4, spout: 2 },
        orders: [],
        product: Bottle,
        site: MarketSite.Press,
    },
    {
        name: "oranges before limes",
        stock: { firstFruit: 4, firstOrange: 2 },
        orders: [],
        product: Orange,
        site: MarketSite.OrangeTree,
    },
    {
        name: "the fuller of two lime trees",
        stock: { firstFruit: 1, secondFruit: 3 },
        orders: [],
        product: Lime,
        site: MarketSite.SecondTree,
    },
    {
        name: "the first tree when both are as full",
        stock: { firstFruit: 3, secondFruit: 3 },
        orders: [],
        product: Lime,
        site: MarketSite.Tree,
    },
    {
        name: "the oldest order",
        stock: { firstFruit: 3, spout: 2, frozenPops: 1 },
        orders: [Lime, Pop],
        product: Lime,
        site: MarketSite.Tree,
    },
    {
        name: "the next order while the oldest has no goods ripe",
        stock: { spout: 2, frozenPops: 1 },
        orders: [Lime, Bottle],
        product: Bottle,
        site: MarketSite.Press,
    },
])("sends a lone runner for $name", ({ stock, orders, product, site }) => {
    const { staff, moves, place, order, wait } = hire({
        built: 14,
        orangeTrees: 1,
        ...stock,
    });
    for (const wanted of orders) order(wanted, 2);
    place(staff.runner, marketSpots.shelf);
    wait(9);
    expect(moves[0]).toMatchObject({
        product,
        site,
        character: null,
        helper: 1,
    });
    expect(moves[0].tray).toBeFalsy();
    expect(moves[0].action).toBe(
        product === Lime || product === Orange
            ? MarketAction.Pick
            : MarketAction.Collect,
    );
});

it("brings three goods at a time and hands each over in 0.18 seconds", () => {
    const { staff, market, session, place, step } = hire({
        built: 9,
        firstFruit: 4,
    });
    place(staff.runner, marketSpots.tree);
    const at: number[] = [];
    for (let count = 0; count < 11 * 60; count++) {
        step();
        if (session.moves.length) at.push(session.seconds);
    }
    expect(at).toHaveLength(8);
    for (const index of [1, 2, 4, 5])
        expect(at[index] - at[index - 1]).toBeCloseTo(0.18, 1);
    expect([market.firstFruit, market.shelfFruit]).toEqual([0, 4]);
});

it("sends the second runner for the next order instead of the one already served", () => {
    const { staff, place, order, step } = hireAll({ firstTray: 4, spout: 2 });
    order(Lime, 2);
    order(Bottle, 1);
    place(staff.runner, marketSpots.shelf);
    place(staff.secondRunner, marketSpots.shelf);
    step();
    expect(staff.runner.product).toBe(Lime);
    expect(staff.secondRunner.product).toBe(Bottle);
});

it("splits one tray between two runners without sending either for nothing", () => {
    const { staff, market, place, wait, moves } = hireAll({
        firstTray: 4,
        capacity: 7,
    });
    place(staff.runner, marketSpots.shelf);
    place(staff.secondRunner, marketSpots.shelf);
    wait(3.2);
    expect([staff.runner.count, staff.secondRunner.count]).toEqual([3, 1]);
    expect(moves).toHaveLength(4);
    expect(new Set(moves.map(({ stockIndex }) => stockIndex)).size).toBe(4);
    wait(6);
    expect([market.firstTray, market.shelfFruit]).toEqual([0, 4]);
});

it("leaves the second runner at rest when the first already brings the last goods", () => {
    const { staff, place, step } = hireAll({ firstTray: 3 });
    place(staff.runner, marketSpots.shelf);
    place(staff.secondRunner, marketSpots.shelf);
    step();
    expect(staff.runner.stage).toBe(MarketStage.Fetch);
    expect(staff.secondRunner.stage).toBe(MarketStage.Idle);
});

it("brings only what the other runner's load leaves room for", () => {
    const { staff, market, place, step } = hireAll({
        firstTray: 3,
        secondTray: 3,
    });
    place(staff.runner, marketSpots.shelf);
    place(staff.secondRunner, marketSpots.shelf);
    let most = 0;
    for (let count = 0; count < 8 * 60; count++) {
        step();
        most = Math.max(most, staff.secondRunner.count);
    }
    expect(most).toBe(1);
    expect(market.shelfFruit).toBe(4);
});

it.each([0, 1])(
    "takes what a player leaves in the tray (%i) and stays free for other work",
    (left) => {
        const { staff, market, place, wait } = hireAll({ firstTray: 3 });
        place(staff.runner, marketSpots.shelf);
        wait(0.5);
        market.firstTray = left;
        wait(2.5);
        market.spout = 2;
        wait(12);
        expect([market.shelfFruit, market.shelfBottles]).toEqual([left, 2]);
        expect(staff.runner.count).toBe(0);
    },
);

it.each([
    { from: marketSpots.shelf, product: Lime },
    { from: marketSpots.orangeBin, product: Orange },
])(
    "works the nearest stocked tray first from the $product display",
    ({ from, product }) => {
        const { staff, place, step } = hireAll({
            secondTray: 2,
            firstOrangeTray: 2,
        });
        place(staff.runner, from);
        step();
        expect(staff.runner.product).toBe(product);
    },
);

it("walks a little further for a full load than for a single fruit", () => {
    const { staff, place, step } = hireAll({
        firstTray: 3,
        secondTray: 1,
    });
    place(staff.runner, marketSpots.shelf);
    step();
    expect(staff.runner.targetX).toBe(marketSpots.tree[0]);
});

it("leaves the crowns to the picker", () => {
    const { staff, moves, place, wait } = hireAll({
        firstFruit: 4,
        secondFruit: 4,
        firstOrange: 4,
        secondOrange: 4,
        thirdOrange: 4,
    });
    place(staff.runner, marketSpots.shelf);
    place(staff.secondRunner, marketSpots.orangeBin);
    wait(40);
    const picks = moves.filter(({ action }) => action === MarketAction.Pick);
    const byRunners = picks.filter(({ helper }) => helper !== 3);
    expect(byRunners.length).toBeGreaterThan(0);
    expect(byRunners.every(({ tray }) => tray)).toBe(true);
});

it("keeps the crowns in reach until a new picker has walked in", () => {
    const { staff, moves, place, wait } = hire({
        built: 15,
        orangeTrees: 1,
        firstFruit: 2,
    });
    place(staff.runner, marketSpots.tree);
    wait(1);
    expect(staff.picker.stage).toBe(MarketStage.Arrive);
    expect(moves.map(({ helper }) => helper)).toEqual([1, 1]);
});

it("leaves the branches to the picker even on the first trip after a restart", () => {
    const { staff, moves, step, wait } = hire({
        built: 15,
        firstFruit: 4,
        secondFruit: 4,
        orangeTrees: 1,
        secondRunner: true,
    });
    for (
        let count = 0;
        count < 8 * 60 && staff.picker.stage === MarketStage.Arrive;
        count++
    )
        step();
    expect(staff.picker.stage).toBe(MarketStage.Idle);
    moves.length = 0;
    wait(16);
    const picks = moves.filter(
        ({ action, helper }) => action === MarketAction.Pick && helper !== 3,
    );
    expect(new Set(picks.map((move) => move.helper))).toEqual(new Set([1, 2]));
    expect(picks.every((move) => move.tray)).toBe(true);
});
it("delivers fruit already held when the picker takes over without taking another", () => {
    const { staff, market, step, place, wait, moves } = hire({
        built: 14,
        firstFruit: 4,
        orangeTrees: 1,
    });
    place(staff.runner, marketSpots.tree);
    step();
    expect(staff.runner.count).toBe(1);
    market.built = 15;
    place(staff.picker, marketSpots.orangeTree);
    wait(3.5);
    expect(
        moves.filter((move) => move.helper === 1).map((move) => move.action),
    ).toEqual([MarketAction.Pick, MarketAction.Stock]);
    expect(market.shelfFruit).toBe(1);
});

it("returns a surplus load to its tray and holds the space until then", () => {
    const { staff, market, place, wait } = hireAll({
        firstTray: 3,
        firstFruit: 4,
    });
    place(staff.picker, marketSpots.thirdOrangeTree);
    place(staff.runner, marketSpots.tree);
    wait(0.6);
    expect(staff.runner.count).toBe(3);
    market.shelfFruit = 4;
    place(staff.picker, marketSpots.secondTree);
    expect(staff.readReserved("firstTray")).toBe(3);
    wait(16);
    // The picker found one free place beside the three on their way back.
    expect([market.firstTray, market.firstFruit]).toEqual([4, 3]);
    expect(staff.readReserved("firstTray")).toBe(0);
});

it("brings fruit down one at a time, straight from the crown to the tray", () => {
    const { staff, market, moves, place, step, wait } = hireAll({
        firstFruit: 3,
        firstTray: 1,
        built: 15,
    });
    Object.assign(staff.runner, { stage: MarketStage.Arrive });
    place(staff.picker, marketSpots.secondTree);
    for (let count = 0; count < 120 && !moves.length; count++) {
        step();
        expect(staff.picker.count).toBe(0);
    }
    wait(0.5);
    const picks = moves.filter(({ helper }) => helper === 3);
    expect(picks).toEqual(
        [0, 1, 2].map((index) =>
            expect.objectContaining({
                action: MarketAction.Pick,
                site: MarketSite.Tree,
                product: Lime,
                character: null,
                stockIndex: 2 - index,
                loadIndex: 1 + index,
            }),
        ),
    );
    expect([market.firstFruit, market.firstTray]).toEqual([0, 4]);
});

it("passes a ripe tree with a full tray for the nearest one with room", () => {
    const { staff, place, step, market } = hireAll({
        firstFruit: 4,
        firstTray: 4,
        secondFruit: 1,
        firstOrange: 4,
    });
    market.shelfFruit = 4;
    place(staff.picker, marketSpots.tree);
    step();
    expect(staff.picker.targetX).toBeLessThan(marketSpots.secondTree[0]);
    expect(staff.picker.product).toBe(Lime);
});

it("takes turns between two trees as far away as each other", () => {
    const { staff, market, place, wait } = hireAll();
    Object.assign(market, { shelfOranges: 4 });
    const visits: string[] = [];
    for (let turn = 0; turn < 4; turn++) {
        place(staff.picker, [
            // Where the picker stands to work this tree.
            marketSpots.secondOrangeTree[0] - 0.95,
            marketSpots.secondOrangeTree[1],
        ]);
        Object.assign(market, {
            firstOrange: 1,
            thirdOrange: 1,
            firstOrangeTray: 0,
            thirdOrangeTray: 0,
        });
        wait(1.4);
        visits.push(market.firstOrangeTray ? "first" : "third");
    }
    expect(new Set(visits).size).toBe(2);
    expect(visits[0]).not.toBe(visits[1]);
    expect(visits[1]).not.toBe(visits[2]);
});

// The fixtures a helper has to go around, as the room and the views place them.
const { pressBody, freezerBody } = marketSpots;
const fixtures: Wall[] = [
    ...displays.map(({ at: [x, , z], width, depth }): Wall => [
        x,
        z,
        width,
        depth,
    ]),
    ...openWalls,
    [compostAnchor[0], compostAnchor[2], 0.72, 0.72],
    [pressBody[0], pressBody[1], 2.66, 1.86],
    [freezerBody[0] - 0.12, freezerBody[1], 1.62, 3.76],
    ...fruitSites.map((site): Wall => [
        marketSites[site][0],
        marketSites[site][1] + 1.2,
        0.6,
        0.6,
    ]),
];
function readClearance({ x, z }: MarketPerson) {
    return Math.min(
        ...fixtures.map(([atX, atZ, width, depth]) =>
            Math.hypot(
                Math.max(0, Math.abs(x - atX) - width / 2),
                Math.max(0, Math.abs(z - atZ) - depth / 2),
            ),
        ),
    );
}

const sources: readonly Source[] = [
    "spout",
    "frozenPops",
    ...trees.map(({ tray }) => tray),
];
const displaySpots = Object.values(MarketProduct).map(
    (product) => marketSites[productDisplays[product].site],
);
const workingPoints: readonly MarketSpot[] = [
    ...displaySpots,
    marketSpots.spout,
    marketSpots.freezerOut,
    ...fruitSites.map((site) => marketSites[site]),
    [-13.8, -1.15],
];

it.each(
    (["runner", "secondRunner"] as const).flatMap((helper) =>
        sources.map((source) => ({ helper, source })),
    ),
)(
    "walks $helper from every working point through $source to its display clear of the fixtures",
    ({ helper, source }) => {
        const side = helper === "runner" ? 0 : 0.7;
        for (const [x, z] of workingPoints) {
            const { staff, market, place, step } = hireAll({ [source]: 1 });
            const body = staff[helper];
            const other = helper === "runner" ? "secondRunner" : "runner";
            place(body, [x + side, z]);
            let count = 0;
            let clearance = Infinity;
            do {
                staff[other].stage = MarketStage.Arrive;
                step();
                clearance = Math.min(clearance, readClearance(body));
                count++;
            } while (body.stage !== MarketStage.Idle && count < 60 * 60);
            expect(market[source]).toBe(0);
            // The longest trip crosses the island twice at three metres a second.
            expect(count * tick).toBeLessThan(22);
            expect(clearance, `from ${x}, ${z}`).toBeGreaterThan(0.29);
        }
    },
);

it.each(trees)("walks the picker to $fruit clear of the fixtures", (tree) => {
    for (const [x, z] of [
        [-11.7, -1.15] satisfies MarketSpot,
        ...fruitSites.map((site) => marketSites[site]),
    ]) {
        const { staff, market, place, step } = hireAll({ [tree.fruit]: 1 });
        staff.runner.stage = staff.secondRunner.stage = MarketStage.Arrive;
        place(staff.picker, [x - 0.7, z]);
        let clearance = Infinity;
        for (let count = 0; count < 12 * 60 && market[tree.fruit]; count++) {
            step();
            clearance = Math.min(clearance, readClearance(staff.picker));
        }
        expect(market[tree.fruit]).toBe(0);
        expect(clearance, `from ${x}, ${z}`).toBeGreaterThan(0.29);
    }
});

it("never loses, copies or overfills goods while players take from the same trays", () => {
    const { staff, market, wait } = hireAll();
    const stocks = Object.values(productDisplays).map(({ stock }) => stock);
    const crowns = trees.map(({ fruit }) => fruit);
    let grown = 0;
    let taken = 0;
    for (let round = 0; round < 600; round++) {
        const crown = crowns[round % crowns.length];
        if (market[crown] < 4) {
            market[crown]++;
            grown++;
        }
        const from = [...sources, ...crowns, ...stocks][(round * 7) % 16];
        if (market[from]) {
            market[from]--;
            taken++;
        }
        wait(0.4);
        const held = [...sources, ...crowns, ...stocks].reduce(
            (sum, key) => sum + market[key],
            staff.runner.count + staff.secondRunner.count,
        );
        expect(held).toBe(grown - taken);
        for (const key of [...sources, ...stocks])
            expect(market[key]).toBeLessThanOrEqual(4);
        expect(staff.picker.count).toBe(0);
    }
    expect(taken).toBeGreaterThan(100);
});
