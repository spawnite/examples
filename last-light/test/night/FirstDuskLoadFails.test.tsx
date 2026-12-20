// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFirstDuskMeshes } from "./firstDuskPage";

//  The column's smoke loads after the first frame, so this file fails its
//  load and reads what the page does; a load still on its way is
//  FirstDuskLoading.test.tsx's, and a body that throws once loaded is
//  FirstDuskDrawFails.test.tsx's.
vi.mock("../../src/night/ColumnBody", () => {
    throw new Error("The column's code failed to load.");
});

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
    await unmount?.();
    unmount = undefined;
});

describe("the column whose smoke fails to load", () => {
    it("stops the page with an error that says so and asks for a reload, rather than holding it for good or playing it with a plain column", async () => {
        const thrown: unknown[] = [];
        const meshes = await readFirstDuskMeshes(
            (mounted) => {
                unmount = mounted;
            },
            (error) => thrown.push(error),
        );
        expect(thrown).toHaveLength(1);
        const [error] = thrown;
        expect(error).toBeInstanceOf(Error);
        expect((error as Error).name).toBe("ColumnLoadError");
        expect((error as Error).message).toMatch(/could not load.*Reload/);
        expect(
            meshes.some(({ name }) => name === "first-dusk-plain-column"),
        ).toBe(false);
    }, 30_000);
});
