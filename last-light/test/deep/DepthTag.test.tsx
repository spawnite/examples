// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { WorldProvider } from "@spawnite/engine";
import { drainEvents } from "@spawnite/engine/testing";
import { DepthTag } from "../../src/deep/DepthTag";
import { openDeep, type DeepScene } from "./scene";

//  The day row's depth tag: the depth the local player stands in, for as
//  long as they stand there, and nothing inside the line.

//  The meadow is 100 m across, short of the forest edge's line, so its west
//  half stands in as the Deep, Deep 2 from 30 m west;
//  test/gathering/bands.test.ts reads the real bands.
vi.mock("../../src/gathering/bands", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../src/gathering/bands")>()),
    readBand: (x: number) => (x < -30 ? 2 : x < 0 ? 1 : 0),
}));

//  The meadow mounted in jsdom takes seconds on a cold worker.
const timeout = 30_000;

/** Steps `deepScene` and hands its events to the page's views. */
function step(deepScene: DeepScene, seconds: number) {
    act(() => {
        deepScene.step(seconds);
        drainEvents(deepScene.world);
    });
}

describe("the depth tag", () => {
    it(
        "names the depth the player stands in, from a spawn on, and nothing in the bowl",
        { timeout },
        async () => {
            const deepScene = await openDeep();
            const ada = deepScene.join("ada", -31, 0);
            const view = render(
                <WorldProvider world={deepScene.world}>
                    <DepthTag />
                </WorldProvider>,
            );
            onTestFinished(view.unmount);
            const moveTo = (x: number) =>
                act(() => deepScene.moveTo(ada.character, x, 0));
            step(deepScene, 0.2);
            //  A spawn past an edge reads its depth at once.
            expect(view.queryByText("Deep 2")).not.toBeNull();
            moveTo(-1);
            expect(view.queryByText("Deep 1")).not.toBeNull();
            expect(view.queryByText("Deep 2")).toBeNull();
            //  It stays while the player does.
            step(deepScene, 30);
            expect(view.queryByText("Deep 1")).not.toBeNull();
            moveTo(1);
            expect(view.queryByText(/Deep/)).toBeNull();
        },
    );
});
