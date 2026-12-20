// @vitest-environment jsdom
import {
    GamepadButton,
    InputType,
    readGamepadGlyph,
    readKeyLabel,
    useGamepadFamily,
    type KeyCode,
} from "@spawnite/engine";
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ScreenGlyph, ScreenPress } from "../../../src/hud/carShop/glyphs";
import { KeyHints } from "../../../src/hud/kit/menu";
import { MenuGlyph, MenuPress } from "../../../src/hud/kit/menu/press";

//  Each Back hint draws the engine's `cancel` where the page binds it, as
//  a game's `controls()` moves it, and nothing on a device with none.

const bound = vi.hoisted(() => ({
    keys: [] as string[],
    gamepad: [] as string[],
    device: "keyboard" as string,
}));

vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        readBoundKeys: (action: { name: string }) =>
            action.name === engine.engineActions.cancel.name
                ? bound.keys
                : engine.readBoundKeys(action as never),
        readBoundButtons: (action: { name: string }) =>
            action.name === engine.engineActions.cancel.name
                ? bound.gamepad
                : engine.readBoundButtons(action as never),
        usePreferredInput: () => bound.device,
    };
});

afterEach(() => {
    bound.keys = [];
    bound.gamepad = [];
    bound.device = "keyboard";
});

/** The three Back hints, the menu kit's glyph and hint row, and the
 *  shop's. */
function renderBackHints() {
    return render(
        <>
            <MenuGlyph press={MenuPress.Back} />
            <KeyHints hints={[{ press: MenuPress.Back, label: "Back" }]} />
            <ScreenGlyph press={ScreenPress.Back} />
        </>,
    );
}

/** The pad glyph's label for `button`, in the family of the pad in hand. */
function readPadLabel(button: GamepadButton) {
    let label = "";
    function Probe() {
        label = readGamepadGlyph(button, useGamepadFamily()).label;
        return null;
    }
    render(<Probe />).unmount();
    return label;
}

describe("the Back hints", () => {
    it("name the key cancel moves to, on a keyboard", () => {
        bound.keys = ["KeyG" satisfies KeyCode];
        const { container } = renderBackHints();

        const caps = [...container.querySelectorAll("kbd")];
        expect(caps).toHaveLength(3);
        for (const cap of caps)
            expect(cap.textContent).toBe(readKeyLabel("KeyG"));
    });

    it("name the pad button cancel moves to, on a pad", () => {
        bound.device = InputType.Gamepad;
        bound.gamepad = [GamepadButton.North];
        const north = readPadLabel(GamepadButton.North);
        const { container } = renderBackHints();

        const caps = [...container.querySelectorAll("kbd")];
        expect(caps).toHaveLength(3);
        for (const cap of caps)
            expect(cap.getAttribute("aria-label")).toBe(north);
    });

    it("draw nothing on a device cancel has no control on", () => {
        bound.gamepad = [GamepadButton.East];
        const { container } = renderBackHints();

        expect(container.querySelector("kbd")).toBeNull();
    });
});
