// @vitest-environment jsdom
import { expect, it, onTestFinished } from "vitest";
import {
    findFocusStep,
    FocusStep,
    takeArrowKey,
} from "../../src/farm/arrowFocus";

//  The bag at a desktop's width: two columns 240 wide, rows 40 tall, each
//  row a good at its left and a pin at its right. The left column holds
//  three rows, and its second has no pin; the right holds one.
const columns = {
    left: { left: 0, right: 240, top: 0, bottom: 120 },
    right: { left: 264, right: 504, top: 0, bottom: 40 },
};

/** A control's box: `x` across from the column's left, at row `row`,
 *  `width` wide, as a good's button is as wide as its name. */
function boxAt(
    column: keyof typeof columns,
    x: number,
    row: number,
    width = 24,
) {
    const left = columns[column].left + x;
    return {
        left,
        right: left + width,
        top: row * 40 + 8,
        bottom: row * 40 + 32,
    };
}

//  Wheat's name is wider than flour's, so flour's middle stands left of
//  wheat's, as Corn's stands left of Wheat's in the game.
const spots = [
    { control: "wheat", box: boxAt("left", 0, 0, 80) },
    { control: "wheat pin", box: boxAt("left", 216, 0) },
    { control: "flour", box: boxAt("left", 0, 1, 40) },
    { control: "bread", box: boxAt("left", 0, 2) },
    { control: "bread pin", box: boxAt("left", 216, 2) },
    { control: "wood", box: boxAt("right", 0, 0) },
    { control: "wood pin", box: boxAt("right", 216, 0) },
];

/** Where `step` moves the focus from `control`. */
function step(control: string, to: FocusStep) {
    const from = spots.find((spot) => spot.control === control);
    if (!from) throw new Error(`No ${control}`);
    const column = from.box.left < columns.right.left ? "left" : "right";
    return findFocusStep({
        from: from.box,
        column: columns[column],
        controls: spots,
        step: to,
    });
}

it.for([
    { from: "wheat", step: FocusStep.Right, to: "wheat pin" },
    { from: "wheat pin", step: FocusStep.Left, to: "wheat" },
    { from: "wheat", step: FocusStep.Down, to: "flour" },
    { from: "flour", step: FocusStep.Up, to: "wheat" },
    { from: "wheat pin", step: FocusStep.Right, to: "wood" },
    { from: "wood", step: FocusStep.Left, to: "wheat pin" },
    //  A row with no pin takes the focus from the pin above it, and gives
    //  it on to the next row's pin.
    { from: "wheat pin", step: FocusStep.Down, to: "flour" },
    { from: "bread pin", step: FocusStep.Up, to: "flour" },
    //  Past the right column's last row, right reaches its nearest row.
    { from: "bread pin", step: FocusStep.Right, to: "wood" },
    //  A row with no pin moves right to the next column, never to the
    //  pin of a row below.
    { from: "flour", step: FocusStep.Right, to: "wood" },
])("moves $step from $from to $to", ({ from, step: to, to: target }) => {
    expect(step(from, to)).toBe(target);
});

it.for([
    { from: "wheat", step: FocusStep.Up },
    //  Flour below is narrower, its middle left of wheat's: left from
    //  wheat still stays.
    { from: "wheat", step: FocusStep.Left },
    { from: "flour", step: FocusStep.Left },
    { from: "wood pin", step: FocusStep.Right },
    { from: "bread", step: FocusStep.Down },
    //  The right column is shorter: down from its last row stays, never
    //  crossing to the left column's rows below it.
    { from: "wood", step: FocusStep.Down },
])("stays put at an edge, $step from $from", ({ from, step: to }) => {
    expect(step(from, to)).toBeUndefined();
});

it("starts the walk at the window's marked control where the page holds none", () => {
    //  A tab row whose shown tab the window marks, over a page of text.
    document.body.innerHTML = `
        <section role="dialog" tabindex="-1">
            <div id="area">
                <button>Goods</button>
                <button autofocus>Route</button>
                <div id="page"><p>Done</p></div>
            </div>
        </section>`;
    onTestFinished(() => document.body.replaceChildren());
    Element.prototype.scrollIntoView = () => undefined;
    onTestFinished(() => {
        Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });
    const pane = document.querySelector<HTMLElement>("[role=dialog]");
    pane?.focus();
    const arrow = new KeyboardEvent("keydown", { code: "ArrowDown" });
    pane?.dispatchEvent(arrow);

    expect(
        takeArrowKey(arrow, {
            area: document.querySelector<HTMLElement>("#area"),
            start: document.querySelector<HTMLElement>("#page"),
        }),
    ).toBe(true);
    expect(document.activeElement?.textContent).toBe("Route");
});
