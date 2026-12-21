import { expect, it } from "vitest";
import { IslandTool, OrderKind, readChoreBit } from "../../src/workers/helpers";
import { describeStatusChange } from "../../src/hud/StatusLine";

//  The status line names what just changed in one line, and nothing for a
//  read that stands as it stood, so the island shows no standing status.

const calm = { boat: "0/4", rush: null, tool: null, takenOver: 0 };

it("names a bottle loaded onto the boat with the load so far", () => {
    expect(describeStatusChange(calm, { ...calm, boat: "1/4" })).toEqual({
        picture: "boat",
        line: "Boat 1/4",
    });
});

it("names a customer served in a rush with the rush so far", () => {
    const rush = { ...calm, rush: "2/6" };
    expect(describeStatusChange(rush, { ...rush, rush: "3/6" })).toEqual({
        picture: "juice-bottle",
        line: "Rush 3/6",
    });
});

it("names a tool lent from the rack and its return", () => {
    const lent = { ...calm, tool: IslandTool.BigBasket };
    expect(describeStatusChange(calm, lent)?.line).toBe(
        "Big basket lent to the workers",
    );
    expect(describeStatusChange(lent, calm)?.line).toBe(
        "Big basket back on the rack",
    );
});

it("names nothing when nothing changed, or when the boat sails off and its order clears", () => {
    expect(describeStatusChange(calm, calm)).toBeNull();
    expect(describeStatusChange(calm, { ...calm, boat: null })).toBeNull();
    const rush = { ...calm, rush: "6/6" };
    expect(describeStatusChange(rush, calm)).toBeNull();
});

it("names the first chore each worker takes over on its own, once", () => {
    const picking = { ...calm, takenOver: readChoreBit(OrderKind.Pick) };
    expect(describeStatusChange(calm, picking)).toEqual({
        picture: "island-worker",
        line: "Workers pick the trees now",
        isHeld: true,
    });
    const loading = {
        ...picking,
        takenOver: picking.takenOver | readChoreBit(OrderKind.Load),
    };
    expect(describeStatusChange(picking, loading)?.line).toBe(
        "Workers load the boat now",
    );
    expect(describeStatusChange(loading, loading)).toBeNull();
});

it("names a takeover before a boat load that comes with it, and every chore taken over together", () => {
    const both = readChoreBit(OrderKind.Hold) | readChoreBit(OrderKind.Load);
    expect(
        describeStatusChange(calm, { ...calm, boat: "1/4", takenOver: both })
            ?.line,
    ).toBe("Workers hold the handles and load the boat now");
});

it("introduces the first worker by its first automatic job", () => {
    const after = {
        ...calm,
        workers: 1,
        takenOver: readChoreBit(OrderKind.Carry),
    };
    expect(describeStatusChange(calm, after)).toEqual({
        picture: "island-worker",
        line: "Worker 1 is selling bottles",
        isHeld: true,
    });
    expect(describeStatusChange(after, after)).toBeNull();
});
