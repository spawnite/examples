import { takeInput, type GamepadButton } from "@spawnite/engine";
import { useCallback, useEffect, useRef, useState } from "react";

/** A screen's buttons by key, and which of them held the focus last. */
export interface FocusMemory<Key extends string> {
    /** The ref for the button named `key`. */
    refFor: (key: Key) => (element: HTMLButtonElement | null) => void;
    /** The button that held the focus last, kept when it closes; null once
     *  the focus moved to a control outside these buttons. */
    focused: Key | null;
}

/** Which of a screen's buttons held the focus last, kept while that button
 *  is closed, so the screen draws its ring there and a pad player sees
 *  where the focus waits; the button takes the focus back as it reopens.
 *  ponytail: the engine's Button drops the focus when it is disabled and
 *  has no focusable closed state, so the memory lives here; a Button that
 *  keeps the focus while closed would lift it.
 *
 *  `parkedAtMount` is a closed button the focus waits on from the first,
 *  where nothing holds the focus yet. */
export function useFocusMemory<Key extends string>(
    parkedAtMount: Key | null = null,
): FocusMemory<Key> {
    const parkedAtMountRef = useRef(parkedAtMount);
    const elementsRef = useRef(new Map<Key, HTMLButtonElement>());
    const callbacksRef = useRef(
        new Map<Key, (element: HTMLButtonElement | null) => void>(),
    );
    const [focused, setFocused] = useState<Key | null>(null);
    useEffect(() => {
        const findKey = (target: EventTarget | null) => {
            for (const [key, element] of elementsRef.current)
                if (element === target) return key;
            return null;
        };
        const onFocusIn = (event: FocusEvent) =>
            setFocused(findKey(event.target));
        const active = document.activeElement;
        setFocused(
            active === null || active === document.body
                ? parkedAtMountRef.current
                : findKey(active),
        );
        document.addEventListener("focusin", onFocusIn);
        return () => document.removeEventListener("focusin", onFocusIn);
    }, []);
    //  The button that held the focus reopened while nothing else took it.
    useEffect(() => {
        if (focused === null) return;
        const element = elementsRef.current.get(focused);
        const active = document.activeElement;
        if (
            element &&
            !element.disabled &&
            element !== active &&
            (active === null || active === document.body)
        )
            element.focus({ preventScroll: true });
    });
    const refFor = useCallback((key: Key) => {
        let ref = callbacksRef.current.get(key);
        if (!ref) {
            ref = (element) => {
                if (element) elementsRef.current.set(key, element);
                else elementsRef.current.delete(key);
            };
            callbacksRef.current.set(key, ref);
        }
        return ref;
    }, []);
    return { refFor, focused };
}

/** While `isParked`, a closed button holds the remembered focus and no
 *  control has it, so the pad's `select` is taken and does nothing: the
 *  engine's route would otherwise focus and press the page's first
 *  control. A d-pad move still goes on and leaves the closed button.
 *  The keyboard's Enter needs no taking: with no control focused, it
 *  presses nothing. */
export function useHoldParkedSelect(isParked: boolean, select: GamepadButton) {
    useEffect(() => {
        if (!isParked) return;
        return takeInput({ onGamepad: (button) => button === select });
    }, [isParked, select]);
}
