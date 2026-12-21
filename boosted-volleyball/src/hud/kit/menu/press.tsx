import {
    engineActions,
    GamepadButton,
    readBoundButtons,
    readBoundKeys,
    Text,
    type KeyCode,
} from "@spawnite/engine";
import { useEffect } from "react";
import { PressGlyph } from "../glyphs";

//  The presses a menu names with a glyph, the key and the pad button of
//  each, and the glyph the kit draws for one: one keycap geometry on every
//  menu, following the device the player last used.

/** A press a menu names with a glyph. */
export enum MenuPress {
    Select = "select",
    Back = "back",
    Settings = "settings",
    SwitchSide = "switch-side",
    Invite = "invite",
    Party = "party",
    CancelSearch = "cancel-search",
    PreviousTab = "previous-tab",
    NextTab = "next-tab",
}

/** One press's key, as `KeyboardEvent.code` names it, and its pad button. */
export interface MenuPressControl {
    code: KeyCode;
    pad: GamepadButton;
}

/** Each press's controls. Escape is the platform's own key, which opens
 *  its menu and is never a game's, as on Roblox, so Back is Backspace on a
 *  keyboard and East on a pad. A cancel never shares a button with Back. */
export const menuPresses: Readonly<Record<MenuPress, MenuPressControl>> = {
    [MenuPress.Select]: { code: "Enter", pad: GamepadButton.South },
    [MenuPress.Settings]: { code: "Escape", pad: GamepadButton.Start },
    [MenuPress.Back]: { code: "Backspace", pad: GamepadButton.East },
    [MenuPress.SwitchSide]: { code: "KeyS", pad: GamepadButton.West },
    [MenuPress.Invite]: { code: "KeyI", pad: GamepadButton.North },
    [MenuPress.Party]: { code: "KeyP", pad: GamepadButton.Select },
    [MenuPress.CancelSearch]: { code: "KeyX", pad: GamepadButton.West },
    [MenuPress.PreviousTab]: {
        code: "KeyQ",
        pad: GamepadButton.LeftShoulder,
    },
    [MenuPress.NextTab]: { code: "KeyE", pad: GamepadButton.RightShoulder },
};

/** Back's key and pad button where the page binds the engine's `cancel`,
 *  each left out where none is bound. */
export function readBackControl(): Partial<MenuPressControl> {
    return {
        code: readBoundKeys(engineActions.cancel)[0],
        pad: readBoundButtons(engineActions.cancel)[0],
    };
}

/** `press`'s controls as the page binds them: Back is the engine's
 *  `cancel`, where the game's controls put it. */
export function readMenuPress(press: MenuPress): Partial<MenuPressControl> {
    return press === MenuPress.Back ? readBackControl() : menuPresses[press];
}

/** A press's glyph in the kit's keycap, for the device in hand, or
 *  nothing where the device has no control for it. */
export function MenuGlyph({ press }: { press: MenuPress }) {
    const { code, pad } = readMenuPress(press);
    return <PressGlyph code={code} pad={pad} className="ss-k-cap" />;
}

/** The confirm glyph's place in a button, drawn only while the button
 *  holds the focus; a lock stands in it while the button is locked. */
export function ConfirmSlot({
    isLocked = false,
    label,
}: {
    isLocked?: boolean;
    label?: string;
}) {
    return (
        <Text
            className={label ? "ss-k-confirm is-labeled" : "ss-k-confirm"}
            aria-hidden
        >
            {isLocked ? <LockMark /> : <MenuGlyph press={MenuPress.Select} />}
            {label}
        </Text>
    );
}

/** A padlock in the current ink. */
export function LockMark() {
    return (
        <Text className="ss-k-lock" aria-hidden>
            {null}
        </Text>
    );
}

/** Buttons sharing the document's pointer and keyboard listeners. */
let mountedButtons = 0;

/** Moves the focus to the kit's part under the pointer, so a mouse and a
 *  pad show the one highlight. */
function focusHovered(event: PointerEvent) {
    // Closing a dialog sends pointerover to the button it uncovered, even
    // when the mouse never moved. Keep the focus the page just restored.
    if (
        event.relatedTarget instanceof Element &&
        event.relatedTarget.closest("dialog:not([open])")
    )
        return;
    if (event.pointerType === "touch" || !(event.target instanceof Element))
        return;
    const button = event.target.closest<HTMLButtonElement>("button.ss-k-hit");
    if (!button || button.disabled || button === document.activeElement) return;
    // Crossing the strip while writing in Chat must leave Enter with Chat.
    if (
        document.activeElement?.closest("input, textarea, [contenteditable]") &&
        button.closest(".ss-party-strip")
    )
        return;
    // A list with a separate Equip button keeps its choice while the
    // pointer crosses other items on the way to that button.
    if (button.closest(".ss-k-click-focus")) return;
    // A plate that opens over the court can appear under a still mouse.
    // Keep its first action until the player actually moves the pointer.
    const needsMove = button.closest(".ss-k-move-focus") !== null;
    if (needsMove !== (event.type === "pointermove")) return;
    button.focus({ preventScroll: true });
}

/** Enter repeats click a newly focused button. Space repeats arm it
 * for a click on release, even when the original press was a boost. */
function preventHeldPress(event: KeyboardEvent) {
    if (
        event.repeat &&
        (event.code === "Enter" ||
            event.code === "NumpadEnter" ||
            event.code === "Space") &&
        event.target instanceof HTMLButtonElement &&
        event.target.classList.contains("ss-k-hit")
    )
        event.preventDefault();
}

/** Shares the listeners across the mounted kit buttons.
 *  ponytail: pointer and key handlers on the engine's Button would let
 *  the kit handle hover and held keys without document listeners. */
export function useMenuButtonInput() {
    useEffect(() => {
        if (mountedButtons === 0) {
            document.addEventListener("pointerover", focusHovered);
            document.addEventListener("pointermove", focusHovered);
            document.addEventListener("keydown", preventHeldPress, true);
        }
        mountedButtons += 1;
        return () => {
            mountedButtons -= 1;
            if (mountedButtons === 0) {
                document.removeEventListener("pointerover", focusHovered);
                document.removeEventListener("pointermove", focusHovered);
                document.removeEventListener("keydown", preventHeldPress, true);
            }
        };
    }, []);
}
