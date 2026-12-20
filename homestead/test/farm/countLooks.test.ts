// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { paintTextureImage } from "../../src/kits/diorama-village/textureImage";
import { preloadCountLooks, readCount } from "../../src/farm/countLooks";
import { FarmItem } from "../../src/farm/items";
import { farmPickups } from "../../src/farm/Pickups";

vi.mock("../../src/kits/diorama-village/textureImage", () => ({
    paintTextureImage: vi.fn(() => "data:image/png;base64,"),
}));

afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

//  One case, since the looks a run paints stay painted for the module's
//  life, whatever order the cases run in.
it("paints one count look a spare turn, on a page with or without idle callbacks, until every look is painted", () => {
    const paint = vi.mocked(paintTextureImage);
    const counts = Object.keys(farmPickups).length;

    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    const cancel = preloadCountLooks();
    expect(paint).not.toHaveBeenCalled();
    vi.advanceTimersToNextTimer();
    expect(paint).toHaveBeenCalledTimes(1);
    vi.advanceTimersToNextTimer();
    expect(paint).toHaveBeenCalledTimes(2);
    cancel();
    vi.runAllTimers();
    expect(paint).toHaveBeenCalledTimes(2);

    const turns: (() => void)[] = [];
    vi.stubGlobal("requestIdleCallback", (run: () => void) => turns.push(run));
    vi.stubGlobal("cancelIdleCallback", () => undefined);
    preloadCountLooks();
    for (let painted = 3; painted <= counts; painted += 1) {
        turns.shift()?.();
        expect(paint).toHaveBeenCalledTimes(painted);
    }
    expect(turns).toHaveLength(0);
    readCount(FarmItem.Wheat);
    expect(paint).toHaveBeenCalledTimes(counts);
});
