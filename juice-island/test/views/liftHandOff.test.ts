// @vitest-environment node
import { expect, it } from "vitest";
import {
    advanceLift,
    createLiftState,
    FloorSpot,
    leftSeconds,
    popSeconds,
    type Lift,
} from "../../src/views/liftHandOff";

//  A lift hands its crate to the floor and takes the floor's, whatever
//  frames the page draws.

const setDown: Lift = ["full", null];
const pickUp: Lift = [null, "full"];
const none: Lift = [null, null];

it("leaves the crate under the hands at the lowest point", () => {
    const state = createLiftState();
    advanceLift(state, { key: "unload#1", lift: setDown, deltaSeconds: 0 });
    expect(
        advanceLift(state, {
            key: "unload#1",
            lift: setDown,
            deltaSeconds: 0.5,
        }),
    ).toEqual({ held: "full", placed: null });
    expect(
        advanceLift(state, {
            key: "unload#1",
            lift: setDown,
            deltaSeconds: 0.5,
        }),
    ).toEqual({ held: null, placed: FloorSpot.Hands });
    expect(state.floor).toBe("full");
});

it("still leaves the crate where the page missed the lowest point", () => {
    const state = createLiftState();
    advanceLift(state, { key: "unload#1", lift: setDown, deltaSeconds: 0 });
    advanceLift(state, { key: "unload#1", lift: setDown, deltaSeconds: 0.5 });
    expect(
        advanceLift(state, { key: "work#2", lift: none, deltaSeconds: 3 }),
    ).toEqual({ held: null, placed: FloorSpot.Front });
    expect(state.floor).toBe("full");
});

it("takes the floor's crate, which a missed lowest point leaves no copy of", () => {
    const state = createLiftState();
    expect(
        advanceLift(state, { key: "pick-up#1", lift: pickUp, deltaSeconds: 0 }),
    ).toEqual({ held: null, placed: FloorSpot.Front });
    expect(state.floor).toBe("full");
    expect(
        advanceLift(state, {
            key: "haul#2",
            lift: ["full", "full"],
            deltaSeconds: 3,
        }),
    ).toEqual({ held: "full", placed: null });
    expect(state.floor).toBeNull();
});

it("starts a lift entered again under the same routine's name", () => {
    const state = createLiftState();
    advanceLift(state, { key: "take#1", lift: pickUp, deltaSeconds: 0 });
    advanceLift(state, { key: "take#1", lift: pickUp, deltaSeconds: 1 });
    expect(state.floor).toBeNull();
    expect(
        advanceLift(state, { key: "take#5", lift: pickUp, deltaSeconds: 0.1 }),
    ).toEqual({ held: null, placed: FloorSpot.Front });
    expect(state.floor).toBe("full");
});

it("lets a crate left behind go once it has stood and shrunk", () => {
    const state = createLiftState();
    advanceLift(state, { key: "unload#1", lift: setDown, deltaSeconds: 0 });
    advanceLift(state, { key: "unload#1", lift: setDown, deltaSeconds: 1 });
    advanceLift(state, { key: "unload#1", lift: setDown, deltaSeconds: 0.9 });
    advanceLift(state, { key: "work#2", lift: none, deltaSeconds: 0 });
    advanceLift(state, {
        key: "work#2",
        lift: none,
        deltaSeconds: leftSeconds + popSeconds,
    });
    expect(state.floor).toBeNull();
});
