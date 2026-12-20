import {
    GamepadButton,
    GamepadStick,
    InputPrompt,
    InputType,
    readGamepadGlyph,
    readKeyLabel,
    Text,
    useGamepadFamily,
    usePreferredInput,
    type GamepadAxis,
    type InputPromptProps,
    type KeyCode,
} from "@spawnite/engine";
import { Fragment, type ReactNode } from "react";

//  The game's glyph family: a light key cap, a mouse with its button in
//  ink, and a pad's control by its shape. An input's glyph is the engine's
//  `InputPrompt`, which reads the game's binding, follows the device the
//  player used last, and names the code on its cap in `data-key-code`, so
//  kit.css skins the cap, draws a mouse for a mouse button, and skins the
//  pad badge by its `data-gamepad-glyph`.

/** One prompt the glyph draws: the input, and an axis's one end. */
export type GlyphInput = InputPromptProps;

/** What `InputGlyph` takes: one input as `InputPrompt` takes it, or a list
 *  of them, joined with "or". */
export type InputGlyphProps =
    | (InputPromptProps & { className?: string })
    | {
          input: readonly GlyphInput[];
          className?: string;
          direction?: never;
          /** What stands between two inputs of the list, "or" by default. */
          separator?: string;
      };

/** An input's glyph for the device in hand, as `<InputPrompt>` draws it
 *  in the game's skin, with a mouse drawn for a mouse button; a list of
 *  inputs joins with "or". One run holds it, sized by its font size, and
 *  `className` styles the run. Each prompt shows its first binding by
 *  default. Set `bindings="all"` to show every binding of that input. */
export function InputGlyph(props: InputGlyphProps) {
    if (isGlyphList(props.input))
        return (
            <Text className={join("ss-glyph-run", props.className)}>
                {props.input.map((each, index) => (
                    <Fragment key={`${index}:${each.input.name}`}>
                        {index > 0 && (
                            <Text className="ss-glyph-or">
                                {props.separator ?? "or"}
                            </Text>
                        )}
                        <OneGlyph prompt={each} />
                    </Fragment>
                ))}
            </Text>
        );
    const { className, ...prompt } = props as InputPromptProps & {
        className?: string;
    };
    return (
        <Text className={join("ss-glyph-run", className)}>
            <OneGlyph prompt={prompt} />
        </Text>
    );
}

function isGlyphList(
    input: InputGlyphProps["input"],
): input is readonly GlyphInput[] {
    return Array.isArray(input);
}

/** One input's glyph: the engine's prompt in the game's skin. */
function OneGlyph({ prompt }: { prompt: GlyphInput }) {
    return <InputPrompt {...prompt} className="ss-glyph" />;
}

/** Each mouse button a cap draws, by its class and its spoken name. */
const mouseButtons = new Map<KeyCode, { className: string; label: string }>([
    ["MouseLeft", { className: "is-mouse-left", label: "Left mouse button" }],
    [
        "MouseRight",
        { className: "is-mouse-right", label: "Right mouse button" },
    ],
    [
        "MouseMiddle",
        { className: "is-mouse-middle", label: "Middle mouse button" },
    ],
    ["MouseBack", { className: "is-mouse-back", label: "Back mouse button" }],
    [
        "MouseForward",
        { className: "is-mouse-forward", label: "Forward mouse button" },
    ],
]);

/** A key's cap, named by its place on a US keyboard; a name longer than
 *  one letter, such as Left Shift, draws on a wider cap in smaller type. A
 *  mouse button's code draws the mouse, as kit.css draws a prompt's. For a fixed press of a screen of
 *  the game's own, such as Enter on a result; an input's glyph is
 *  `InputGlyph`'s. */
export function KeyCap({
    code,
    className,
}: {
    code: KeyCode;
    className?: string;
}) {
    const mouse = mouseButtons.get(code);
    if (mouse)
        return (
            <Text
                as="kbd"
                className={join(
                    `ss-glyph is-mouse ${mouse.className}`,
                    className,
                )}
                aria-label={mouse.label}
            >
                {readKeyLabel(code)}
            </Text>
        );
    if (code === "Backspace")
        return (
            <Text
                as="kbd"
                className={join("ss-glyph", className)}
                aria-label="Backspace"
            >
                <svg viewBox="0 0 20 16" aria-hidden>
                    <path
                        d="M7 2h10.5a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H7L1.5 8z"
                        fill="none"
                        stroke="currentcolor"
                        strokeWidth="2.2"
                        strokeLinejoin="round"
                    />
                    <path
                        d="M9.5 5.5l5 5m0-5l-5 5"
                        stroke="currentcolor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                    />
                </svg>
            </Text>
        );
    const label = readKeyLabel(code);
    return (
        <Text
            as="kbd"
            className={join(
                `ss-glyph ss-glyph-key${label.length > 1 ? " is-wide" : ""}`,
                className,
            )}
        >
            {label}
        </Text>
    );
}

/** The shape a pad's control prints. */
function readPadShape(control: GamepadButton | GamepadStick | GamepadAxis) {
    switch (control) {
        case GamepadButton.South:
        case GamepadButton.East:
        case GamepadButton.West:
        case GamepadButton.North:
            return "is-face";
        case GamepadButton.LeftShoulder:
        case GamepadButton.RightShoulder:
            return "is-bumper";
        case GamepadButton.LeftTrigger:
        case GamepadButton.RightTrigger:
            return "is-trigger";
        case GamepadStick.Left:
        case GamepadStick.Right:
            return "is-stick";
        default:
            return "is-system";
    }
}

/** The system buttons, drawn by their symbol in every family. */
const systemIcons: Partial<Record<GamepadButton, ReactNode>> = {
    [GamepadButton.Select]: (
        <svg viewBox="0 0 16 16" aria-hidden>
            <rect
                x="2"
                y="2.5"
                width="8"
                height="7"
                rx="1.2"
                fill="none"
                stroke="currentcolor"
                strokeWidth="1.7"
            />
            <rect
                x="6"
                y="6.5"
                width="8"
                height="7"
                rx="1.2"
                fill="currentcolor"
            />
        </svg>
    ),
    [GamepadButton.Start]: (
        <svg viewBox="0 0 16 16" aria-hidden>
            <path
                d="M3 4.5h10M3 8h10M3 11.5h10"
                stroke="currentcolor"
                strokeWidth="1.9"
                strokeLinecap="round"
            />
        </svg>
    ),
};

/** A pad control's glyph by its shape, in the family of the pad in hand,
 *  monochrome so no glyph reads as a team. For a fixed press of a screen
 *  of the game's own; an input's glyph is `InputGlyph`'s. */
export function PadGlyph({
    control,
    className,
}: {
    control: GamepadButton | GamepadStick;
    className?: string;
}) {
    const { text, label } = readGamepadGlyph(control, useGamepadFamily());
    return (
        <Text
            as="kbd"
            className={join(
                `ss-glyph ss-glyph-pad ${readPadShape(control)}`,
                className,
            )}
            aria-label={label}
        >
            {systemIcons[control as GamepadButton] ?? text}
        </Text>
    );
}

/** A press's glyph for the device in hand, for a fixed press of a screen
 *  of the game's own: its key, or its pad control while the player plays
 *  on a pad, and nothing where the device has none. */
export function PressGlyph({
    code,
    pad,
    className,
}: {
    code?: KeyCode;
    pad?: GamepadButton;
    className?: string;
}) {
    if (usePreferredInput() === InputType.Gamepad)
        return pad === undefined ? null : (
            <PadGlyph control={pad} className={className} />
        );
    return code === undefined ? null : (
        <KeyCap code={code} className={className} />
    );
}

function join(base: string, extra: string | undefined) {
    return extra ? `${base} ${extra}` : base;
}
