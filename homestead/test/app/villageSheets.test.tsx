// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { critterChicken, critterCow } from "@spawnite/assets/sprites";
import { loadRapier } from "@spawnite/engine";
import { resetPageSave, resetPersistedStores } from "@spawnite/engine/testing";
import { app } from "../../src/app/app";

//  A cold village start begins the files of the yard's animals' sheets
//  with its map, before the village mounts them. A file of its own, so no
//  other case has defined and cached those sheets first.

/** The sheet images the page asked to start. */
const sheets = vi.hoisted(() => [] as string[]);

vi.mock("@react-three/fiber", async () =>
    (await import("@spawnite/testing/fiber")).fakeFiber(),
);
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    preloadMap: () => undefined,
}));
vi.mock("@spawnite/engine/2d", async (importOriginal) =>
    (await import("../sheetStarts")).recordSheetStarts(
        await importOriginal(),
        sheets,
    ),
);

/** A stand-in for a map's scene, so no scene asks for its own sheets. */
const stand = vi.hoisted(
    () => (name: string) =>
        function StandIn() {
            return name;
        },
);
vi.mock("../../src/scenes/Farm", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/scenes/Farm")>()),
    Farm: stand("farm"),
}));
vi.mock("../../src/scenes/Village", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/scenes/Village")>()),
    Village: stand("village"),
}));

beforeAll(loadRapier);
afterEach(async () => {
    cleanup();
    await resetPageSave();
    resetPersistedStores();
    localStorage.clear();
    window.history.replaceState({}, "", "/");
});

it("starts the files of Clover's and both hens' sheets on a cold village start", async () => {
    const loaded = sheets.length;
    //  A test's build reads the address as a profiled page does.
    window.history.replaceState({}, "", "/?scene=village&profile");
    render(app);
    await act(() => new Promise<void>((resolve) => setTimeout(resolve)));
    const started = sheets.slice(loaded);

    expect(started.filter((image) => image === critterCow)).toHaveLength(1);
    expect(started.filter((image) => image === critterChicken)).toHaveLength(2);
});
