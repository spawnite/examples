import { takeInput, type GamepadButton } from "@spawnite/engine";
import { useLayoutEffect, useRef } from "react";

/** The footer accepts presses that begin at least this long after it
 *  opens. Play again waits the same time before handing focus to Cancel.
 *  The search strip itself stays live throughout. */
export const handOffMilliseconds = 500;

/** A release cannot turn the last jump or boost into a menu choice. */
export function footerPressCounts(
    openedAt: number,
    beganAt: number,
    delay = handOffMilliseconds,
) {
    return beganAt >= openedAt + delay;
}

/** The button row alone owns the hand-off, never the strip or a dialog.
 *  ponytail: the engine's Button reports a click without its input, so
 *  we listen for the start on the row until Button exposes it. */
export function useFooterPress(select: GamepadButton) {
    const ref = useRef<HTMLDivElement>(null);
    // A click can reach the button before the row installs its listeners.
    const ready = useRef(false);
    useLayoutEffect(() => {
        const row = ref.current;
        if (!row) return;
        const openedAt = performance.now();
        // A screen reader can activate a button without any down event.
        // Open that path even if the player has touched nothing yet.
        const timer = setTimeout(() => {
            ready.current = true;
        }, handOffMilliseconds);
        const begin = () => {
            ready.current = footerPressCounts(openedAt, performance.now());
            return ready.current;
        };
        const onKey = (event: KeyboardEvent) => {
            if (
                (event.code === "Space" ||
                    event.code === "Enter" ||
                    event.code === "NumpadEnter") &&
                (event.repeat || !begin())
            )
                event.preventDefault();
        };
        // Cancelling pointerdown alone does not stop the later click.
        // Older browsers send a MouseEvent without a pointer id for it.
        const blocked = new Set<number>();
        let lastPointerBlocked = false;
        const onPointer = (event: PointerEvent) => {
            lastPointerBlocked = !begin();
            if (lastPointerBlocked) blocked.add(event.pointerId);
            else blocked.delete(event.pointerId);
        };
        // A mouse sends pointerdown for its first button only. Pressing
        // left while another button is held arrives as a pointer move.
        const onChord = (event: PointerEvent) => {
            if (event.button === 0 && (event.buttons & 1) === 1)
                onPointer(event);
        };
        const onClick = (event: MouseEvent) => {
            const earlyPointer =
                event.detail > 0 &&
                (event instanceof PointerEvent
                    ? blocked.has(event.pointerId)
                    : lastPointerBlocked);
            if (earlyPointer) {
                event.preventDefault();
                event.stopPropagation();
            }
        };
        const release = takeInput({
            onGamepad: (button) =>
                button === select &&
                row.contains(document.activeElement) &&
                !begin(),
        });
        row.addEventListener("keydown", onKey);
        row.addEventListener("pointerdown", onPointer);
        row.addEventListener("pointermove", onChord);
        row.addEventListener("click", onClick, true);
        return () => {
            ready.current = false;
            release();
            clearTimeout(timer);
            row.removeEventListener("keydown", onKey);
            row.removeEventListener("pointerdown", onPointer);
            row.removeEventListener("pointermove", onChord);
            row.removeEventListener("click", onClick, true);
        };
    }, [select]);
    return { row: ref, canPress: () => ready.current };
}
