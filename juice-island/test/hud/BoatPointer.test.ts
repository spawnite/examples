import { afterEach, expect, it } from "vitest";
import { holdAbove } from "../../src/hud/ArrivalPointers";
import { isBoatHidden } from "../../src/hud/BoatPointer";
import { useHud } from "../../src/hud/hudStore";
import { TapKind } from "../../src/controls/tap";

//  When the moored boat's marker shows: while the boat's side is off the
//  screen or under the Shop button, and the trade's view its tap asks for.

const size = { width: 302, height: 656, top: 0, left: 0 };
/** The Shop button's box on a phone at 302 by 656. */
const shop = { left: 172, top: 513, right: 286, bottom: 640 };

afterEach(() => useHud.setState(useHud.getInitialState(), true));

it("shows the boat in the screen's middle", () => {
    expect(isBoatHidden({ x: 150, y: 300 }, { size, covers: [shop] })).toBe(
        false,
    );
});

it("hides the boat off a side, above or below the screen", () => {
    for (const at of [
        { x: -4, y: 300 },
        { x: 310, y: 300 },
        { x: 150, y: -2 },
        { x: 150, y: 700 },
    ])
        expect(isBoatHidden(at, { size, covers: [shop] })).toBe(true);
});

it("hides the boat behind the camera", () => {
    expect(isBoatHidden(null, { size, covers: [shop] })).toBe(true);
});

/** The More button's box over the Shop button's, narrower than it. */
const more = { left: 200, top: 420, right: 286, bottom: 505 };

it("hides the boat under More as under the shop, and not beside More or between them", () => {
    const covers = [more, shop];

    expect(isBoatHidden({ x: 250, y: 460 }, { size, covers })).toBe(true);
    expect(isBoatHidden({ x: 250, y: 400 }, { size, covers })).toBe(false);
    expect(isBoatHidden({ x: 180, y: 460 }, { size, covers })).toBe(false);
    expect(isBoatHidden({ x: 250, y: 509 }, { size, covers })).toBe(false);
});

it("holds a marker above the menu stack's top, and leaves one above it", () => {
    const tops = [more.top, shop.top];

    //  More's top, less the marker's own half height and the gap.
    expect(holdAbove({ y: 600, height: 40, tops })).toBe(420 - 20 - 8);
    expect(holdAbove({ y: 300, height: 40, tops })).toBe(300);
    expect(holdAbove({ y: 600, height: 40, tops: [] })).toBe(600);
});

it("keeps a marker below the goal when the camera pans to the dock", () => {
    const bounds = { height: 40, tops: [more.top], goalBottom: 130 };
    expect(holdAbove({ ...bounds, y: 100 })).toBe(158);
    expect(holdAbove({ ...bounds, y: 225 })).toBe(225);
});

it("hides the boat under the Shop button, and not beside it", () => {
    expect(isBoatHidden({ x: 275, y: 566 }, { size, covers: [shop] })).toBe(
        true,
    );
    expect(isBoatHidden({ x: 150, y: 566 }, { size, covers: [shop] })).toBe(
        false,
    );
});

it("reads the Shop button's box in the page, where the canvas stands offset", () => {
    const offset = { ...size, left: 40, top: 20 };

    expect(
        isBoatHidden({ x: 150, y: 500 }, { size: offset, covers: [shop] }),
    ).toBe(true);
    expect(isBoatHidden({ x: 150, y: 500 }, { size, covers: [shop] })).toBe(
        false,
    );
});

it("shows a boat in view while no Shop button is drawn", () => {
    expect(isBoatHidden({ x: 275, y: 566 }, { size, covers: [] })).toBe(false);
});

it("asks for the trade's view with the boat selected", () => {
    const boat = { kind: TapKind.Boat, index: 0 };

    useHud.getState().selectTrade(boat);

    expect(useHud.getState().selection).toBe(boat);
    expect(useHud.getState().isTradeView).toBe(true);
});

it("leaves the trade's view on any other selection", () => {
    const { selectTrade, select } = useHud.getState();

    selectTrade({ kind: TapKind.Boat, index: 0 });
    select({ kind: TapKind.Boat, index: 0 });

    expect(useHud.getState().isTradeView).toBe(false);
});
