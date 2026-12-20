// @vitest-environment node
import { create } from "@react-three/test-renderer";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { HomeFadeViews } from "../../src/home/HomeFadeViews";
import { Caught } from "../caught";

//  The sweep's drawing code loads after the first load, so this file fails
//  its load and reads what the page does; a load still on its way is
//  fadeLoading.test.tsx's.

vi.mock("../../src/home/HomeFadeDraw", () => {
    throw new Error("The sweep's code failed to load.");
});

it("stops the page with an error that says so and asks for a reload, rather than holding it for good", async () => {
    const thrown: unknown[] = [];
    const quiet = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
    const renderer = await create(
        <Caught onError={(error) => thrown.push(error)}>
            <HomeFadeViews />
        </Caught>,
    );
    await act(async () => {
        await new Promise((settle) => setTimeout(settle, 0));
    });
    quiet.mockRestore();
    expect(thrown).toHaveLength(1);
    const [error] = thrown;
    expect((error as Error).name).toBe("HomeFadeLoadError");
    expect((error as Error).message).toMatch(/could not load.*Reload/);
    await act(() => renderer.unmount());
});
