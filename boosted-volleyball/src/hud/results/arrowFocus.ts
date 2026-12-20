import { takeInput, useMenu } from "@spawnite/engine";
import { useEffect, useRef, type RefObject } from "react";
import { isDialogInFront } from "../home/dialog";

/** The arrow keys the results' focus answers. */
const arrows = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);

/** Where an arrow key moves the results' focus inside `root`, from `from`:
 *  Left and Right walk the button row's open buttons and stop at its ends,
 *  Up goes to the search strip's Cancel, and Down comes back to the row.
 *  `from` may be a closed button that keeps the focus's place. Null where
 *  the key moves nothing. */
export function readArrowTarget(
    root: Element,
    code: string,
    from: Element | null,
): HTMLButtonElement | null {
    const row = [
        ...root.querySelectorAll<HTMLButtonElement>(".ss-res-buttons button"),
    ];
    const open = row.filter((button) => !button.disabled);
    const cancel = root.querySelector<HTMLButtonElement>(
        ".ss-strip button:not(:disabled)",
    );
    const at = row.findIndex((button) => button === from);
    const isOnCancel = cancel !== null && from === cancel;
    if (code === "ArrowUp") return isOnCancel ? null : cancel;
    if (code === "ArrowDown") return at < 0 ? (open[0] ?? null) : null;
    if (code !== "ArrowLeft" && code !== "ArrowRight") return null;
    if (at < 0) return isOnCancel ? null : (open[0] ?? cancel);
    const step = code === "ArrowRight" ? 1 : -1;
    for (let index = at + step; index >= 0 && index < row.length; index += step)
        if (!row[index].disabled) return row[index];
    return null;
}

/** The arrow keys move the focus among the results' buttons, as the
 *  pad's d-pad does through the engine's focus route, inside the results
 *  layer that holds `row`. `readFrom` names the button the focus stands
 *  on, or keeps its place while closed. A key held with a modifier, aimed
 *  at a control outside these results, or pressed under the menu or a
 *  dialog is left alone. A key typed into a field never reaches here:
 *  the engine passes it to the page. */
export function useArrowFocus(
    row: RefObject<HTMLElement | null>,
    readFrom: () => Element | null,
) {
    //  ponytail: the game routes the arrows itself, since the engine's
    //  focus route answers the pad alone. The engine's route,
    //  once it takes the arrows, retires this hook.
    const readRef = useRef(readFrom);
    readRef.current = readFrom;
    useEffect(
        () =>
            takeInput({
                onKey: (event) => {
                    if (
                        event.type !== "keydown" ||
                        !arrows.has(event.code) ||
                        event.altKey ||
                        event.ctrlKey ||
                        event.metaKey ||
                        event.shiftKey
                    )
                        return false;
                    const root = row.current?.closest(".ss-res");
                    const menu = useMenu.getState();
                    const active = document.activeElement;
                    if (
                        !root ||
                        menu.open ||
                        menu.settingsOpen ||
                        isDialogInFront() ||
                        (active instanceof HTMLElement &&
                            active !== document.body &&
                            !root.contains(active))
                    )
                        return false;
                    const next = readArrowTarget(
                        root,
                        event.code,
                        readRef.current(),
                    );
                    next?.focus({ preventScroll: true });
                    return next !== null;
                },
            }),
        [row],
    );
}
