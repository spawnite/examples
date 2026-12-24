// @vitest-environment node
import type { Entity } from "@spawnite/engine/core";
import { Quaternion, Vector3 } from "three";
import { expect, it } from "vitest";
import { leaveTray, type Flight } from "../../../src/market/cues/flights";
import {
    MarketAction,
    MarketProduct,
    MarketSite,
    type MarketMove,
} from "../../../src/market/market";

const buyer = { name: "buyer" } as unknown as Entity;
const friend = { name: "friend" } as unknown as Entity;

function move(action: MarketAction, loadIndex: number, character = buyer) {
    return {
        action,
        loadIndex,
        character,
        site: MarketSite.SecondTree,
        count: 1,
        coins: 0,
        product: MarketProduct.Lime,
        stockIndex: 0,
    } satisfies MarketMove;
}

function fly(loadIndex: number, seconds = 0, character = buyer): Flight {
    return {
        move: move(MarketAction.Pick, loadIndex, character),
        seconds,
        duration: 0.3,
        lingers: 0.45,
        start: new Vector3(),
        end: new Vector3(),
        turn: new Quaternion(),
        bulge: 0,
        follows: true,
    };
}

it("drops a gift set down before it reached the hands, then its pair", () => {
    const pair = [fly(0, -0.2), fly(1, -0.2)];
    const second = leaveTray(pair, move(MarketAction.Stock, 0));
    expect(second).toHaveLength(1);
    expect(second[0]).toBe(pair[1]);
    expect(second[0].move.loadIndex).toBe(0);
    expect(leaveTray(second, move(MarketAction.Stock, 0))).toEqual([]);
});

it("keeps what already landed, what lies under it and a friend's own", () => {
    const flights = [fly(1, 0.31), fly(0), fly(1, 0, friend)];
    expect(leaveTray(flights, move(MarketAction.Feed, 1))).toEqual(flights);
});

it("leaves every flight alone while the tray only fills", () => {
    const flights = [fly(0), fly(1)];
    expect(leaveTray(flights, move(MarketAction.Pick, 1))).toBe(flights);
});
