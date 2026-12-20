// @vitest-environment node
import { create } from "@react-three/test-renderer";
import { WorldProvider } from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { act } from "react";
import { expect, vi } from "vitest";
//  The kit first, as the game loads it: the views import it in a cycle.
import "../../src/home/kit";
import { HomeTool } from "../../src/home/HomeTool";
import { Caught } from "../caught";

//  The hammer's preview materials load after the first load
//  (`test/build.test.ts`), so this file fails that load and reads what the
//  page does; a load still on its way is hammerLoading.test.tsx's.

vi.mock("../../src/home/HammerDraw", () => {
    throw new Error("The hammer's code failed to load.");
});

it("stops the page with an error that says so and asks for a reload", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const thrown: unknown[] = [];
    const quiet = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
    const renderer = await create(
        <Caught onError={(error) => thrown.push(error)}>
            <WorldProvider world={world}>
                <HomeTool />
            </WorldProvider>
        </Caught>,
    );
    await act(async () => {
        await new Promise((settle) => setTimeout(settle, 0));
    });
    quiet.mockRestore();
    expect(thrown).toHaveLength(1);
    const [error] = thrown;
    expect((error as Error).name).toBe("HammerDrawLoadError");
    expect((error as Error).message).toMatch(/could not load.*Reload/);
    await act(() => renderer.unmount());
});
