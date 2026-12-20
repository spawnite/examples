// @vitest-environment node
import { expect, it } from "vitest";
import {
    groundMapMiddle,
    paintGroundMap,
} from "../../../src/views/venue/groundMap";

it("keeps contact at a narrow post but ignores flat pieces lying on the beach", () => {
    function peakAlpha(height: number, width = 0.1) {
        const z = groundMapMiddle;
        const paint = paintGroundMap(
            [],
            [0, 0, z, width, 0, z, 0, height, z],
            [],
        );
        let next = paint.next();
        while (!next.done) next = paint.next();
        const data = next.value;
        let peak = 0;
        for (let index = 3; index < data.length; index += 4)
            peak = Math.max(peak, data[index] ?? 0);
        return peak;
    }
    expect(peakAlpha(0)).toBe(0);
    expect(peakAlpha(3)).toBe(255);
    expect(peakAlpha(3, 6)).toBeLessThan(255);
});
