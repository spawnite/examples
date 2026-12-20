// @vitest-environment node
import { create } from "@react-three/test-renderer";
import { act } from "react";
import { expect, it, vi } from "vitest";
import { HomeFadeViews, WarmFadeTwins } from "../../src/home/HomeFadeViews";

//  The sweep's drawing code loads after the first load, so this file holds
//  it on its way and reads the page's loading screen meanwhile; its failure
//  is fadeLoadFails.test.tsx's.

/** The drawing code's landing, which the test lets through. */
const landing = vi.hoisted(() => {
    let land: (() => void) | undefined;
    const landed = new Promise<void>((resolve) => {
        land = resolve;
    });
    return { landed, land: () => land?.() };
});

vi.mock("../../src/home/HomeFadeDraw", async () => {
    await landing.landed;
    return {
        SweepGrounds: () => null,
        WarmFadeTwins: () => null,
        listWarmParts: () => true,
        wearTwins: () => undefined,
    };
});

/** Each loading hold's name and whether it holds, as its views last set
 *  it. */
const holds = vi.hoisted(() => new Map<string, boolean>());

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useLoadingHold: (name: string, isHolding: boolean) => {
        holds.set(name, isHolding);
    },
}));

it("holds the loading screen until the sweep's drawing code lands, then lets it go", async () => {
    const renderer = await create(
        <>
            <HomeFadeViews />
            <WarmFadeTwins />
        </>,
    );
    expect(holds.get("home sweep ground")).toBe(true);
    expect(holds.get("home sweep warm copies")).toBe(true);
    await act(async () => {
        landing.land();
        await landing.landed;
    });
    //  The import's own promise settles after the mock's.
    await act(async () => {
        await new Promise((settle) => setTimeout(settle, 0));
    });
    expect(holds.get("home sweep ground")).toBe(false);
    expect(holds.get("home sweep warm copies")).toBe(false);
    await act(() => renderer.unmount());
});
