// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFirstDuskMeshes } from "./firstDuskPage";

//  The column's smoke loads, then throws as it draws: the page must not
//  play on with the plain column, which hides differently over head
//  height. A load that fails is FirstDuskLoadFails.test.tsx's.
vi.mock("../../src/night/ColumnBody", () => ({
    ColumnBody: () => {
        throw new Error("The smoke threw as it drew.");
    },
    //  The load's hidden copies draw nothing here.
    WarmColumnLooks: () => null,
}));

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
    await unmount?.();
    unmount = undefined;
});

describe("the column whose smoke throws once loaded", () => {
    it("lets the throw reach the game's failure screen and stands no plain column in its place", async () => {
        const thrown: unknown[] = [];
        const meshes = await readFirstDuskMeshes(
            (mounted) => {
                unmount = mounted;
            },
            (error) => thrown.push(error),
        );
        expect(thrown.map((error) => (error as Error).message)).toEqual([
            "The smoke threw as it drew.",
        ]);
        expect(
            meshes.some(({ name }) => name === "first-dusk-plain-column"),
        ).toBe(false);
    }, 30_000);
});
