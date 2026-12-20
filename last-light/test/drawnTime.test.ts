// @vitest-environment node
import { expect } from "vitest";
import { readDrawnSeconds } from "@spawnite/engine";
import { readGameSeconds } from "@spawnite/engine/core";
import { changeTickRate, it } from "@spawnite/engine/testing";

it("reads the page's own tick for a body the page steps, across a rate change", ({
    world,
    step,
}) => {
    changeTickRate(world, {
        atSeconds: readGameSeconds(world) + 0.1,
        tickRate: 20,
    });
    step(10);

    //  Read from the drawn tick, as the engine's views read it, it may
    //  stand a floating-point step off the tick's own seconds.
    expect(readDrawnSeconds(world, world.spawn())).toBeCloseTo(
        readGameSeconds(world),
        12,
    );
});
