// @vitest-environment node
import { expect, it } from "vitest";
import { Recipe } from "../../src/juice/recipes";
import { trailJournal } from "../../src/trail/trail";
import { listBoardPins } from "../../src/views/MangroveTrail";

//  The trailhead's board pins each find the journal says came home, and
//  nothing for a find still out on the trail.

const foot: [number, number, number] = [0, 1, 0];

it("pins nothing while the journal is empty", () => {
    expect(listBoardPins(foot, [])).toEqual([]);
});

it("pins a filed page along the top row and a cutting's leaf under it", () => {
    const pins = listBoardPins(foot, ["page-1", "wild-orange-cutting"]);
    expect(pins.map(({ model }) => model)).toEqual([
        "pinned-page",
        "pressed-leaf-orange",
    ]);
    const [page, leaf] = pins.map(({ placement }) => placement.position[1]);
    expect(page).toBeGreaterThan(leaf);
});

it("pins every entry once the journal fills, the Cooler on its shelf", () => {
    const pins = listBoardPins(foot, trailJournal);
    expect(pins).toHaveLength(trailJournal.length);
    const positions = new Set(
        pins.map(({ placement }) => placement.position.join(",")),
    );
    expect(positions.size).toBe(pins.length);
    const cooler = pins.find(
        ({ model }) => model === `juice-bottle-${Recipe.MangroveCooler}`,
    );
    expect(cooler?.placement.position[1]).toBe(foot[1]);
});
