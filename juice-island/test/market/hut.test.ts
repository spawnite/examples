import { expect, it } from "vitest";
import { readUpgrade, Upgrade } from "../../src/market/hut";
import { MarketTrait } from "../../src/market/market";

it("quotes the next improvement and keeps the deposits separate", () => {
    const market = {
        ...MarketTrait.schema,
        treePaid: 23,
        pressLevel: 2,
        pressPaid: 417,
        cashierLevel: 4,
    };
    expect(readUpgrade(market, Upgrade.Tree)).toEqual({
        level: 1,
        price: 150,
        paid: 23,
        current: 4,
        next: 5,
    });
    expect(readUpgrade(market, Upgrade.Press)).toEqual({
        level: 2,
        price: 540,
        paid: 417,
        current: 2.7,
        next: 2.4,
    });
    expect(readUpgrade(market, Upgrade.Cashier)).toEqual({
        level: 4,
        price: 0,
        paid: 0,
        current: 0.9,
        next: 0.9,
    });
});
