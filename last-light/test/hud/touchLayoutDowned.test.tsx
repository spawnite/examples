// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import {
    readyRendererForTest,
    type TapProps,
    type TouchControlsProps,
} from "@spawnite/engine";
import { it } from "@spawnite/engine/testing";
import { beforeEach, expect, vi } from "vitest";
import { TouchLayout } from "../../src/hud/TouchLayout";
import { homes } from "../../src/home/home.plugin";
import { lanterns } from "../../src/lantern/lanterns.plugin";

const tools = [homes.actions.hammer.name, lanterns.actions.plant.name];
const map = lanterns.actions.map.name;

//  A knocked-out keeper walks, turns and fires nothing, so the phone's
//  controls go while down: the engine's sticks and buttons, the hammer and
//  the lantern, which would otherwise lift the knockout screen off a short
//  screen. The map stays in the corner.

const page = vi.hoisted(() => ({
    isDowned: false,
    controls: [] as boolean[],
    taps: [] as string[],
}));

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useCoarsePointer: () => true,
    useCharacter: () => undefined,
    useWorldRead: () => [],
    Hud: ({ children }: { children: unknown }) => children,
    Views: ({ children }: { children: unknown }) => children,
    Panel: ({ children }: { children: unknown }) => children,
    TouchControls: ({ hidden }: TouchControlsProps) => {
        page.controls.push(hidden === true);
        return null;
    },
    Tap: ({ input }: TapProps) => {
        if (input) page.taps.push(input.name);
        return null;
    },
}));
vi.mock("../../src/deep/isDowned", () => ({
    useIsDowned: () => page.isDowned,
}));

beforeEach(() => {
    page.controls.length = 0;
    page.taps.length = 0;
});

async function mountLayout() {
    await readyRendererForTest();
    const renderer = await create(<TouchLayout />);
    await act(() => renderer.unmount());
}

it("draws the engine's controls and the tools' row while standing", async () => {
    page.isDowned = false;
    await mountLayout();
    expect(page.controls).toEqual([false]);
    expect(page.taps).toEqual(expect.arrayContaining([...tools, map]));
});

it("hides the engine's controls and the hammer and the lantern while knocked out, and keeps the map", async () => {
    page.isDowned = true;
    await mountLayout();
    expect(page.controls).toEqual([true]);
    for (const tool of tools) expect(page.taps).not.toContain(tool);
    expect(page.taps).toContain(map);
});
