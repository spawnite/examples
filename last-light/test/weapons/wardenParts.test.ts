// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { wardenParts } from "../../src/weapons/wardenParts";
import { wardenZoneData } from "../../src/weapons/wardenZones";

//  The warden's zones past its head load apart from its heads. Each case
//  takes the modules fresh, since the setup hands every test the parts.

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllEnvs());

it("holds a list of parts for each frame of each timeline's heads", () => {
    const count = (timelines: Record<string, readonly unknown[]>) =>
        Object.entries(timelines).map(([name, frames]) => [
            name,
            frames.length,
        ]);
    expect(count(wardenParts.timelines)).toEqual(
        count(wardenZoneData.timelines),
    );
});

it("refuses a page's read of the parts before they load, and holds them after", async () => {
    vi.stubEnv("SSR", false);
    const zones = await import("../../src/weapons/wardenZones");
    expect(() => zones.readWardenParts()).toThrow("before they loaded");
    await zones.loadWardenParts();
    expect(zones.readWardenParts()).toEqual(wardenParts);
});

//  A room, a simulation and a bench each mount a scene from its own file,
//  and a mount waits for no import, so the module itself holds the parts.
it("holds the parts as the module loads where there is no page", async () => {
    const zones = await import("../../src/weapons/wardenZones");
    expect(zones.readWardenParts()).toEqual(wardenParts);
});
