// @vitest-environment jsdom
import { render, waitFor } from "@testing-library/react";
import { afterAll, expect, it, vi } from "vitest";
import { plateLayout, PlateBoxMark } from "../../src/farm/plateBox";

//  Each plate a mark stands in is kept and measured as its page's layout
//  changes, never each frame, so a marker's picture keeps clear of the
//  goal's plate and a moment's at once.

/** The page's resize observer, which the test calls as a resize would. */
const resized = {
    measure: undefined as (() => void) | undefined,
    watched: new Set<Element>(),
};
vi.stubGlobal(
    "ResizeObserver",
    class {
        constructor(measure: () => void) {
            resized.measure = measure;
        }
        observe(element: Element) {
            resized.watched.add(element);
        }
        disconnect() {
            resized.watched.clear();
        }
    },
);
afterAll(() => vi.unstubAllGlobals());

/** Gives `element` the box a page lays it out at. */
function layOut(
    element: HTMLElement,
    left: number,
    right: number,
    bottom: number,
) {
    element.getBoundingClientRect = () =>
        ({ left, right, bottom, top: 0, width: right - left }) as DOMRect;
}

it("keeps each plate its mark stands in, and measures it again as it resizes", () => {
    document.documentElement.style.fontSize = "16px";
    const goal = render(
        <section aria-label="goal">
            <PlateBoxMark />
        </section>,
    );
    const moment = render(
        <section aria-label="moment">
            <PlateBoxMark />
        </section>,
    );
    const goalPlate = goal.getByRole("region", { name: "goal" });
    const momentPlate = moment.getByRole("region", { name: "moment" });
    expect([...plateLayout.boxes.keys()]).toEqual([goalPlate, momentPlate]);
    expect(resized.watched.has(goalPlate)).toBe(true);

    layOut(goalPlate, 16, 200, 140);
    layOut(momentPlate, 16, 180, 220);
    resized.measure?.();
    expect(plateLayout.boxes.get(goalPlate)).toEqual({
        left: 16,
        right: 200,
        bottom: 140,
    });
    //  Its words wrap at a larger text size, so it grows.
    document.documentElement.style.fontSize = "32px";
    layOut(goalPlate, 16, 220, 260);
    resized.measure?.();
    expect(plateLayout.boxes.get(goalPlate)).toEqual({
        left: 16,
        right: 220,
        bottom: 260,
    });
    expect(plateLayout.rootFontSize).toBe(32);

    goal.unmount();
    expect([...plateLayout.boxes.keys()]).toEqual([momentPlate]);
    expect(resized.watched.has(goalPlate)).toBe(false);
    moment.unmount();
    expect(plateLayout.boxes.size).toBe(0);
    document.documentElement.style.fontSize = "";
});

it("measures a plate again as a Panel joins its cell above it and leaves", async () => {
    //  The engine's slot cell, each Panel in a host of its own, as a
    //  Panel's portal lays it out.
    const cell = document.createElement("div");
    cell.dataset.slot = "top-left";
    document.body.append(cell);
    const plateHost = document.createElement("div");
    cell.append(plateHost);
    const page = render(
        <section aria-label="goal" data-slot-panel="">
            <PlateBoxMark />
        </section>,
        { container: plateHost },
    );
    const plate = page.getByRole("region", { name: "goal" });
    expect(resized.watched.has(cell)).toBe(true);

    //  A readout joins above the plate, which moves down and keeps its size.
    layOut(plate, 16, 200, 180);
    const readoutHost = document.createElement("div");
    cell.prepend(readoutHost);
    const readout = document.createElement("div");
    readout.dataset.slotPanel = "";
    readoutHost.append(readout);
    await waitFor(() => expect(resized.watched.has(readout)).toBe(true));
    expect(plateLayout.boxes.get(plate)?.bottom).toBe(180);

    layOut(plate, 16, 200, 140);
    readoutHost.remove();
    await waitFor(() => expect(plateLayout.boxes.get(plate)?.bottom).toBe(140));

    page.unmount();
    cell.remove();
    expect(resized.watched.size).toBe(0);
});
