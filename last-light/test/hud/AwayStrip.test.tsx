// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { Material } from "../../src/gathering/resources";
import {
    AwaySetupTag,
    severalNeedsLine,
    type AwayStripState,
} from "../../src/hud/AwayStrip";

//  What tonight still needs, under the time: one plain line at most.

type Setup = Extract<AwayStripState, { kind: "setup" }>;

function readTag(setup: Omit<Setup, "kind">) {
    const view = render(<AwaySetupTag setup={{ kind: "setup", ...setup }} />);
    const tag = view.getByRole("group", { name: "Your home's night" });
    const read = {
        words: tag.textContent,
        marks: view.queryAllByRole("img").length,
    };
    view.unmount();
    return read;
}

const evening = [
    { key: Material.Ember, short: 76, need: 200 },
    { key: Material.Blackwood, short: 127, need: 200 },
    { key: Material.Iron, short: 15, need: 30 },
] as const;

it("names the one kind missing, in words and no counts row", () => {
    expect(
        readTag({
            missing: [{ key: Material.Blackwood, short: 127, need: 200 }],
            isIn: true,
        }),
    ).toEqual({ words: "Tonight needs 127 more blackwood", marks: 0 });
});

it("reads two or more kinds missing as one general line, naming none", () => {
    expect(severalNeedsLine).toBe("Tonight needs more materials");
    expect(readTag({ missing: evening, isIn: true })).toEqual({
        words: severalNeedsLine,
        marks: 0,
    });
    expect(readTag({ missing: evening.slice(1), isIn: false }).words).toBe(
        severalNeedsLine,
    );
});

it("keeps a missing spark named beside the rest, since a fight earns it", () => {
    const wood = { key: Material.Blackwood, short: 127, need: 200 };
    expect(
        readTag({
            missing: [wood, { key: "spark", short: 1, need: 1 }],
            isIn: true,
        }).words,
    ).toBe("Tonight needs a spark and more materials");
    expect(
        readTag({
            missing: [{ key: "spark", short: 2, need: 2 }, wood],
            isIn: true,
        }).words,
    ).toBe("Tonight needs 2 sparks and more materials");
});

it("counts embers and sparks one by one, and the rest by amount", () => {
    expect(
        readTag({
            missing: [{ key: Material.Ember, short: 1, need: 200 }],
            isIn: true,
        }).words,
    ).toBe("Tonight needs 1 more ember");
    expect(
        readTag({
            missing: [{ key: "spark", short: 2, need: 2 }],
            isIn: true,
        }).words,
    ).toBe("Tonight needs 2 more sparks");
});

it("says once all is in how to start it: the bell in the ring, home outside it", () => {
    const ready = { missing: [] };
    expect(readTag({ ...ready, isIn: true }).words).toBe(
        "Tonight is ready: ring the bell",
    );
    expect(readTag({ ...ready, isIn: false }).words).toBe(
        "Tonight is ready: come home",
    );
});
