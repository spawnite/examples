// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
    dropStudioMaps,
    floorMap,
    studioMap,
    wallMap,
} from "../../../src/hud/carPreview/studioMaps";

const pen = new Proxy(
    {},
    {
        get: (_target, name) => () =>
            String(name).startsWith("create")
                ? { addColorStop: () => undefined }
                : undefined,
        set: () => true,
    },
);

beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
        pen as CanvasRenderingContext2D,
    );
});
afterEach(() => {
    dropStudioMaps();
    vi.restoreAllMocks();
});

it("draws a tint's pictures once, and a floor for each quality", () => {
    const wall = wallMap("#00d8fb");
    expect(wallMap("#00d8fb")).toBe(wall);
    expect(wallMap("#ad80ff")).not.toBe(wall);
    expect(studioMap("#00d8fb")).not.toBe(wall);
    const floor = floorMap("#00d8fb", false, false);
    expect(floorMap("#00d8fb", false, false)).toBe(floor);
    expect(floorMap("#00d8fb", true, false)).not.toBe(floor);
});

it("keeps the four tints used last, the three cars' and the point effect's", () => {
    const released = vi.fn();
    const first = wallMap("#000001");
    const second = wallMap("#000002");
    first.addEventListener("dispose", released);
    second.addEventListener("dispose", released);
    wallMap("#000003");
    wallMap("#000004");
    wallMap("#000001");
    wallMap("#000005");
    expect(released).toHaveBeenCalledOnce();
    expect(wallMap("#000001")).toBe(first);
    expect(wallMap("#000002")).not.toBe(second);
});

it("lets every picture go at the end", () => {
    const freed = vi.fn();
    wallMap("#00d8fb").addEventListener("dispose", freed);
    floorMap("#ad80ff", false, false).addEventListener("dispose", freed);
    dropStudioMaps();
    expect(freed).toHaveBeenCalledTimes(2);
});
