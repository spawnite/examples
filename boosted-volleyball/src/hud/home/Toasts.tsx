import { Text } from "@spawnite/engine";
import { useEffect, useMemo, useRef, useState } from "react";

//  Short notes at the top right under the rail, such as "Controller
//  connected", each for a few seconds. A toast never takes the focus or
//  holds a press.

/** Seconds a toast stays. */
export const toastSeconds = 4;

/** One toast. */
export interface Toast {
    id: number;
    text: string;
    /** When it goes, on the page's clock. */
    endsAt: number;
}

/** The toasts that show, and the call that adds one. */
export interface ToastsState {
    list: readonly Toast[];
    show: (text: string) => () => void;
}

/** The home's toasts: `show` keeps its identity, so effects that call it
 *  run once for each change they watch. */
export function useToasts(): ToastsState {
    const [list, setList] = useState<readonly Toast[]>([]);
    const nextRef = useRef(0);
    //  One timer for the oldest, from the list alone, so an effect that
    //  runs again, as after an edit, still ends each toast on time.
    useEffect(() => {
        const [oldest] = list;
        if (!oldest) return;
        const timer = setTimeout(() => {
            const now = performance.now();
            setList((shown) => shown.filter(({ endsAt }) => endsAt > now));
        }, oldest.endsAt - performance.now());
        return () => clearTimeout(timer);
    }, [list]);
    const show = useMemo(
        () => (text: string) => {
            const id = nextRef.current++;
            const endsAt = performance.now() + toastSeconds * 1000;
            //  The same words twice in a row show once.
            setList((before) =>
                before.some((toast) => toast.text === text)
                    ? before
                    : [...before, { id, text, endsAt }],
            );
            return () =>
                setList((before) => before.filter((toast) => toast.id !== id));
        },
        [],
    );
    return useMemo(() => ({ list, show }), [list, show]);
}

/** The props of a stack of toasts. */
export interface ToastsProps {
    toasts: readonly Toast[];
    /** A modifier for a stack of its own, such as `is-lead`. */
    className?: string;
}

/** The toasts, stacked at the top right. */
export function Toasts({ toasts, className }: ToastsProps) {
    return (
        //  An output is a live status region, as a toast is.
        <Text
            as="output"
            className={className ? `ss-toasts ${className}` : "ss-toasts"}
        >
            {toasts.map((toast) => (
                <Text as="p" key={toast.id} className="ss-toast">
                    {toast.text}
                </Text>
            ))}
        </Text>
    );
}
