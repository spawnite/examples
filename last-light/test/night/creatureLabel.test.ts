// @vitest-environment node
import { expect, it } from "vitest";
import { ShadeKind } from "../../src/night/shades";
import { describeWaveLeft, labelCreature } from "./creatureLabel";

//  The first session's night log names a creature by the role the siege
//  gives it before its body's kind, so a night lost to bites says so.

it.each([
    {
        name: "a plain common",
        kind: ShadeKind.Shade,
        role: undefined,
        label: "shade",
    },
    {
        name: "a flame-biter",
        kind: ShadeKind.Shade,
        role: { isRunner: false, isFlameBiter: true },
        label: "flame-biter",
    },
    {
        name: "a runner",
        kind: ShadeKind.Shade,
        role: { isRunner: true, isFlameBiter: false },
        label: "runner",
    },
    {
        name: "a caster with no role",
        kind: ShadeKind.Caster,
        role: { isRunner: false, isFlameBiter: false },
        label: "caster",
    },
])("labels $name", ({ kind, role, label }) => {
    expect(labelCreature(kind, role)).toBe(label);
});

it("names every kind a wave still holds, the lantern-goers among them", () => {
    expect(
        describeWaveLeft({
            wave: 2,
            shadesLeft: 4,
            castersLeft: 0,
            breakersLeft: 0,
            runnersLeft: 1,
            bitersLeft: 2,
            aliveCap: 3,
        }),
    ).toBe(
        "wave 2 has 4 common, 0 thrower, 0 heavy, 1 runner and 2 flame-biter still to come, 3 at once",
    );
});
