// @vitest-environment node
import { describe, expect, it } from "vitest";
import { carSize, readCarStance } from "../../../src/car/car";
import { carRideHeight } from "../../../src/car/rideHeight";
import models from "../../../src/models.json";
import { tuningDefaults } from "../../../src/tuning/defaults";
import {
    CarBody,
    carBody,
    readCarBodyShape,
    readCarSeat,
    readKeyBody,
} from "../../../src/views/car/carBodies";

describe.each(Object.values(CarBody))("the %s about the car's box", (body) => {
    const { min, max } = models[body].bounds;
    const { seat } = readCarBodyShape(body);

    it("stands its tyres on the floor", () => {
        expect(min[1] + seat[1]).toBeCloseTo(-carRideHeight, 6);
    });

    it("centres its length on the box, within a centimetre", () => {
        const middle = (min[2] + max[2]) / 2 + seat[2];
        expect(Math.abs(middle)).toBeLessThan(0.01);
        expect(max[2] + seat[2]).toBeLessThan(carSize[2] / 2 + 0.01);
    });
});

describe.each(Object.values(CarBody))("the %s on the car", (body) => {
    it("stands its tyres on the floor at the springs' rest, within a centimetre", () => {
        //  The car's transform is its centre of mass, at its rest.
        const { rideHeight } = readCarStance(tuningDefaults);
        const seat = readCarSeat(body);
        const lowest = models[body].bounds.min[1] + seat[1] + rideHeight;
        expect(Math.abs(lowest)).toBeLessThan(0.01);
    });
});

it("brakes the rally buggy's crimson lamps to a glow of 2 and leaves every other body at the finish's 1.5", () => {
    const glows = Object.fromEntries(
        Object.values(CarBody).map((body) => [
            body,
            readCarBodyShape(body).tailLampGlow,
        ]),
    );
    expect(glows).toEqual({
        [CarBody.RallyHatch]: undefined,
        [CarBody.SprungHatch]: undefined,
        [CarBody.DesertBuggy]: undefined,
        [CarBody.RallyBuggy]: 2,
        [CarBody.NightTide]: 2,
        [CarBody.ApexGt]: 2,
    });
});

it("draws each body key as its own body: the stock car, Night Tide for the subscribers' skin and Apex GT for the sold one", () => {
    expect(
        Object.fromEntries(
            ["stock", "nightTide", "predator"].map((key) => [
                key,
                readKeyBody(key),
            ]),
        ),
    ).toEqual({
        stock: CarBody.RallyBuggy,
        nightTide: CarBody.NightTide,
        predator: CarBody.ApexGt,
    });
});

it("draws the stock body for a key no model draws, and never throws", () => {
    for (const key of ["carSkin03", "", "toString", "__proto__"])
        expect(readKeyBody(key)).toBe(carBody);
});

it("stands each skin exactly where the rally buggy stands, on its running gear", () => {
    for (const skin of [CarBody.NightTide, CarBody.ApexGt])
        expect(readCarBodyShape(skin)).toBe(
            readCarBodyShape(CarBody.RallyBuggy),
        );
});
