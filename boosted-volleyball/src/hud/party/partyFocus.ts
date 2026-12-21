import { isKeyOwnedByUi, isKeyRepeat, takeInput } from "@spawnite/engine";
import {
    useCallback,
    useEffect,
    useEffectEvent,
    useLayoutEffect,
    useRef,
} from "react";
import { isStudioOpening } from "../carPreview/studioOpening";
import { isDialogInFront } from "../home/dialog";
import { useHomeOverlay } from "../home/homeOverlay";
import { MenuPress, menuPresses } from "../kit/menu";
import { useMemberCard } from "./memberCardStore";
import { usePartyAsk } from "./partyAsk";

/** The app can refuse a pad press. View keeps the local route to the
 *  member cards, including Leave party on the player's own card. */
function focusNextMark() {
    const marks = [
        ...document.querySelectorAll<HTMLButtonElement>(
            ".ss-party-strip button.ss-party-mark, .ss-party-strip button.ss-party-friends",
        ),
    ];
    if (marks.length === 0) return false;
    const at = marks.findIndex((mark) => mark === document.activeElement);
    marks[(at + 1) % marks.length]?.focus({ preventScroll: true });
    return true;
}

function isPartyCovered() {
    return (
        isDialogInFront() ||
        useHomeOverlay.getState().isOpen ||
        useMemberCard.getState().openId !== null ||
        isStudioOpening()
    );
}

export function restoreStripFocus(button: HTMLElement) {
    if (document.activeElement !== document.body || isPartyCovered()) return;
    const target = button.isConnected
        ? button
        : document.querySelector<HTMLButtonElement>(
              ".ss-party-strip button.ss-party-friends",
          );
    target?.focus({ preventScroll: true });
}

// Chromium can leave :active off throughout a touch. Implicit capture
// keeps sending moves to the original button after the finger leaves it.
function watchTouch(button: HTMLButtonElement) {
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    const showPress = (event: PointerEvent) => {
        if (event.pointerType !== "touch" || !event.isPrimary) return;
        if (event.type === "pointermove") {
            if (!button.hasAttribute("data-ss-held")) return;
            const box = button.getBoundingClientRect();
            if (
                event.clientX >= box.left &&
                event.clientX <= box.right &&
                event.clientY >= box.top &&
                event.clientY <= box.bottom
            )
                return;
        }
        button.toggleAttribute("data-ss-held", event.type === "pointerdown");
    };
    button.addEventListener("pointerdown", showPress, options);
    button.addEventListener("pointermove", showPress, options);
    button.addEventListener("pointerup", showPress, options);
    button.addEventListener("pointercancel", showPress, options);
    return () => {
        listeners.abort();
        button.removeAttribute("data-ss-held");
    };
}

/** The roster can remove a button between presses. Check who owned
 *  focus before removal, then let Home or a dialog take priority. */
export function usePartyButton() {
    const button = useRef<HTMLButtonElement>(null);
    const ref = useCallback((element: HTMLButtonElement | null) => {
        button.current = element;
        if (!element) return;
        const stop = watchTouch(element);
        return () => {
            stop();
            button.current = null;
            if (element !== document.activeElement) return;
            queueMicrotask(() => {
                if (!element.isConnected) restoreStripFocus(element);
            });
        };
    }, []);
    return { button, ref };
}

/** P activates the button with the keycap. Tab still reaches each mark. */
export function usePartyFocusKey(onPress: () => void) {
    const press = useEffectEvent(onPress);
    const shortcut = menuPresses[MenuPress.Party];
    // The card returns focus to its mark before the confirmation opens.
    // Capture it before showModal runs. Dismissing the dialog can leave
    // focus on the page when the browser removes it before close().
    const isAsking = usePartyAsk((state) => state.open !== null);
    const opener = useRef<HTMLButtonElement | null>(null);
    useLayoutEffect(() => {
        const active = document.activeElement;
        if (isAsking) {
            opener.current =
                active instanceof HTMLButtonElement &&
                active.matches(".ss-party-strip .ss-party-mark")
                    ? active
                    : null;
            return;
        }
        const mark = opener.current;
        opener.current = null;
        if (mark) restoreStripFocus(mark);
    }, [isAsking]);

    useEffect(
        () =>
            takeInput({
                onKey: (event) => {
                    if (
                        event.type !== "keydown" ||
                        event.code !== shortcut.code ||
                        event.ctrlKey ||
                        event.metaKey ||
                        event.altKey ||
                        event.shiftKey ||
                        isKeyRepeat(event) ||
                        isKeyOwnedByUi(event) ||
                        isPartyCovered()
                    )
                        return false;
                    press();
                    return true;
                },
                onGamepad: (button) =>
                    button === shortcut.pad &&
                    !isPartyCovered() &&
                    focusNextMark(),
            }),
        [shortcut],
    );
}
