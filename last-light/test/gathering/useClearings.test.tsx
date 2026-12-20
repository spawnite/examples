// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { useLoading, WorldProvider } from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { afterEach, expect } from "vitest";
import {
    useClearings,
    type HeldClearings,
} from "../../src/gathering/useClearings";
import { spawnTestLantern } from "../group/fixtures";

//  Which homes' lands a page reads as planted while it watched: none while
//  it loads, as a welcome brings every home standing, and every new one
//  once it plays, whoever planted it, so the clearing's view can ask
//  whether this page plays its planting.

afterEach(() => useLoading.setState({ ready: false }));

it("reads no land fresh while the page loads, and a home planted once it plays fresh at once, however soon after the view mounts", async ({
    createTestWorld,
}) => {
    const { world } = createTestWorld();
    const seen: HeldClearings[] = [];
    function Watch() {
        seen.push(useClearings());
        return null;
    }
    const page = await create(
        <WorldProvider world={world}>
            <Watch />
        </WorldProvider>,
    );
    try {
        await act(async () => {
            spawnTestLantern(world, { position: [0, 0, 0], planter: "ada" });
        });
        await act(() => page.advanceFrames(1, 1 / 60));
        expect(seen.at(-1)?.clearings).toHaveLength(1);
        expect(seen.at(-1)?.fresh).toEqual([]);

        useLoading.setState({ ready: true });
        await act(async () => {
            spawnTestLantern(world, { position: [60, 0, 0], planter: "bo" });
        });
        await act(() => page.advanceFrames(1, 1 / 60));
        expect(seen.at(-1)?.clearings).toHaveLength(2);
        expect(seen.at(-1)?.fresh).toEqual([
            expect.objectContaining({ x: 60, z: 0 }),
        ]);
    } finally {
        await page.unmount();
    }
});
