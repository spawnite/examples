// @vitest-environment node
import { expect, it, vi } from "vitest";
import { readKeptByRoot, type KeptByRoot } from "../../src/woodsman/grip";

//  `WoodsmanTool.tsx` keeps the keeper's right-hand fingers this way across
//  his poses; the engine's `afterPose.test.ts` pins that a body hands its
//  callbacks one root handle over its poses and a new one as its model
//  swaps.

it("keeps a read across poses of one root, and reads it again on a new root, as a keeper's model swaps", () => {
    const kept: KeptByRoot<string> = { root: null, value: null };
    const first = {};
    const second = {};
    const read = vi.fn(() => `fingers ${read.mock.calls.length}`);

    expect(readKeptByRoot(kept, first, read)).toBe("fingers 1");
    expect(readKeptByRoot(kept, first, read)).toBe("fingers 1");
    expect(read).toHaveBeenCalledTimes(1);

    expect(readKeptByRoot(kept, second, read)).toBe("fingers 2");
    expect(readKeptByRoot(kept, second, read)).toBe("fingers 2");
    expect(read).toHaveBeenCalledTimes(2);
});

it("keeps a body with no fingers as none until its root changes", () => {
    const kept: KeptByRoot<string> = { root: null, value: null };
    const root = {};
    const read = vi.fn((): string | null => null);
    expect(readKeptByRoot(kept, root, read)).toBeNull();
    expect(readKeptByRoot(kept, root, read)).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
});
