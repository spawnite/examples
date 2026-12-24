import { Vector3 } from "three";
import { expect, it } from "vitest";
import { marketSites } from "../../../src/market/layout";
import {
    MarketAction,
    MarketProduct,
    MarketRole,
    MarketSite,
    MarketStage,
    type MarketMove,
    type MarketPerson,
} from "../../../src/market/market";
import { displaySlot } from "../../../src/market/stand/anchors";
import { createProps } from "../../../src/market/stand/props";
import {
    drawFrame,
    readAside,
    type Visit,
} from "../../../src/market/stand/standFrame";
import { createTransfers } from "../../../src/market/stand/transfers";
import { arrive, shopper } from "./arrive";

function standAt(site: MarketSite, person: Partial<MarketPerson>) {
    const [x, z] = marketSites[site];
    return { ...shopper, x, z, targetX: x, targetZ: z, ...person };
}
function crewFrame(...visits: Visit[]) {
    return {
        market: {
            built: 6,
            capacity: 4,
            displayLevel: 1,
            shelfFruit: 0,
            shelfBottles: 0,
            shelfPops: 0,
            shelfOranges: 0,
            tillCoins: 0,
            packingRemainingSeconds: 1.5,
            sales: 1,
            cashierLevel: 1,
            packingAtSeconds: 0,
        },
        transfers: createTransfers(),
        props: createProps(),
        visits,
        deltaSeconds: 1 / 60,
        nowSeconds: 1,
        unixSeconds: 100,
        reduced: false,
    };
}
const delivery: MarketMove & { tick: number } = {
    tick: 1,
    action: MarketAction.Stock,
    site: MarketSite.OrangeBin,
    product: MarketProduct.Orange,
    character: null,
    helper: 1,
    count: 1,
    coins: 0,
    loadIndex: 0,
    stockIndex: 0,
};
const pickerAtTree = standAt(MarketSite.OrangeTree, {
    kind: MarketRole.Picker,
    number: 3,
    stage: MarketStage.Fetch,
    product: MarketProduct.Orange,
});

it("reaches the picker's hands up to each fruit and lowers them after", async () => {
    const visit = await arrive(pickerAtTree);
    const frame = crewFrame(visit);
    const hands: number[] = [];
    const step = (until: number, reduced = false) => {
        for (; frame.nowSeconds < until; frame.nowSeconds += 1 / 60)
            drawFrame({ ...frame, reduced });
        return visit.rig.handsAt.y;
    };
    try {
        const resting = step(1.5);
        frame.transfers.move(
            {
                ...delivery,
                action: MarketAction.Pick,
                site: MarketSite.OrangeTree,
                helper: 3,
            },
            frame.nowSeconds,
        );
        hands.push(step(1.6), step(1.8));
        expect(Math.min(...hands)).toBeGreaterThan(resting + 0.45);
        expect(step(3)).toBeCloseTo(resting, 1);
        // The grove draws the picked fruit, so the picker holds no goods.
        expect(frame.props.bags.count + frame.props.oranges.count).toBe(0);
        expect(frame.props.visor.count).toBe(0);
    } finally {
        visit.rig.dispose();
        frame.props.dispose();
    }
});

it("keeps the picker's arms down with reduced motion", async () => {
    const visit = await arrive(pickerAtTree);
    const frame = { ...crewFrame(visit), reduced: true };
    try {
        drawFrame(frame);
        const resting = visit.rig.handsAt.y;
        frame.transfers.move(
            { ...delivery, action: MarketAction.Pick, helper: 3 },
            1,
        );
        drawFrame({ ...frame, nowSeconds: 1.1 });
        expect(visit.rig.handsAt.y).toBeCloseTo(resting, 1);
    } finally {
        visit.rig.dispose();
        frame.props.dispose();
    }
});

it("turns each runner to their own goods and leaves the other's hands alone", async () => {
    const stocking = { kind: MarketRole.Runner, stage: MarketStage.Stock };
    const visits = await Promise.all([
        arrive(standAt(MarketSite.OrangeBin, { ...stocking, number: 1 })),
        arrive(standAt(MarketSite.Rack, { ...stocking, number: 2 })),
    ]);
    const frame = crewFrame(...visits);
    const { transfers, props } = frame;
    const facing = new Vector3();
    try {
        drawFrame(frame);
        transfers.move({ ...delivery, stockIndex: 3 }, 1);
        for (let tick = 0; tick < 9; tick++)
            drawFrame({ ...frame, nowSeconds: 1 + tick / 60 });
        const [first, second] = visits.map(({ rig }) => rig);
        const [x, , z] = displaySlot({
            product: MarketProduct.Orange,
            index: 3,
            capacity: 4,
        });
        first.body.getWorldDirection(facing);
        const aim = new Vector3(x, 0, z).sub(first.body.position).setY(0);
        expect(facing.angleTo(aim)).toBeLessThan(0.45);
        // One orange leaves the first runner's hands. The second gives none.
        expect(props.oranges.count).toBe(1);
        const flightX = props.oranges.instanceMatrix.getComponent(0, 12);
        expect(Math.abs(flightX - first.body.position.x)).toBeLessThan(1.6);
        expect(second.body.rotation.x).toBe(0);
        expect(first.body.rotation.x).toBeGreaterThan(0.05);
    } finally {
        for (const { rig } of visits) rig.dispose();
        props.dispose();
    }
});

it("walks two helpers past each other instead of through", () => {
    const walker = (number: number, x: number, targetX: number) => ({
        person: {
            ...shopper,
            kind: MarketRole.Runner,
            number,
            x,
            z: 0,
            targetX,
            targetZ: 0,
        },
    });
    const gap = (first: Walker, second: Walker) => {
        const pair = [first, second];
        const [, left] = readAside(first.person, pair);
        const [, right] = readAside(second.person, pair);
        return Math.abs(left - right);
    };
    type Walker = ReturnType<typeof walker>;
    // Head on, each steps to their own right.
    expect(gap(walker(1, -0.2, 5), walker(2, 0.2, -5))).toBeGreaterThan(0.7);
    // The same way at the same pace, they part to both sides.
    expect(gap(walker(1, 0, 5), walker(2, 0.1, 5))).toBeGreaterThan(0.7);
    // Out of reach, and beside a shopper, nobody leaves their line.
    expect(gap(walker(1, 0, 5), walker(2, 2, -5))).toBe(0);
    const alone = walker(1, 0, 5);
    expect(readAside(alone.person, [alone, { person: shopper }])).toEqual([
        0, 0,
    ]);
});

it("squashes a delivered orange as it lands, then rests it", () => {
    const frame = crewFrame();
    const { props, market, transfers } = frame;
    const height = () => props.oranges.instanceMatrix.getComponent(0, 5);
    try {
        market.shelfOranges = 1;
        transfers.move(delivery, 1);
        drawFrame({ ...frame, nowSeconds: 1.1 });
        expect(props.oranges.count).toBe(0);
        drawFrame({ ...frame, nowSeconds: 1.29 });
        const squashed = height();
        drawFrame({ ...frame, nowSeconds: 2 });
        const rested = height();
        expect(squashed).toBeLessThan(rested * 0.9);
        drawFrame({ ...frame, nowSeconds: 1.29, reduced: true });
        expect(height()).toBeCloseTo(rested);
    } finally {
        props.dispose();
    }
});

it("carries two oranges from the bin to the bag and wraps them at the till", async () => {
    const buyer = standAt(MarketSite.OrangeBin, {
        product: MarketProduct.Orange,
        z: marketSites[MarketSite.OrangeBin][1] - 2.8,
        targetZ: marketSites[MarketSite.OrangeBin][1] - 2.8,
    });
    const visit = await arrive(buyer);
    const frame = crewFrame(visit);
    const { props, market } = frame;
    const at = (index: number, axis: number) =>
        props.oranges.instanceMatrix.getComponent(index, 12 + axis);
    try {
        market.shelfOranges = 2;
        drawFrame(frame);
        expect(props.oranges.count).toBe(2);
        expect(props.limes.count + props.bottles.count).toBe(0);
        const [slotX, slotY] = [at(1, 0), at(1, 1)];
        market.shelfOranges = 1;
        visit.person = { ...buyer, count: 1 };
        drawFrame({ ...frame, nowSeconds: 1.01 });
        drawFrame({ ...frame, nowSeconds: 1.02 });
        expect(props.oranges.count).toBe(2);
        expect(at(1, 0)).toBeCloseTo(slotX, 0);
        expect(at(1, 1)).toBeGreaterThan(slotY);
        market.shelfOranges = 0;
        visit.person = {
            ...buyer,
            count: 2,
            stage: MarketStage.Queue,
            isFirst: true,
            x: -10,
            z: -5.55,
            targetX: -10,
            targetZ: -5.55,
        };
        market.packingAtSeconds = 101.5;
        drawFrame({ ...frame, nowSeconds: 3, unixSeconds: 100.45 });
        expect(props.oranges.count).toBe(2);
        drawFrame({ ...frame, nowSeconds: 4, unixSeconds: 101.42 });
        expect(props.covers.count).toBe(1);
        expect(props.oranges.count).toBe(0);
    } finally {
        visit.rig.dispose();
        props.dispose();
    }
});
