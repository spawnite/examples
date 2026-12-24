// @vitest-environment jsdom
import { MarketSite } from "../../../src/market/market";
import { expect, it, onTestFinished, vi } from "vitest";
import {
    columns,
    readSignVariant,
    paintPictures,
    rows,
} from "../../../src/market/guidance/pictures";

it("keeps the press count separator within the picture sheet alongside the shop signs", () => {
    // jsdom has no painter. Use the real sheet layout and skip only the strokes.
    const paint = new Proxy<CanvasRenderingContext2D>(Object.create(null), {
        get: () => () => undefined,
    });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(paint);
    vi.stubGlobal("Path2D", class {});
    onTestFinished(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });
    const sheet = paintPictures()!;
    onTestFinished(() => sheet.map.dispose());
    for (const site of Object.values(MarketSite)) {
        const start = sheet.cells.get(site)!;
        const end = start + readSignVariant(site, 4) * 2 + 1;
        expect(end).toBeLessThan(columns * rows);
        expect(Math.floor(end / columns)).toBe(Math.floor(start / columns));
    }
    expect(sheet.cells.get("/")).toBeLessThan(columns * rows);
});
