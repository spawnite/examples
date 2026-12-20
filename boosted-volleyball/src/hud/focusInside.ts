//  Keyboard focus held inside a panel that takes the player's input.

/** Keeps Tab and Shift+Tab among `root`'s live buttons, as a dialog
 *  does: whether it used the key.
 *  ponytail: `takeInput`'s root scopes the gamepad's focus and leaves
 *  the browser's Tab to the page; a root that held Tab too lifts it. */
export function keepTabInside(root: Element, event: KeyboardEvent) {
    if (event.key !== "Tab") return false;
    return stepFocusInside(root, event, event.shiftKey ? -1 : 1);
}

/** Keeps Tab as `keepTabInside` does, and walks Down and Up among the
 *  same buttons, as a list's rows: whether it used the key. */
export function walkRowsInside(root: Element, event: KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp")
        return stepFocusInside(root, event, event.key === "ArrowUp" ? -1 : 1);
    return keepTabInside(root, event);
}

/** Moves the focus `step` buttons along `root`'s live ones, round from
 *  the last to the first: whether it did. */
function stepFocusInside(root: Element, event: KeyboardEvent, step: 1 | -1) {
    //  A key aimed outside the panel, such as in a menu over it, is not its.
    if (!(event.target instanceof Node) || !root.contains(event.target))
        return false;
    const buttons = [
        ...root.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
    ];
    const at = buttons.findIndex((button) => button === document.activeElement);
    const next =
        at < 0
            ? step > 0
                ? 0
                : buttons.length - 1
            : (at + step + buttons.length) % buttons.length;
    buttons[next]?.focus();
    return true;
}
