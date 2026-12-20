// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";

const afterLoading = vi.hoisted(() => vi.fn<(run: () => void) => void>());
vi.mock("@spawnite/engine", () => ({ runAfterLoadingScreen: afterLoading }));

afterEach(() => {
    vi.unstubAllGlobals();
});

it("warms Practice art only after Home loads and keeps it across return visits", async () => {
    const started: string[] = [];
    vi.stubGlobal(
        "Image",
        class {
            src = "";
            fetchPriority = "auto";
            decode() {
                expect(this.fetchPriority).toBe("low");
                started.push(this.src);
                return Promise.resolve();
            }
        },
    );
    const { posters, preloadPracticePosters } =
        await import("../../../src/hud/practice/tileKind");
    expect(started).toEqual([]);
    expect(afterLoading).not.toHaveBeenCalled();
    preloadPracticePosters();
    expect(afterLoading).toHaveBeenCalledOnce();
    afterLoading.mock.calls[0]?.[0]();
    preloadPracticePosters();
    expect(afterLoading).toHaveBeenCalledOnce();
    expect(started).toEqual(Object.values(posters));
});
