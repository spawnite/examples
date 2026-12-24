import { it, expect } from "vitest";
import {
    MarketProduct,
    MarketRole,
    MarketStage,
    type MarketPerson,
} from "../../../src/market/market";
import { MarketSession, createCarrier } from "../../../src/market/session";
import {
    readPose,
    readOutfit,
    readUpcomingOutfits,
} from "../../../src/market/stand/passenger";

const person: MarketPerson = {
    kind: MarketRole.Shopper,
    isFirst: false,
    number: 2,
    stage: MarketStage.Arrive,
    count: 0,
    wanted: 2,
    product: MarketProduct.Lime,
    x: -14,
    z: -13,
    targetX: -14,
    targetZ: -3,
};
it("approaches from the ferry then turns to reach for the goods", () => {
    expect(readPose(person, false)).toEqual({
        walking: true,
        carrying: false,
        packing: false,
    });
    expect(
        readPose(
            { ...person, stage: MarketStage.Wait, x: -14, z: -3, count: 1 },
            false,
        ),
    ).toEqual({ walking: false, carrying: true, packing: false });
});
it("lets the visor pack only while at work", () => {
    const cashier = { ...person, kind: MarketRole.Cashier };
    expect(readPose(cashier, true).packing).toBe(false);
    expect(
        readPose(
            {
                ...cashier,
                stage: MarketStage.Idle,
                x: -10,
                z: -3.6,
                targetX: -10,
                targetZ: -3.6,
            },
            true,
        ).packing,
    ).toBe(true);
});
it("takes a first load to the shelf and carries nothing on the next empty trip", () => {
    const runner = {
        ...person,
        kind: MarketRole.Runner,
        stage: MarketStage.Stock,
        count: 1,
    };
    expect(readPose(runner, false)).toEqual({
        walking: true,
        carrying: true,
        packing: false,
    });
    expect(
        readPose({ ...runner, stage: MarketStage.Fetch, count: 0 }, false)
            .carrying,
    ).toBe(false);
});

it("keeps stepping while the lime line advances", () => {
    const session = new MarketSession();
    const crew = [createCarrier()];
    session.market.built = 3;
    for (let tick = 0; tick < 60 * 14; tick++) session.advance(crew, 1 / 60);
    const second = session.customers.shoppers[1].body;
    expect(readPose(second, false).walking).toBe(false);
    session.market.shelfFruit = 2;
    const start = second.z;
    // Two limes land in the first bag before it leaves the shelf.
    for (let tick = 0; tick < 45; tick++) session.advance(crew, 1 / 60);
    expect(second.z).toBeGreaterThan(start);
    expect(readPose(second, false).walking).toBe(true);
});

it("loads the first buyer ahead of the shelf without competing with boot assets", () => {
    const session = new MarketSession();
    const { market, customers } = session;
    const before = readUpcomingOutfits(market);
    market.started = true;
    const crossing = readUpcomingOutfits(market);
    market.built = 2;
    session.advance([createCarrier()], 1 / 60);
    expect(before).toEqual([]);
    expect(crossing).toEqual([readOutfit(customers.shoppers[0].body)]);
    expect(readUpcomingOutfits(market)).not.toContain(
        readOutfit(customers.cashier),
    );
    market.built = 3;
    expect(readUpcomingOutfits(market)).toContain(
        readOutfit(customers.cashier),
    );
    expect(readUpcomingOutfits(market)).not.toContain(
        readOutfit(customers.runner),
    );
    market.built = 7;
    expect(readUpcomingOutfits(market)).toContain(readOutfit(customers.runner));
});

it("dresses the crew apart and loads each outfit before its first walk", () => {
    const runner = { ...person, kind: MarketRole.Runner, number: 1 };
    const crew = [
        { ...person, kind: MarketRole.Cashier },
        runner,
        { ...runner, number: 2 },
        { ...runner, kind: MarketRole.Picker, number: 3 },
    ].map(readOutfit);
    expect(new Set(crew).size).toBe(4);
    const market = { started: true, built: 0 };
    const [, , second, picker] = crew;
    market.built = 13;
    expect(readUpcomingOutfits(market)).not.toContain(picker);
    market.built = 14;
    expect(readUpcomingOutfits(market)).toContain(picker);
    expect(readUpcomingOutfits(market)).not.toContain(second);
    market.built = 15;
    expect(readUpcomingOutfits(market)).toContain(second);
});
