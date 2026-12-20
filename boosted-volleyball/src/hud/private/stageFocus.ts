import { readFocusStep } from "../practice/cardFocus";

//  The arrow keys and the pointer on the setup: an arrow walks the
//  screen's controls and the seats' plates to the nearest one that way,
//  as the home's rows and a practice card's presses take the arrows, and
//  a pointer over a plate's button takes the focus, as the kit's own
//  buttons do. The plates draw in the scene's anchored panels, outside
//  the screen's root, so both look past it.
//  ponytail: the engine walks the pad's focus but not the arrow keys, so
//  each menu of the game walks them itself. The engine taking the arrows
//  on its pad route lifts this.

/** The stage's controls: its screen's and its plates'. */
const stageControls = ".ss-stage button, .ss-plate-pane.is-stage button";

/** A plate's button, which the engine draws plain, outside the kit. */
const plateButton = ".ss-plate-pane.is-stage button";

/** Whether `key` is one of the four arrows. */
export function isArrow(key: string) {
    return (
        key === "ArrowUp" ||
        key === "ArrowDown" ||
        key === "ArrowLeft" ||
        key === "ArrowRight"
    );
}

/** The controls the focus may take, one stop for the skill's stepper:
 *  its arrows and its unchosen values take no tab. */
function listStageControls() {
    return [
        ...document.querySelectorAll<HTMLButtonElement>(stageControls),
    ].filter((control) => !control.disabled && control.tabIndex >= 0);
}

/** Moves the focus from a stage control to the one `key` points at, and
 *  keeps it where none lies that way: whether the stage used the key. Left and Right on
 *  the skill's value stay its own, which step the value. */
export function stepStageFocus(key: string) {
    if (!isArrow(key)) return false;
    const active = document.activeElement;
    if (
        (key === "ArrowLeft" || key === "ArrowRight") &&
        active?.closest("[role=radiogroup]")
    )
        return false;
    const controls = listStageControls();
    const at = controls.findIndex((control) => control === active);
    //  A control of another layer, such as the engine's chat button,
    //  keeps its keys, and the page itself is the stage's to place.
    if (at < 0) return false;
    const next = readFocusStep(
        controls.map((control) => control.getBoundingClientRect()),
        at,
        key,
    );
    if (next === null) return false;
    controls[next]?.focus({ preventScroll: true });
    return true;
}

/** Focuses the plate's button a mouse or pen comes over, as the kit's
 *  `focusHovered` does for its own, so the gold stands under the pointer. */
export function focusHoveredPlate(event: PointerEvent) {
    if (event.pointerType === "touch" || !(event.target instanceof Element))
        return;
    const button = event.target.closest<HTMLButtonElement>(plateButton);
    if (!button || button.disabled || button === document.activeElement) return;
    button.focus({ preventScroll: true });
}
