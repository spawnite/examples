// @vitest-environment node
import { expect, it } from "vitest";
import { ashenGaits } from "../../src/weapons/ashenModel";

//  The herd draws a common's loops from the entries `readLocomotion` writes.
//  Through a fade between two modes, a clip both share is listed once for
//  each moment it plays at, so the herd would meet one clip twice. The
//  common's modes share none.

it("plays no clip in two of the common's modes", () => {
    const modes = new Map<string, string>();
    for (const { mode, clip } of ashenGaits) {
        expect(modes.get(clip) ?? mode).toBe(mode);
        modes.set(clip, mode);
    }
});
