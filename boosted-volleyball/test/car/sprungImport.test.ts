// @vitest-environment node
//  The solver loaded first, before anything else of the game's: its
//  module cycle through the car's view reads nothing it has not built.
import { wheels } from "../../src/car/sprung";
import { expect, it } from "vitest";

it("loads the sprung solver first with its wheels built", () => {
    expect(wheels).toHaveLength(4);
});
