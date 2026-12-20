// @vitest-environment node
import type { Material } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFirstDuskMeshes } from "./firstDuskPage";

/** A load that never lands, made before the mock that throws it. */
const neverLands = vi.hoisted(() => new Promise<never>((land) => void land));

//  The column's smoke loads after the first frame, so this file stands a
//  body that suspends for good and reads what stands in its place; its
//  failure is FirstDuskLoadFails.test.tsx's.
vi.mock("../../src/night/ColumnBody", () => ({
    ColumnBody: () => {
        //  Suspends for good, as a body whose code has not landed does.
        throw neverLands;
    },
    //  The load's hidden copies draw nothing here.
    WarmColumnLooks: () => null,
}));

let unmount: (() => Promise<void>) | undefined;
afterEach(async () => {
    await unmount?.();
    unmount = undefined;
});

/** The page's meshes after its first bell. */
async function readColumn() {
    return await readFirstDuskMeshes((mounted) => {
        unmount = mounted;
    });
}

describe("the column before its smoke loads", () => {
    it("stands as a plain opaque column while the smoke's code loads", async () => {
        const meshes = await readColumn();
        const plain = meshes.find(
            ({ name }) => name === "first-dusk-plain-column",
        );
        if (!plain) throw new Error("No plain column stands.");
        expect((plain.material as Material).transparent).toBe(false);
    }, 30_000);
});
