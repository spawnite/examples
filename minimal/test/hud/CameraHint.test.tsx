import { act, render, screen } from "@testing-library/react";
import {
    CameraTrait,
    controls,
    InputType,
    WorldProvider,
} from "@spawnite/engine";
import { holdKey } from "@spawnite/engine/testing/page";
import {
    noteWorldChanged,
    setTraitForTest,
    test,
    type WritableWorld,
} from "@spawnite/engine/testing";
import { afterEach, expect, vi } from "vitest";
import { game } from "../../src/game";
import { CameraHint } from "../../src/hud/CameraHint";

const it = test.extend("plugins", () => game.plugins);
const pointer = vi.hoisted(() => ({ isTouch: false, isGamepad: false }));

vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useCoarsePointer: () => pointer.isTouch,
    usePreferredInput: () =>
        pointer.isGamepad ? InputType.Gamepad : InputType.KeyboardAndMouse,
}));

afterEach(() => {
    pointer.isTouch = false;
    pointer.isGamepad = false;
});

function renderHint(world: WritableWorld) {
    return render(
        <WorldProvider world={world}>
            <CameraHint />
        </WorldProvider>,
    );
}

it("follows the camera lock without waiting for a key press", ({ world }) => {
    const camera = world.spawn(CameraTrait({ lockToggle: true }));
    const page = renderHint(world);
    expect(screen.getByText("Left Shift")).toBeVisible();
    expect(screen.getByText("Off")).toBeVisible();
    expect(screen.getByText("Drag right button")).toBeVisible();
    expect(screen.getByText("Scroll")).toBeVisible();

    act(() => {
        setTraitForTest(camera, CameraTrait, { locked: true });
        noteWorldChanged(world);
    });
    expect(screen.getByText("On")).toBeVisible();
    expect(screen.getByText("Move mouse")).toBeVisible();
    expect(screen.queryByText("Off")).toBeNull();
    page.unmount();
});

it("shows how to look in first person with the lock off", ({ world }) => {
    world.spawn(CameraTrait({ lockToggle: true, firstPersonView: true }));
    const page = renderHint(world);
    expect(screen.getByText("Move mouse")).toBeVisible();
    expect(screen.getByText("Off")).toBeVisible();
    page.unmount();
});

it("names the zoom keys when the game replaces the wheel", async ({
    createGame,
}) => {
    const remapped = await createGame({
        plugins: [
            ...game.plugins,
            controls({ keys: { zoomIn: ["Equal"], zoomOut: ["Minus"] } }),
        ],
        scene: () => undefined,
    });
    //  Install this world's bindings as the page does.
    holdKey(remapped, "Equal");
    const page = renderHint(remapped.world);
    expect(screen.queryByText("Scroll")).toBeNull();
    expect(screen.getByText("=")).toBeVisible();
    expect(screen.getByText("-")).toBeVisible();
    page.unmount();
});

it("leaves out a disabled lock shortcut", ({ world }) => {
    world.spawn(CameraTrait({ lockToggle: false }));
    const page = renderHint(world);
    expect(screen.queryByText("Left Shift")).toBeNull();
    expect(screen.getByText("Drag right button")).toBeVisible();
    page.unmount();
});

it("names a phone's gestures without a keyboard shortcut", ({ world }) => {
    pointer.isTouch = true;
    world.spawn(CameraTrait({ lockToggle: true }));
    const page = renderHint(world);
    expect(screen.getByText("Drag to look")).toBeVisible();
    expect(screen.getByText("Pinch to zoom")).toBeVisible();
    expect(page.container.querySelector("kbd")).toBeNull();
    page.unmount();
});

it.for([{ isTouch: false }, { isTouch: true }])(
    "names the right stick alone on a gamepad, with a touch screen: $isTouch",
    ({ isTouch }, { world }) => {
        pointer.isTouch = isTouch;
        pointer.isGamepad = true;
        world.spawn(CameraTrait({ lockToggle: true }));
        const page = renderHint(world);
        expect(screen.getByText("Right stick")).toBeVisible();
        //  A phone hides the label beside a touch prompt alone, by its class,
        //  since jsdom applies no media query.
        expect(screen.getByText("Look")).not.toHaveClass(
            "pointer-coarse:hidden",
        );
        expect(screen.queryByText("Drag right button")).toBeNull();
        expect(screen.queryByText("Scroll")).toBeNull();
        expect(screen.queryByText("Left Shift")).toBeNull();
        expect(screen.queryByText("Drag to look")).toBeNull();
        page.unmount();
    },
);
