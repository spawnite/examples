import { useRef, type ReactNode } from "react";
import { useStore } from "zustand";
import {
    InputType,
    menuPane,
    Panel,
    Slot,
    Text,
    useCoarsePointer,
    useLoading,
    usePreferredInput,
    useTime,
} from "@spawnite/engine";

/** Set either duration to a number of seconds of play to fade the hint.
 *  Leave it null to keep the controls in view. */
export const hintSeconds: number | null = null;
export const touchHintSeconds: number | null = null;

/** Seconds the fade takes, as `duration-500` draws it. */
const fadeSeconds = 0.5;

/** Where a hint stands in its life. */
enum HintPhase {
    Shown = "shown",
    Fading = "fading",
    Gone = "gone",
}

/** A hint's phase, counted in seconds of play from the moment the
 *  loading screen has lifted, or from its mount after that, so neither a
 *  long load nor a paused game spends it. */
function useHintPhase(seconds: number | null) {
    const isCovered = useStore(useLoading, (state) => state.covered);
    //  Set once, on the first render with the screen lifted, which the lift
    //  itself causes: a ref's one-time initialization rather than state an
    //  effect sets, which would draw the panel a second time.
    const startRef = useRef<number | null>(null);
    if (!isCovered && startRef.current === null)
        startRef.current = useTime.getState().seconds;
    const start = startRef.current;
    return useStore(useTime, (state) => {
        if (seconds === null || start === null) return HintPhase.Shown;
        const shown = state.seconds - start;
        if (shown < seconds) return HintPhase.Shown;
        return shown < seconds + fadeSeconds
            ? HintPhase.Fading
            : HintPhase.Gone;
    });
}

interface HintPanelProps {
    /** Seconds of play before it fades, null to keep it up. Left out, it
     *  is `hintSeconds` under a mouse and `touchHintSeconds` on a touch
     *  screen. */
    seconds?: number | null;
    children: ReactNode;
}

/** On touch screens the stick and buttons need both bottom corners. */
export function HintPanel({ seconds, children }: HintPanelProps) {
    const isTouch = useCoarsePointer();
    const phase = useHintPhase(
        seconds !== undefined
            ? seconds
            : isTouch
              ? touchHintSeconds
              : hintSeconds,
    );
    if (phase === HintPhase.Gone) return null;
    return (
        <Panel
            slot={isTouch ? Slot.TopRight : Slot.BottomRight}
            className={`${menuPane} w-60 items-stretch border-0 px-4 py-3 shadow-md backdrop-blur-none
                [&_kbd]:rounded [&_kbd]:bg-white/85 [&_kbd]:px-1.5 [&_kbd]:text-xs
                pointer-coarse:w-max pointer-coarse:px-[12px] pointer-coarse:py-2 pointer-coarse:gap-1
                transition-opacity duration-500 motion-reduce:transition-none ${phase === HintPhase.Fading ? "opacity-0" : ""}`}
        >
            {children}
        </Panel>
    );
}

interface HintRowProps {
    label: string;
    children: ReactNode;
}

/** Add or remove a row inside HintPanel in the scene. On a phone a
 *  touch prompt already names the control, so it stands alone. A gamepad's
 *  button names nothing, so its label stays. */
export function HintRow({ label, children }: HintRowProps) {
    const isGamepad = usePreferredInput() === InputType.Gamepad;
    return (
        <Text
            as="div"
            className="flex items-center justify-between gap-2 font-medium"
        >
            <Text
                className={`text-menu-ink/75 ${isGamepad ? "" : "pointer-coarse:hidden"}`}
            >
                {label}
            </Text>
            {children}
        </Text>
    );
}
