// @vitest-environment node
import { create } from "@react-three/test-renderer";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { DeepBankView } from "../../src/deep/DeepBankView";
import { Caught } from "../caught";

//  The bank's drawing code loads after the first load, so this file fails
//  its load and reads what the page does; a load that lands is
//  deepBankLoads.test.tsx's.

vi.mock("../../src/deep/DeepBankDraw", () => {
    throw new Error("The bank's code failed to load.");
});

it("stops the page with an error that says so and asks for a reload, rather than holding it for good", async () => {
    const thrown: unknown[] = [];
    const quiet = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
    const renderer = await create(
        <Caught onError={(error) => thrown.push(error)}>
            <DeepBankView />
        </Caught>,
    );
    await act(async () => {
        await new Promise((settle) => setTimeout(settle, 0));
    });
    quiet.mockRestore();
    expect(thrown).toHaveLength(1);
    const [error] = thrown;
    expect((error as Error).name).toBe("DeepBankLoadError");
    expect((error as Error).message).toMatch(/could not load.*Reload/);
    await act(() => renderer.unmount());
});
