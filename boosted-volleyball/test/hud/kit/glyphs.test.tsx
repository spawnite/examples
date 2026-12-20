// @vitest-environment jsdom
import { AxisDirection, GamepadButton, InputType } from "@spawnite/engine";
import { pageAction } from "@spawnite/engine/core";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { driving } from "../../../src/car/inputs";
import { InputGlyph, KeyCap, PadGlyph } from "../../../src/hud/kit/glyphs";

//  The glyph family: a key cap, a mouse with its button, and a pad's
//  button by its shape. The engine's prompt, which picks the binding and
//  the device, draws as a cap that names its input, its end and its class,
//  so the test reads what each glyph handed it.
const preferred = vi.hoisted(() => ({ input: "keyboard-and-mouse" as string }));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...actual,
        usePreferredInput: () => preferred.input,
        InputPrompt: ({
            input,
            direction,
            className,
        }: {
            input: { name: string };
            direction?: string;
            className?: string;
        }) => (
            <kbd className={className} data-direction={direction}>
                {input.name}
            </kbd>
        ),
    };
});

afterEach(() => {
    cleanup();
    preferred.input = InputType.KeyboardAndMouse;
});

const set = {
    ...pageAction({ keys: ["KeyF"], gamepad: [GamepadButton.LeftShoulder] }),
    name: "balls.set",
};

describe("InputGlyph", () => {
    it("hands an input to the engine's prompt, skinned, in one run", () => {
        const { container } = render(<InputGlyph input={set} />);
        const cap = container.querySelector("kbd");
        expect(cap?.textContent).toBe("balls.set");
        expect(cap?.className).toContain("ss-glyph");
        expect(container.firstElementChild?.className).toContain(
            "ss-glyph-run",
        );
    });

    it("passes an axis's end to the prompt", () => {
        const { container } = render(
            <InputGlyph
                input={driving.inputs.throttle}
                direction={AxisDirection.Positive}
            />,
        );
        expect(
            container.querySelector("kbd")?.getAttribute("data-direction"),
        ).toBe(AxisDirection.Positive);
    });

    it("joins a list of inputs with or, both ends of one axis included", () => {
        const errors = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);
        const { container } = render(
            <InputGlyph
                input={[
                    { input: set },
                    {
                        input: driving.inputs.throttle,
                        direction: AxisDirection.Negative,
                    },
                    {
                        input: driving.inputs.throttle,
                        direction: AxisDirection.Positive,
                    },
                ]}
            />,
        );
        const run = container.querySelector(".ss-glyph-run");
        expect(
            [...(run?.querySelectorAll("kbd") ?? [])].map((cap) =>
                cap.getAttribute("data-direction"),
            ),
        ).toEqual([null, AxisDirection.Negative, AxisDirection.Positive]);
        expect(run?.querySelectorAll(".ss-glyph-or")).toHaveLength(2);
        expect(errors).not.toHaveBeenCalled();
        errors.mockRestore();
    });
});

describe("the glyphs by themselves", () => {
    it("names a key by its place on the keyboard, and widens a word", () => {
        const { container } = render(
            <>
                <KeyCap code="KeyF" />
                <KeyCap code="ShiftLeft" />
            </>,
        );
        const [letter, word] = container.querySelectorAll("kbd");
        expect(letter?.textContent).toBe("F");
        expect(letter?.className).not.toContain("is-wide");
        expect(word?.textContent).toBe("Left Shift");
        expect(word?.className).toContain("is-wide");
    });

    it.each([
        ["MouseLeft", "is-mouse-left", "Left mouse button"],
        ["MouseRight", "is-mouse-right", "Right mouse button"],
        ["MouseMiddle", "is-mouse-middle", "Middle mouse button"],
        ["MouseBack", "is-mouse-back", "Back mouse button"],
        ["MouseForward", "is-mouse-forward", "Forward mouse button"],
    ] as const)(
        "draws %s as the mouse with its button",
        (code, shape, label) => {
            const { container } = render(<KeyCap code={code} />);
            const cap = container.querySelector("kbd");
            expect(cap?.className).toContain(`is-mouse ${shape}`);
            expect(cap?.getAttribute("aria-label")).toBe(label);
        },
    );

    it.each([
        [GamepadButton.South, "is-face", "A"],
        [GamepadButton.LeftShoulder, "is-bumper", "LB"],
        [GamepadButton.RightTrigger, "is-trigger", "RT"],
    ])("draws %s as its shape", (button, shape, text) => {
        const { container } = render(<PadGlyph control={button} />);
        const glyph = container.querySelector("kbd");
        expect(glyph?.className).toContain(shape);
        expect(glyph?.textContent).toBe(text);
    });

    it("draws the menu button by its symbol, named for a screen reader", () => {
        const { container } = render(
            <PadGlyph control={GamepadButton.Start} />,
        );
        const glyph = container.querySelector("kbd");
        expect(glyph?.className).toContain("is-system");
        expect(glyph?.getAttribute("aria-label")).toBe("Menu button");
        expect(glyph?.querySelector("svg")).not.toBeNull();
    });
});
