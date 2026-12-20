// @vitest-environment jsdom
import { QualityLevel, useImageTexture, useModel } from "@spawnite/engine";
import { render, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { app } from "../../../src/app/app";
import { Shore } from "../../../src/views/venue/Shore";
import { Venue } from "../../../src/views/venue/Venue";

const quality = vi.hoisted(() => ({ level: "3" }));
vi.mock("@spawnite/engine", async (original) => ({
    ...(await original<typeof import("@spawnite/engine")>()),
    useActiveQualityLevel: () => quality.level,
}));
vi.mock("../../../src/views/court/useAppliedArena", () => ({
    useAppliedArena: () => null,
}));
vi.mock("../../../src/scenes/Court", () => ({ Court: () => null }));

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

it("starts both sand maps, both sky images and the ball when the scene opens", () => {
    const maps = vi
        .spyOn(useImageTexture, "preload")
        .mockReturnValue(undefined);
    const models = vi.spyOn(useModel, "preload").mockReturnValue(undefined);
    app.props.children.props.preload?.({});
    expect(maps.mock.calls.flatMap(([paths]) => paths).sort()).toEqual([
        "assets/court/sand-aerial-normal.webp",
        "assets/court/sand-aerial-shade.webp",
        "assets/venue/golden-bay.webp",
        "assets/venue/wooded-ridge.webp",
    ]);
    expect(models).toHaveBeenCalledWith("assets/volleyball.glb");
});

it.each([QualityLevel.Low, QualityLevel.High])(
    "starts only shared %s beach models while waiting for the room",
    (level) => {
        quality.level = level;
        const models = vi.spyOn(useModel, "preload").mockReturnValue(undefined);
        render(<Venue />);
        const paths = models.mock.calls.flatMap(([paths]) => paths);
        const low = "assets/venue/road-car-low.glb";
        const full = "assets/venue/road-car.glb";
        expect(paths).toContain(level === QualityLevel.Low ? low : full);
        expect(paths).not.toContain(level === QualityLevel.Low ? full : low);
        expect(paths).not.toContain("assets/venue/sunset-sloop.glb");
        expect(paths).not.toContain("assets/venue/ferry.glb");
    },
);

it.each([
    [QualityLevel.Minimum, "-low"],
    [QualityLevel.Low, "-low"],
    [QualityLevel.High, ""],
] as const)(
    "starts just the %s shore models before the arena arrives",
    (level, suffix) => {
        quality.level = level;
        const models = vi.spyOn(useModel, "preload").mockReturnValue(undefined);
        render(<Shore />);
        expect(models.mock.calls.flatMap(([paths]) => paths).sort()).toEqual([
            `assets/venue/range-bluff${suffix}.glb`,
            `assets/venue/range-cape${suffix}.glb`,
        ]);
    },
);
