// @vitest-environment jsdom
import { act, create } from "@react-three/test-renderer";
import { fireEvent } from "@testing-library/react";
import { readyRendererForTest, WorldProvider } from "@spawnite/engine";
import { it, type CreateTestWorld } from "@spawnite/engine/testing";
import { afterEach, expect } from "vitest";
import { game } from "../../src/game";
import { buildTabs } from "../../src/home/palette";
import { WheelPresses } from "../../src/home/WheelPresses";
import {
    closeBuildWheel,
    openBuildWheel,
    useBuildWheel,
} from "../../src/home/wheel";

//  The hammer's wheel on the keys, and as the page loses the player.

const undo: (() => unknown)[] = [];

afterEach(async () => {
    for (const each of undo.splice(0).reverse()) await each();
    closeBuildWheel();
});

/** The wheel's presses over a world, the wheel open and held. */
async function openWheel(createTestWorld: CreateTestWorld) {
    const made = createTestWorld({ plugins: game.plugins });
    await readyRendererForTest();
    const view = await create(
        <WorldProvider world={made.world}>
            <WheelPresses />
        </WorldProvider>,
    );
    undo.push(() => act(() => view.unmount()));
    act(() => openBuildWheel(buildTabs[0], false));
}

it("changes the tab on a number key", async ({ createTestWorld }) => {
    await openWheel(createTestWorld);

    act(() => void fireEvent.keyDown(window, { code: "Digit2" }));

    expect(useBuildWheel.getState().tab).toBe(buildTabs[1]);
});

it("closes on a blur, as the platform's menu opening sends, picking nothing", async ({
    createTestWorld,
}) => {
    await openWheel(createTestWorld);

    act(() => void fireEvent.blur(window));

    expect(useBuildWheel.getState().isOpen).toBe(false);
});
