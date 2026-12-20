import {
    GamepadButton,
    InputType,
    readGamepadGlyph,
    Text,
    useGamepadFamily,
    usePreferredInput,
} from "@spawnite/engine";

import { MenuGlyph, MenuPress, menuPresses } from "../kit/menu";

//  The shop's and the garage's glyphs and their hint bar. A glyph follows
//  the device the player last used, as the engine's prompts do.
//  Select and Back use the menu kit. The preview belongs to these
//  two screens.

/** A press the shop and the garage name with a glyph. */
export enum ScreenPress {
    Select = "select",
    Back = "back",
    Preview = "preview",
    Tabs = "tabs",
    OrangeSide = "orange-side",
    BlueSide = "blue-side",
    Turn = "turn",
}

/** A pad glyph the engine's table holds no single entry for, such as the
 *  d-pad's left and right as one press. */
export interface PadGlyph {
    text: string;
    label: string;
}

/** One press's key cap, its `KeyboardEvent.code`, and its pad button, or
 *  its own pad glyph. A press a pad alone takes has no key, and draws
 *  nothing on a keyboard. */
export interface ScreenControl {
    key: string | null;
    code: string | null;
    pad: GamepadButton | PadGlyph;
}

/** Each press's controls. Y and R preview, since Enter and A act on the
 *  focused card, the triggers pick the side, and the right stick's press
 *  turns the car. */
export const screenControls: Readonly<Record<ScreenPress, ScreenControl>> = {
    [ScreenPress.Select]: {
        key: "Enter",
        code: "Enter",
        pad: GamepadButton.South,
    },
    [ScreenPress.Back]: { key: "Backspace", ...menuPresses[MenuPress.Back] },
    [ScreenPress.Preview]: {
        key: "R",
        code: "KeyR",
        pad: GamepadButton.North,
    },
    [ScreenPress.OrangeSide]: {
        key: null,
        code: null,
        pad: GamepadButton.LeftTrigger,
    },
    [ScreenPress.BlueSide]: {
        key: null,
        code: null,
        pad: GamepadButton.RightTrigger,
    },
    [ScreenPress.Turn]: {
        key: null,
        code: null,
        pad: GamepadButton.RightStickButton,
    },
    //  The engine draws the d-pad's sides as arrows, which read as the
    //  keyboard's beside a pad's face buttons.
    [ScreenPress.Tabs]: {
        key: null,
        code: null,
        pad: { text: "D-pad", label: "Move between tabs with the D-pad" },
    },
};

/** Whether the player plays on a pad, which every glyph follows. */
export function useIsPad(): boolean {
    return usePreferredInput() === InputType.Gamepad;
}

/** The face buttons, whose glyph draws round. */
const faceButtons: ReadonlySet<GamepadButton> = new Set([
    GamepadButton.South,
    GamepadButton.East,
    GamepadButton.West,
    GamepadButton.North,
]);

/** One press's glyph: its key cap, or its pad button in the family of the
 *  pad in hand. */
export function ScreenGlyph({ press }: { press: ScreenPress }) {
    const isPad = useIsPad();
    const family = useGamepadFamily();
    const control = screenControls[press];
    if (press === ScreenPress.Back || press === ScreenPress.Select)
        return (
            <MenuGlyph
                press={
                    press === ScreenPress.Back
                        ? MenuPress.Back
                        : MenuPress.Select
                }
            />
        );
    if (!isPad && control.key === null) return null;
    if (!isPad)
        return (
            <Text as="kbd" className="ss-shop-glyph">
                {control.key}
            </Text>
        );
    const pad = control.pad;
    const { text, label } =
        typeof pad === "string" ? readGamepadGlyph(pad, family) : pad;
    return (
        <Text
            as="kbd"
            className={
                typeof pad === "string" && faceButtons.has(pad)
                    ? "ss-shop-glyph is-round"
                    : "ss-shop-glyph"
            }
            aria-label={label}
        >
            {text}
        </Text>
    );
}

/** One hint: its presses and its label. */
export interface ScreenHint {
    presses: readonly ScreenPress[];
    label: string;
}

/** The hint bar at the bottom right, listing only what the screen takes. */
export function ScreenHints({ hints }: { hints: readonly ScreenHint[] }) {
    const isPad = useIsPad();
    //  A hint whose presses a pad alone takes, off a pad.
    const isShown = ({ presses }: ScreenHint) =>
        isPad || presses.some((press) => screenControls[press].key !== null);
    return (
        <Text as="div" className="ss-shop-hints ss-k">
            {hints.filter(isShown).map(({ presses, label }) => (
                <Text key={label} className="ss-shop-hint">
                    {presses.map((press) => (
                        <ScreenGlyph key={press} press={press} />
                    ))}
                    {label}
                </Text>
            ))}
        </Text>
    );
}
