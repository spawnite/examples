import {
    isKeyOwnedByUi,
    isKeyRepeat,
    readBoundKeys,
    takeInput,
    useFreeCursor,
} from "@spawnite/engine";
import { useEffect, useLayoutEffect } from "react";
import { drills } from "../../practice/drills";
import { keepTabInside } from "../focusInside";
import { stepFocusInside } from "./cardFocus";

//  The input a practice card takes while it shows, the pack's end plate,
//  and the Training page's. The cursor is free, the pad's focus stays inside
//  the card, the arrows walk its presses as the d-pad does, the pointer
//  moves the same focus, so one press is ever marked, and the training
//  menu's key, wherever the player bound it, presses `onMenuKey`. The
//  reset's keys the walk leaves, such as Backspace, press `onResetKey`.

/** Whether `event` presses the Training key as the player bound
 *  it. Shift with Tab still steps the focus back through the card. */
function isMenuKey(event: KeyboardEvent) {
    return !event.shiftKey && isBoundKey(drills.actions.lessonMenu, event);
}

/** Whether `event` presses `action`'s key as the player bound it. */
function isBoundKey(
    action: Parameters<typeof readBoundKeys>[0],
    event: KeyboardEvent,
) {
    return readBoundKeys(action).some((code) => code === event.code);
}

/** The menu's own binding reaches the game past the card, so its pad
 *  button presses `onMenuKey` as its key does. Nothing else does, so the
 *  d-pad moves the focus, but the search's cancel key while the card
 *  offers Cancel search, which the lobby's strip listens to. */
const keptByCard = [drills.actions.lessonMenu];
const keptWithCancel = [drills.actions.lessonMenu, drills.actions.cancelSearch];

/** Takes the input inside the card that holds `lead`, its first press,
 *  which holds the focus whenever nothing else in the page does. A
 *  focused press takes Tab for its focus, which presses no binding, so
 *  the menu's key is read here from inside the card. */
export function TakenInput({
    lead,
    onMenuKey,
    onResetKey,
    isCancelKept = false,
    rootSelector = ".ss-practice-card",
    isPadScoped = true,
    isTabKept = true,
}: {
    lead: HTMLElement | null;
    /** What the Training key does on the card, where it does
     *  anything: a member's end plate takes it nowhere. */
    onMenuKey?: () => void;
    /** What the reset's key does on the card, where it does anything. */
    onResetKey?: () => void;
    /** Whether the search's cancel key reaches the game past the card. */
    isCancelKept?: boolean;
    /** The element round the presses, from `lead` out: the card's, or
     *  the Training page's. */
    rootSelector?: string;
    /** Whether the pad's focus stays inside the root, as on a card over
     *  the court. The Training page, a page of the home, leaves the pad
     *  to the home's route, whose shoulders and buttons reach past it. */
    isPadScoped?: boolean;
    /** Whether Tab wraps inside the root, as on a card over the court.
     *  The Training page leaves Shift+Tab to the browser, so the focus
     *  reaches the top bar and the search strip. */
    isTabKept?: boolean;
}) {
    const root = lead?.closest(rootSelector) ?? null;
    useFreeCursor();
    //  A press that goes while it holds the focus, such as Cancel search
    //  once the search stops, leaves the focus on the page's body, where
    //  the card's keys no longer reach: it goes back to the lead.
    useLayoutEffect(() => {
        const focused = document.activeElement;
        if (lead?.isConnected && (!focused || focused === document.body)) {
            lead.focus();
        }
    });
    useEffect(() => {
        if (!isPadScoped) return;
        return takeInput({
            root,
            keepInputs: isCancelKept ? keptWithCancel : keptByCard,
        });
    }, [root, isCancelKept, isPadScoped]);
    useEffect(() => {
        if (!root) return;
        const onKeyDown = (event: Event) => {
            if (!(event instanceof KeyboardEvent)) return;
            if (onMenuKey && isMenuKey(event)) {
                //  A key a press owns, such as Tab, is cancelled here, and
                //  the engine reads it as the press's, so the binding does
                //  not press it as well. Any other, such as an arrow, is
                //  left to the binding, ahead of the arrows' walk.
                if (!isKeyOwnedByUi(event)) return;
                event.preventDefault();
                if (!isKeyRepeat(event)) onMenuKey();
                return;
            }
            if (walkArrowsInside(root, event)) event.preventDefault();
            else if (
                onResetKey &&
                isBoundKey(drills.actions.resetDrill, event)
            ) {
                event.preventDefault();
                if (!isKeyRepeat(event)) onResetKey();
            } else if (isTabKept && keepTabInside(root, event))
                event.preventDefault();
        };
        root.addEventListener("keydown", onKeyDown);
        return () => root.removeEventListener("keydown", onKeyDown);
    }, [root, onMenuKey, onResetKey, isTabKept]);
    useEffect(() => {
        if (!root) return;
        const onPointerMove = (event: Event) => {
            const press =
                event.target instanceof Element
                    ? event.target.closest("button")
                    : null;
            if (
                press &&
                !press.disabled &&
                root.contains(press) &&
                press !== document.activeElement
            )
                press.focus({ preventScroll: true });
        };
        root.addEventListener("pointermove", onPointerMove);
        return () => root.removeEventListener("pointermove", onPointerMove);
    }, [root]);
    return null;
}

/** Moves the focus to the press an arrow points at among `root`'s live
 *  ones, for a key aimed inside it: whether the key was such an arrow. */
function walkArrowsInside(root: Element, event: KeyboardEvent) {
    if (!(event.target instanceof Node) || !root.contains(event.target))
        return false;
    return stepFocusInside(root, event.key);
}
