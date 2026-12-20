// @vitest-environment node
import { expect, it } from "vitest";
import { type Juicery, JuiceryTrait } from "../../src/juice/upgrades";
import { layWorkLanterns } from "../../src/views/IslandBuildings";
import { readLampShare } from "../../src/views/LanternLights";

//  A lantern hangs at each plot and press that stands, and they light from
//  sunset to sunrise on the engine's day, whose sun sets at hour 20 and
//  rises at hour 24.

const fresh: Juicery = JuiceryTrait.schema;
/** An island at level 4, which opens the west bare plot. */
const docked: Juicery = { ...fresh, level: 4 };

it("hangs a lantern at each plot and press that stands, a bought one's with its purchase", () => {
    //  A fresh island, at level 1: the west limes alone.
    expect(layWorkLanterns(undefined)).toHaveLength(1);
    expect(layWorkLanterns(fresh)).toHaveLength(1);
    //  Level 2's press, and level 4's bare plot below the west limes.
    expect(layWorkLanterns({ ...fresh, level: 2 })).toHaveLength(2);
    expect(layWorkLanterns(docked)).toHaveLength(3);
    expect(layWorkLanterns({ ...docked, orangeOrchard: true })).toHaveLength(4);
    expect(layWorkLanterns({ ...docked, secondPress: true })).toHaveLength(4);
    expect(
        layWorkLanterns({
            ...docked,
            orangeOrchard: true,
            northEastLimes: true,
            eastOranges: true,
            southEastPlot: true,
            secondPress: true,
            thirdPress: true,
        }),
    ).toHaveLength(9);
});

it("lights the lanterns after sunset and puts them out by sunrise", () => {
    expect(readLampShare(12)).toBe(0);
    expect(readLampShare(19.9)).toBe(0);
    //  Easing in through dusk rather than cutting on.
    expect(readLampShare(20.1)).toBeGreaterThan(0);
    expect(readLampShare(20.1)).toBeLessThan(1);
    expect(readLampShare(22)).toBe(1);
    expect(readLampShare(0.1)).toBe(0);
    expect(readLampShare(6)).toBe(0);
});
