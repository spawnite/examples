// @vitest-environment node
import { expect } from "vitest";
import { requireAuthority } from "@spawnite/engine/core";
import { it, setUnixSeconds } from "@spawnite/engine/testing";
import { game } from "../../src/game";
import {
    addFuel,
    emberSeconds,
    FuelWarning,
    lastLightShare,
    lastWarningSeconds,
    LanternTrait,
    lanternLevels,
    lowFuelShare,
    lowLightShare,
    readFuelWarning,
    readLanternLight,
    readLanternLights,
    readLightRadius,
    readLightStrength,
    readTankSeconds,
    topLevel,
    topLightRadius,
} from "../../src/lantern/lantern";
import { spawnTestLantern } from "../group/fixtures";

const { plugins } = game;
const day = 86_400;
const hour = 3_600;
const start = 1_800_000_000;

it("widens the light from 16 m at level 1 in a straight line to 20 m at 8, and no further", () => {
    expect(lanternLevels.map(readLightRadius)).toEqual([
        16,
        16 + 4 / 7,
        16 + 8 / 7,
        16 + 12 / 7,
        16 + 16 / 7,
        16 + 20 / 7,
        16 + 24 / 7,
        20,
        20,
        20,
        20,
        20,
    ]);
    expect(readLightRadius(topLevel)).toBe(topLightRadius);
});

it("holds 72 h of fuel through level 6, then 96 to 168 h", () => {
    expect(lanternLevels.map((level) => readTankSeconds(level) / hour)).toEqual(
        [72, 72, 72, 72, 72, 72, 96, 108, 120, 144, 156, 168],
    );
});

it("warns at a quarter of the tank, 18 h ahead at the first three levels", () => {
    for (const [level, ahead] of [
        [1, 18 * hour],
        [2, 18 * hour],
        [3, 18 * hour],
    ] as const) {
        const tank = readTankSeconds(level);
        expect(readFuelWarning(ahead + 1, tank)).toBe(FuelWarning.None);
        expect(readFuelWarning(ahead - 1, tank)).toBe(FuelWarning.Quarter);
        expect(readFuelWarning(1, tank)).toBe(FuelWarning.Last);
    }
    expect(readFuelWarning(0, readTankSeconds(1))).toBe(FuelWarning.None);
});

it("warns a second time 12 h ahead at every level", () => {
    for (const level of lanternLevels) {
        const tank = readTankSeconds(level);
        expect(readFuelWarning(tank * lowFuelShare + 1, tank)).toBe(
            FuelWarning.None,
        );
        expect(readFuelWarning(tank * lowFuelShare - 1, tank)).toBe(
            FuelWarning.Quarter,
        );
        expect(readFuelWarning(lastWarningSeconds + 1, tank)).toBe(
            FuelWarning.Quarter,
        );
        expect(readFuelWarning(lastWarningSeconds - 1, tank)).toBe(
            FuelWarning.Last,
        );
    }
    expect(lastWarningSeconds).toBe(12 * hour);
});

it("dims the light at each warning, further at the second, and puts it out dry", () => {
    expect(readLightStrength({ isLit: true, warning: FuelWarning.None })).toBe(
        1,
    );
    expect(
        readLightStrength({ isLit: true, warning: FuelWarning.Quarter }),
    ).toBe(lowLightShare);
    expect(readLightStrength({ isLit: true, warning: FuelWarning.Last })).toBe(
        lastLightShare,
    );
    //  Plainly below the first warning's, and still a light.
    expect(lastLightShare).toBeLessThanOrEqual(lowLightShare / 3);
    expect(lastLightShare).toBeGreaterThan(0);
    expect(readLightStrength({ isLit: false, warning: FuelWarning.None })).toBe(
        0,
    );
});

it("burns on the clock: full, dimmed under a quarter of its tank, dark on empty", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld({ plugins });
    setUnixSeconds(world, start);
    const tank = readTankSeconds(1);
    const lantern = spawnTestLantern(world, {
        emptyAtSeconds: start + tank,
        planter: "a",
    });
    expect(readLanternLight(world, lantern)).toMatchObject({
        radius: 16,
        level: 1,
        isLit: true,
        isLow: false,
        fuelSeconds: tank,
    });
    setUnixSeconds(world, start + tank * (1 - lowFuelShare) + 60);
    expect(readLanternLight(world, lantern)).toMatchObject({
        isLit: true,
        isLow: true,
    });
    setUnixSeconds(world, start + tank);
    expect(readLanternLight(world, lantern)).toMatchObject({
        isLit: false,
        isLow: false,
        fuelSeconds: 0,
    });
    expect(readLanternLights(world).map((light) => light.entity)).toEqual([
        lantern,
    ]);
});

it("takes one ember for twelve hours at every level", ({ createTestWorld }) => {
    const { world } = createTestWorld({ plugins });
    setUnixSeconds(world, start);
    for (const level of lanternLevels) {
        const emptyAtSeconds = start + readTankSeconds(level) - 48 * hour;
        const lantern = spawnTestLantern(world, {
            level,
            emptyAtSeconds,
            planter: `level-${level}`,
        });
        expect(addFuel(requireAuthority(world), lantern, 1, start)).toBe(1);
        expect(lantern.get(LanternTrait)!.emptyAtSeconds).toBe(
            emptyAtSeconds + 12 * hour,
        );
    }
});

it("takes twelve hours an ember while its tank has room, the last topping it up to full", ({
    createTestWorld,
}) => {
    const { world } = createTestWorld({ plugins });
    setUnixSeconds(world, start);
    const tank = readTankSeconds(3);
    const lantern = spawnTestLantern(world, {
        level: 3,
        emptyAtSeconds: start + tank - 30 * hour,
        planter: "a",
    });
    //  30 h of room takes three embers, the third filling the last 6 h.
    let taken = addFuel(requireAuthority(world), lantern, 5, start);
    expect(taken).toBe(3);
    expect(lantern.get(LanternTrait)!.emptyAtSeconds).toBe(start + tank);
    //  A full tank takes none.
    expect(addFuel(requireAuthority(world), lantern, 5, start)).toBe(0);
    //  A tank saved over its level's, as the old 504 h at level 12, takes
    //  none and keeps its hours, then takes an ember once it burns below.
    const over = spawnTestLantern(world, {
        level: 12,
        emptyAtSeconds: start + 504 * hour,
        planter: "c",
    });
    expect(addFuel(requireAuthority(world), over, 5, start)).toBe(0);
    expect(over.get(LanternTrait)!.emptyAtSeconds).toBe(start + 504 * hour);
    const below = start + (504 - 168 + 12) * hour;
    expect(addFuel(requireAuthority(world), over, 5, below)).toBe(1);
    expect(over.get(LanternTrait)!.emptyAtSeconds).toBe(
        below + readTankSeconds(12),
    );
    //  A level-2 tank with 9 h of room fills with one ember.
    const second = spawnTestLantern(world, {
        level: 2,
        emptyAtSeconds: start + readTankSeconds(2) - 9 * hour,
        planter: "b",
    });
    expect(addFuel(requireAuthority(world), second, 4, start)).toBe(1);
    expect(second.get(LanternTrait)!.emptyAtSeconds).toBe(
        start + readTankSeconds(2),
    );
    //  A dark lantern lights again from now.
    setUnixSeconds(world, start + tank + day);
    taken = addFuel(requireAuthority(world), lantern, 1, start + tank + day);
    expect(taken).toBe(1);
    expect(readLanternLight(world, lantern)).toMatchObject({
        isLit: true,
        fuelSeconds: emberSeconds,
    });
});
