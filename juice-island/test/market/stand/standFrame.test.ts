import { Color, Matrix4, Vector3 } from "three";
import { it, expect } from "vitest";
import {
    MarketProduct,
    MarketAction,
    MarketSite,
    MarketRole,
    MarketStage,
} from "../../../src/market/market";
import { createProps } from "../../../src/market/stand/props";
import { createTransfers } from "../../../src/market/stand/transfers";
import {
    createStallGrowth,
    growthSeconds,
} from "../../../src/market/grove/growth";
import { drawFrame, createVisit } from "../../../src/market/stand/standFrame";
import { folk } from "../../../src/market/stand/folk";
import { arrive, shopper } from "./arrive";

it("keeps the shopper in the room's lane when passing another shopper on the jetty", async () => {
    const person = { ...shopper, stage: MarketStage.Arrive, x: -13.44, z: -10 };
    const { rig } = await arrive(person);
    rig.update({
        person,
        deltaSeconds: 1 / 60,
        reduced: true,
        active: false,
        reach: 0,
        cheer: 0,
    });
    const x = rig.body.position.x;
    rig.dispose();
    expect(x).toBeCloseTo(person.x);
});

it.each([
    { product: MarketProduct.Lime, x: -10.94, z: -5.55, facing: Math.PI / 2 },
    { product: MarketProduct.Bottle, x: -9.06, z: -5.55, facing: -Math.PI / 2 },
    { product: MarketProduct.Lime, x: -12.48, z: -5.21, facing: Math.PI },
    { product: MarketProduct.Bottle, x: -7.52, z: -4.81, facing: Math.PI },
    { product: MarketProduct.Lime, x: -10, z: -5.55, facing: 0 },
])(
    "faces the next turn in line or the packer at ($x, $z)",
    async ({ x, z, product, facing }) => {
        const person = {
            ...shopper,
            stage: MarketStage.Queue,
            count: 2,
            x,
            z,
            product,
            targetX: x,
            targetZ: z,
            isFirst: x === -10,
        };
        const { rig } = await arrive(person);
        rig.update({
            person,
            deltaSeconds: 1 / 60,
            reduced: true,
            active: false,
            reach: 0,
            cheer: 0,
        });
        const actual = rig.body.rotation.y;
        rig.dispose();
        expect(Math.cos(actual - facing)).toBeCloseTo(1);
    },
);

it("draws a partial bag, packs it at checkout and sends it back to the ferry", async () => {
    const visit = await arrive(shopper);
    const props = createProps();
    const market = {
        built: 2,
        tillCoins: 0,
        shelfFruit: 2,
        shelfBottles: 0,
        shelfPops: 0,
        shelfOranges: 0,
        packingAtSeconds: 0,
        packingRemainingSeconds: 1.5,
        sales: 1,
        cashierLevel: 1,
        capacity: 4,
        displayLevel: 1,
    };
    const frame = {
        market,
        props,
        visits: [visit],
        transfers: createTransfers(),
        deltaSeconds: 0.05,
        reduced: false,
        nowSeconds: 1,
        unixSeconds: 100,
    };
    drawFrame(frame);
    expect(props.limes.count).toBe(2);
    expect(props.bags.count).toBe(0);
    market.shelfFruit = 1;
    visit.person = { ...shopper, count: 1 };
    drawFrame({ ...frame, nowSeconds: 1.1 });
    expect(props.bags.count).toBe(1);
    expect(props.limes.count).toBe(2);
    market.shelfFruit = 0;
    visit.person = {
        ...shopper,
        count: 2,
        stage: MarketStage.Queue,
        isFirst: true,
        x: -10,
        z: -5.55,
        targetX: -10,
        targetZ: -5.55,
    };
    market.packingAtSeconds = 101.5;
    drawFrame({ ...frame, nowSeconds: 2 });
    expect(props.covers.count).toBe(0);
    drawFrame({ ...frame, nowSeconds: 3.4, unixSeconds: 101.4 });
    expect(props.covers.count).toBe(1);
    expect(props.limes.count).toBe(0);
    visit.person = {
        ...visit.person,
        stage: MarketStage.Leave,
        targetX: -14.2,
        targetZ: -13.5,
    };
    market.packingAtSeconds = 0;
    market.tillCoins = 6;
    drawFrame({ ...frame, nowSeconds: 3.6 });
    expect(props.covers.count).toBe(1);
    expect(props.coins.count).toBeGreaterThan(0);
    market.tillCoins = 0;
    drawFrame({ ...frame, nowSeconds: 4 });
    expect(props.coins.count).toBe(0);
    expect(props.shadows.count).toBe(4);
    visit.rig.dispose();
    props.dispose();
});

it("draws a visor and only the runner's real load beside a bottle preview", async () => {
    const visits = await Promise.all([
        arrive({
            ...shopper,
            kind: MarketRole.Cashier,
            stage: MarketStage.Idle,
            x: -10,
            z: -3.6,
            targetX: -10,
            targetZ: -3.6,
        }),
        arrive({
            ...shopper,
            kind: MarketRole.Runner,
            stage: MarketStage.Stock,
            count: 1,
            product: MarketProduct.Bottle,
            targetX: -8.3,
            targetZ: -0.5,
        }),
        arrive({
            ...shopper,
            wanted: 1,
            product: MarketProduct.Bottle,
            x: -8.3,
            z: -2.4,
        }),
    ]);
    const props = createProps();
    const market = {
        built: 9,
        tillCoins: 0,
        shelfFruit: 0,
        shelfBottles: 0,
        shelfPops: 0,
        shelfOranges: 0,
        packingAtSeconds: 0,
        packingRemainingSeconds: 1.5,
        sales: 1,
        cashierLevel: 1,
        capacity: 4,
        displayLevel: 1,
    };
    drawFrame({
        market,
        props,
        visits,
        transfers: createTransfers(),
        deltaSeconds: 0.05,
        reduced: false,
        nowSeconds: 1,
        unixSeconds: 100,
    });
    expect(props.visor.count).toBe(2);
    const cashierCap = new Color();
    const runnerCap = new Color();
    props.visor.getColorAt(0, cashierCap);
    props.visor.getColorAt(1, runnerCap);
    expect(runnerCap.g).toBeGreaterThan(cashierCap.g);
    expect(props.shadows.count).toBe(9);
    expect(props.bottles.count).toBe(1);
    expect(props.bags.count).toBe(1);
    for (const visit of visits) visit.rig.dispose();
    props.dispose();
});

it("plants each running foot on the boardwalk instead of sliding forward", async () => {
    const person = {
        ...shopper,
        stage: MarketStage.Arrive,
        x: -14.2,
        z: -13.5,
        targetX: -14.2,
        targetZ: -4.1,
    };
    const { rig } = await arrive(person);
    const foot = rig.body.getObjectByName("FootL")!;
    const at = new Vector3();
    let first = NaN;
    let contacts = 0;
    let slide = 0;
    for (let frame = 0; frame < 120; frame++) {
        person.z += 3.5 / 60;
        rig.update({
            person,
            active: false,
            deltaSeconds: 1 / 60,
            reduced: false,
            reach: 0,
            cheer: 0,
        });
        foot.getWorldPosition(at);
        if (frame < 20 || at.y - rig.body.position.y > 0.03) {
            first = NaN;
            continue;
        }
        if (Number.isNaN(first)) {
            first = at.z;
            contacts++;
        }
        slide = Math.max(slide, Math.abs(at.z - first));
    }
    rig.dispose();
    expect(contacts).toBeGreaterThan(1);
    expect(slide).toBeLessThan(0.05);
});

it("grounds each purchased fixture using the existing contact shadow batch", () => {
    const props = createProps();
    const frame = {
        market: {
            built: 0,
            tillCoins: 0,
            shelfFruit: 0,
            shelfBottles: 0,
            shelfPops: 0,
            shelfOranges: 0,
            packingAtSeconds: 0,
            packingRemainingSeconds: 1.5,
            sales: 1,
            cashierLevel: 1,
            capacity: 4,
            displayLevel: 1,
        },
        props,
        visits: [],
        transfers: createTransfers(),
        deltaSeconds: 0.05,
        reduced: true,
        nowSeconds: 1,
        unixSeconds: 100,
    };
    drawFrame(frame);
    expect(props.shadows.count).toBe(0);
    frame.market.built = 2;
    drawFrame(frame);
    expect(props.shadows.count).toBe(2);
    frame.market.built = 6;
    drawFrame(frame);
    expect(props.shadows.count).toBe(3);
    frame.market.built = 11;
    drawFrame(frame);
    expect(props.shadows.count).toBe(4);
    // One bought while watching shades the ground as it rises.
    const live = {
        ...frame,
        reduced: false,
        readGrowth: createStallGrowth(),
        market: { ...frame.market, built: 6 },
    };
    const readShade = () => {
        const matrix = new Matrix4();
        props.shadows.getMatrixAt(props.shadows.count - 1, matrix);
        return matrix.getMaxScaleOnAxis();
    };
    drawFrame(live);
    expect(props.shadows.count).toBe(3);
    const full = readShade();
    live.market.built = 11;
    drawFrame({ ...live, nowSeconds: 2 });
    drawFrame({ ...live, nowSeconds: 2.3 });
    expect(props.shadows.count).toBe(3);
    drawFrame({ ...live, nowSeconds: 2.8 });
    expect(props.shadows.count).toBe(4);
    expect(readShade()).toBeLessThan(full * 0.6);
    drawFrame({ ...live, nowSeconds: 2 + growthSeconds });
    expect(readShade()).toBeCloseTo(full);
    props.dispose();
});

it.each([MarketRole.Cashier, MarketRole.Runner, MarketRole.Shopper])(
    "brings each %s onto the ferry deck smoothly without replay on reconnect",
    async (kind) => {
        const person = {
            ...shopper,
            kind,
            x: -14.2,
            z: -13.5,
            targetX: -14.2,
            targetZ: -4.1,
            stage: MarketStage.Arrive,
        };
        const { rig } = await arrive(person);
        const step = (reduced = false) =>
            rig.update({
                person,
                active: false,
                deltaSeconds: 1 / 60,
                reduced,
                reach: 0,
                cheer: 0,
            });
        step();
        const start = rig.body.scale.y;
        person.z += 0.5;
        step();
        const boarding = rig.body.scale.y;
        step(true);
        const still = rig.body.scale.y;
        person.z += 1.5;
        step();
        const walking = rig.body.scale.y;
        rig.dispose();
        expect(start).toBeLessThan(0.1);
        expect(boarding).toBeGreaterThan(start);
        expect(boarding).toBeLessThan(walking);
        expect(still).toBe(folk.body);
        expect(walking).toBe(folk.body);
    },
);

it.each([MarketRole.Cashier, MarketRole.Runner])(
    "acknowledges a new %s once on reaching the job",
    async (kind) => {
        const person = { ...shopper, kind, stage: MarketStage.Arrive };
        const { rig } = await arrive(person);
        const step = () =>
            rig.update({
                person,
                active: false,
                deltaSeconds: 1 / 60,
                reduced: false,
                reach: 0,
                cheer: 0,
            });
        step();
        person.stage = MarketStage.Idle;
        const settled = (await arrive(person)).rig;
        const start = rig.body.position.y;
        for (let index = 0; index < 9; index++) step();
        const salute = rig.body.position.y;
        for (let index = 0; index < 30; index++) step();
        settled.update({
            person,
            active: false,
            deltaSeconds: 0.15,
            reduced: false,
            reach: 0,
            cheer: 0,
        });
        expect(salute).toBeGreaterThan(start + 0.1);
        expect(rig.body.position.y).toBeCloseTo(start);
        expect(settled.body.position.y).toBeCloseTo(start);
        settled.dispose();
        rig.dispose();
    },
);

const buyer = {
    ...shopper,
    count: 2,
    stage: MarketStage.Queue,
    isFirst: true,
    x: -10,
    z: -5.55,
    targetX: -10,
    targetZ: -5.55,
};
function checkoutFrame(...visits: ReturnType<typeof createVisit>[]) {
    return {
        market: {
            sales: 1,
            built: 5,
            capacity: 4,
            displayLevel: 1,
            shelfFruit: 0,
            shelfBottles: 0,
            shelfPops: 0,
            shelfOranges: 0,
            tillCoins: 0,
            packingRemainingSeconds: 1.5,
            cashierLevel: 1,
            packingAtSeconds: visits.length ? 101.5 : 0,
        },
        transfers: createTransfers(),
        props: createProps(),
        visits,
        deltaSeconds: 0.05,
        nowSeconds: 1,
        unixSeconds: 100,
        reduced: false,
    };
}

it("lifts the full bag above the counter on the way to the wrapping spot", async () => {
    const visit = await arrive(buyer);
    const frame = checkoutFrame(visit);
    const { props } = frame;
    const height = (unixSeconds: number) => {
        drawFrame({ ...frame, unixSeconds });
        return props.bags.instanceMatrix.getComponent(0, 13);
    };
    const lifted = height(100.18);
    const onCounter = height(100.48);
    expect(props.limes.count).toBe(2);
    expect(lifted).toBeGreaterThan(onCounter + 0.12);
    frame.reduced = true;
    expect(height(100.18)).toBeLessThan(lifted);
    visit.rig.dispose();
    props.dispose();
});

it("lays the first six coins side by side in two rows before the player sweeps them", () => {
    const frame = checkoutFrame();
    const { props } = frame;
    frame.market.tillCoins = 6;
    drawFrame(frame);
    const stacks = new Map<number, Set<number>>();
    for (let index = 0; index < props.coins.count; index++) {
        const x = props.coins.instanceMatrix.getComponent(index, 12);
        const row = stacks.get(x) ?? new Set<number>();
        row.add(props.coins.instanceMatrix.getComponent(index, 14));
        stacks.set(x, row);
    }
    expect([...stacks.values()].map((row) => row.size)).toEqual([2, 2, 2]);
    frame.market.tillCoins = 0;
    drawFrame(frame);
    expect(props.coins.count).toBe(0);
    props.dispose();
});

it("grounds people with a contact shadow that fades before its outer edge", () => {
    const props = createProps();
    try {
        const { geometry } = props.shadows;
        const colour = geometry.getAttribute("color");
        const position = geometry.getAttribute("position");
        expect(colour?.itemSize).toBe(4);
        let inner = 0,
            outer = 0;
        for (let index = 0; index < position.count; index++) {
            const across = Math.abs(position.getX(index));
            if (across > 0.52) {
                expect(colour.getW(index)).toBeLessThan(0.08);
                outer++;
            }
            if (across < 0.1 && Math.abs(position.getZ(index)) < 0.1) {
                expect(colour.getW(index)).toBeGreaterThan(0.9);
                inner++;
            }
        }
        expect(inner).toBeGreaterThan(0);
        expect(outer).toBeGreaterThan(0);
    } finally {
        props.dispose();
    }
});
it("sets the two limes into the parcel in turn and pauses between them", async () => {
    const visit = await arrive(buyer);
    const frame = checkoutFrame(visit);
    frame.unixSeconds = 100.45;
    const { props } = frame;
    const height = (slot: number) =>
        props.limes.instanceMatrix.getComponent(slot, 13);
    try {
        drawFrame(frame);
        expect(height(0)).toBeGreaterThan(height(1) + 0.21);
        frame.market.packingAtSeconds = 0;
        frame.market.packingRemainingSeconds = 1.05;
        const paused = height(0);
        drawFrame({ ...frame, unixSeconds: 110 });
        expect(height(0)).toBeCloseTo(paused);
        frame.market.packingAtSeconds = 111.5;
        drawFrame({ ...frame, unixSeconds: 110.79 });
        expect(height(1)).toBeGreaterThan(height(0) + 0.21);
        drawFrame({ ...frame, unixSeconds: 111.42 });
        expect(props.covers.count).toBe(1);
        expect(props.limes.count).toBe(0);
    } finally {
        visit.rig.dispose();
        props.dispose();
    }
});

it("brings the cashier's hands to the parcel without hiding it behind the cap", async () => {
    const clerk = await arrive({
        ...shopper,
        kind: MarketRole.Cashier,
        stage: MarketStage.Idle,
        x: -10,
        z: -3.6,
        targetX: -10,
        targetZ: -3.6,
    });
    const customer = await arrive(buyer);
    const frame = checkoutFrame(clerk, customer);
    frame.unixSeconds = 100.6;
    const { props } = frame;
    try {
        for (let index = 0; index < 10; index++) drawFrame(frame);
        const x = props.bags.instanceMatrix.getComponent(0, 12);
        const z = props.bags.instanceMatrix.getComponent(0, 14);
        const hands = clerk.rig.handsAt;
        expect(Math.abs(clerk.rig.headAt.x - x)).toBeGreaterThan(0.42);
        expect(Math.hypot(hands.x - x, hands.z - z)).toBeLessThan(0.5);
    } finally {
        clerk.rig.dispose();
        customer.rig.dispose();
        props.dispose();
    }
});

it.each([6, 12, 24])(
    "shows each of the %i paid coins before a simultaneous sweep",
    (coins) => {
        const frame = checkoutFrame();
        frame.nowSeconds = 1.12;
        const { props } = frame;
        const sale = {
            tick: 3,
            action: MarketAction.Sell,
            site: MarketSite.Till,
            count: 2,
            coins,
            product: MarketProduct.Bottle,
            character: null,
            loadIndex: 0,
            stockIndex: 0,
        };
        try {
            frame.transfers.move(sale, 1);
            frame.transfers.move({ ...sale, action: MarketAction.Sweep }, 1);
            drawFrame(frame);
            expect(props.coins.count).toBe(coins);
            const flying = props.coins.instanceMatrix.getComponent(0, 13);
            drawFrame({ ...frame, nowSeconds: 1.4 });
            expect(props.coins.count).toBe(coins);
            expect(props.coins.instanceMatrix.getComponent(0, 13)).toBeLessThan(
                flying - 0.12,
            );
            drawFrame({ ...frame, nowSeconds: 1.52 });
            expect(props.coins.count).toBe(0);
            frame.market.tillCoins = coins;
            drawFrame({ ...frame, nowSeconds: 2, reduced: true });
            expect(props.coins.count).toBe(coins);
        } finally {
            props.dispose();
        }
    },
);

it("walks the cashier to the packing side without a hop across the counter", async () => {
    const person = {
        ...shopper,
        kind: MarketRole.Cashier,
        stage: MarketStage.Arrive,
        x: -11.5,
        z: -3.78,
        targetX: -10,
        targetZ: -3.6,
    };
    const { rig } = await arrive(person);
    const { position } = rig.body;
    let step = 0;
    try {
        for (let frame = 0; frame < 45; frame++) {
            const remaining = Math.max(0, 1 - frame / 30);
            person.x = -10 - remaining * 1.5;
            person.z = -3.6 - remaining * 0.18;
            if (!remaining) person.stage = MarketStage.Idle;
            const lastX = position.x;
            rig.update({
                person,
                active: false,
                deltaSeconds: 1 / 60,
                reduced: false,
                reach: 0,
                cheer: 0,
            });
            step = Math.max(step, Math.abs(position.x - lastX));
        }
        expect(step).toBeLessThan(0.1);
        expect(position.x).toBeGreaterThan(-9.5);
    } finally {
        rig.dispose();
    }
});

const popBuyer = {
    ...shopper,
    product: MarketProduct.Pop,
    x: -21,
    z: -4.3,
    targetX: -21,
    targetZ: -4.3,
};

it("hands two pops from the snow to the shopper and wraps them at the till", async () => {
    const visit = await arrive(popBuyer);
    const frame = checkoutFrame(visit);
    const { props, market } = frame;
    const at = (index: number, axis: number) =>
        props.pops.instanceMatrix.getComponent(index, 12 + axis);
    try {
        market.built = 12;
        market.shelfPops = 2;
        market.packingAtSeconds = 0;
        drawFrame(frame);
        expect(props.pops.count).toBe(2);
        expect(props.limes.count + props.bottles.count).toBe(0);
        const [slotX, slotY] = [at(1, 0), at(1, 1)];
        market.shelfPops = 1;
        visit.person = { ...popBuyer, count: 1 };
        drawFrame({ ...frame, nowSeconds: 1.01 });
        drawFrame({ ...frame, nowSeconds: 1.02 });
        // The taken pop starts at its own place and rises out of the snow.
        expect(props.pops.count).toBe(2);
        expect(at(1, 0)).toBeCloseTo(slotX, 0);
        expect(at(1, 1)).toBeGreaterThan(slotY);
        market.shelfPops = 0;
        visit.person = { ...buyer, product: MarketProduct.Pop };
        market.packingAtSeconds = 101.5;
        drawFrame({ ...frame, nowSeconds: 3, unixSeconds: 100.45 });
        expect(props.pops.count).toBe(2);
        expect(at(0, 1)).toBeGreaterThan(at(1, 1) + 0.21);
        drawFrame({ ...frame, nowSeconds: 4, unixSeconds: 101.42 });
        expect(props.covers.count).toBe(1);
        expect(props.pops.count).toBe(0);
    } finally {
        visit.rig.dispose();
        props.dispose();
    }
});

it("faces a waiting shopper toward the case holding their product", async () => {
    const { rig } = await arrive(popBuyer);
    try {
        rig.update({
            person: popBuyer,
            deltaSeconds: 1 / 60,
            reduced: true,
            active: false,
            reach: 0,
            cheer: 0,
        });
        expect(Math.cos(rig.body.rotation.y)).toBeCloseTo(1);
    } finally {
        rig.dispose();
    }
});

it("keeps each stocked pop's broad face toward the market camera", () => {
    const frame = checkoutFrame();
    const { props, market } = frame;
    try {
        market.built = 12;
        market.shelfPops = 4;
        drawFrame(frame);
        const matrix = new Matrix4();
        for (let index = 0; index < 4; index++) {
            props.pops.getMatrixAt(index, matrix);
            expect(matrix.elements[10]).toBeGreaterThan(0.95);
        }
    } finally {
        props.dispose();
    }
});

it("shows a carried pop's broad face as its shopper walks across the view", async () => {
    const person = {
        ...popBuyer,
        stage: MarketStage.Queue,
        count: 1,
        targetX: -14,
    };
    const visit = await arrive(person);
    const frame = checkoutFrame(visit);
    const { props, market } = frame;
    const matrix = new Matrix4();
    const facing = (batch: typeof props.pops) => {
        batch.getMatrixAt(0, matrix);
        const [x, y, z] = matrix.elements.slice(8, 11);
        return z / Math.hypot(x, y, z);
    };
    try {
        market.built = 12;
        market.packingAtSeconds = 0;
        for (let step = 1; step < 20; step++) {
            visit.person = { ...person, x: person.x + step * 0.15 };
            drawFrame({ ...frame, nowSeconds: 1 + step * 0.05 });
        }
        // The bag has turned east with its shopper while the pop faces south.
        expect(facing(props.bags)).toBeLessThan(0.5);
        expect(facing(props.pops)).toBeGreaterThan(0.95);
    } finally {
        visit.rig.dispose();
        props.dispose();
    }
});

it("presses a delivered pop into the snow with one burst of frost", () => {
    const frame = checkoutFrame();
    const { props, market, transfers } = frame;
    const height = () => props.pops.instanceMatrix.getComponent(0, 13);
    try {
        market.built = 12;
        market.shelfPops = 1;
        const drop = {
            tick: 1,
            action: MarketAction.Stock,
            site: MarketSite.PopCase,
            product: MarketProduct.Pop,
            character: null,
            count: 1,
            coins: 0,
            loadIndex: 0,
            stockIndex: 0,
        };
        transfers.move(drop, 1);
        drawFrame({ ...frame, nowSeconds: 1.1 });
        expect(props.pops.count).toBe(0);
        drawFrame({ ...frame, nowSeconds: 1.37 });
        expect(props.pops.count).toBe(1);
        const pressed = height();
        const burst = props.flakes.count;
        drawFrame({ ...frame, nowSeconds: 2.5 });
        expect(height()).toBeGreaterThan(pressed + 0.02);
        expect(props.flakes.count).toBeLessThan(burst);
        drawFrame({ ...frame, nowSeconds: 1.37, reduced: true });
        expect(props.flakes.count).toBe(0);
    } finally {
        props.dispose();
    }
});

it("draws a full crew's market inside each batch", async () => {
    const visits = await Promise.all(
        Array.from({ length: 12 }, () =>
            arrive({ ...popBuyer, count: 4, wanted: 4 }),
        ),
    );
    visits.push(
        await arrive({
            ...popBuyer,
            kind: MarketRole.Runner,
            number: 1,
            count: 3,
        }),
        await arrive({
            ...popBuyer,
            kind: MarketRole.Runner,
            number: 2,
            count: 3,
        }),
        await arrive({ ...popBuyer, kind: MarketRole.Picker, number: 3 }),
        await arrive({ ...popBuyer, kind: MarketRole.Cashier }),
    );
    const frame = checkoutFrame(...visits);
    const { props, market, transfers } = frame;
    try {
        Object.assign(market, { built: 15, capacity: 10, displayLevel: 4 });
        market.shelfFruit = market.shelfBottles = market.shelfPops = 14;
        market.shelfOranges = 14;
        for (let stockIndex = 0; stockIndex < 14; stockIndex++)
            transfers.move(
                {
                    tick: 1,
                    action: MarketAction.Stock,
                    site: MarketSite.PopCase,
                    product: MarketProduct.Pop,
                    character: null,
                    count: 1,
                    coins: 0,
                    loadIndex: 0,
                    stockIndex,
                },
                0.9,
            );
        for (const nowSeconds of [1, 1.2]) drawFrame({ ...frame, nowSeconds });
        for (const mesh of [
            props.pops,
            props.oranges,
            props.shadows,
            props.bags,
            props.visor,
            props.flakes,
        ])
            expect(mesh.count).toBeLessThanOrEqual(mesh.instanceMatrix.count);
    } finally {
        for (const { rig } of visits) rig.dispose();
        props.dispose();
    }
});
