// @vitest-environment jsdom
import { expect, it } from "vitest";
import {
    holdThumb,
    readThumb,
    releaseThumb,
} from "../../../src/market/controls/thumb";

it("keeps the side a price slides to for the whole drag", () => {
    const middle = window.innerWidth / 2;
    holdThumb({ x: middle - 1, y: 600 });
    expect(readThumb().side).toBe(1);
    holdThumb({ x: middle + 40, y: 600 });
    expect(readThumb().side).toBe(1);
    releaseThumb();
    expect(readThumb().side).toBe(1);
    holdThumb({ x: middle + 40, y: 600 });
    expect(readThumb().side).toBe(-1);
    releaseThumb();
});
