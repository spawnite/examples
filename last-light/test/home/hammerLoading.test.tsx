// @vitest-environment node
import { create } from "@react-three/test-renderer";
import { WorldProvider } from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { act } from "react";
import { expect, vi } from "vitest";
import { HomeTool, loadHammerDraw } from "../../src/home/HomeTool";
import { useHammer } from "../../src/home/toolStore";

//  The hammer's preview materials load when it first comes out, after the
//  first load. Till they land, the hammer keeps
//  its click, so a click is never a world action, and its line says it is
//  loading; a stow and a re-equip while the load waits change neither.

const load = vi.hoisted(() => {
    let land: (() => void) | undefined;
    const landed = new Promise<void>((resolve) => (land = resolve));
    return { landed, land: () => land?.(), claims: 0 };
});

vi.mock("../../src/home/HammerDraw", async (importOriginal) => {
    await load.landed;
    return importOriginal();
});

vi.mock("@spawnite/engine/core", async (importOriginal) => {
    const core = await importOriginal<typeof import("@spawnite/engine/core")>();
    return {
        ...core,
        registerClickClaim: (
            ...args: Parameters<typeof core.registerClickClaim>
        ) => {
            load.claims++;
            const release = core.registerClickClaim(...args);
            return () => {
                load.claims--;
                release();
            };
        },
    };
});

it("keeps the click and says it is loading till the preview lands, through a stow and a re-equip", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const equip = () =>
        create(
            <WorldProvider world={world}>
                <HomeTool />
            </WorldProvider>,
        );
    let renderer = await equip();
    expect(load.claims).toBe(1);
    expect(useHammer.getState().isLoading).toBe(true);
    //  Stowed while the load waits: the claim goes with the hammer.
    await act(() => renderer.unmount());
    expect(load.claims).toBe(0);
    renderer = await equip();
    expect(load.claims).toBe(1);
    expect(useHammer.getState().isLoading).toBe(true);
    load.land();
    await act(() => loadHammerDraw());
    expect(useHammer.getState().isLoading).toBe(false);
    expect(load.claims).toBe(1);
    await act(() => renderer.unmount());
    expect(load.claims).toBe(0);
});
