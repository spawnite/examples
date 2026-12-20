import { Align, Gap, Stack } from "@spawnite/engine";
import { useEffect, useEffectEvent, useRef, type ReactNode } from "react";

//  A box round part of the lantern's window that hears the presses the
//  engine's Button does not tell: a right click, a click on the box itself
//  and not on what it holds, and a press's two ends for a hold.
//  ponytail: the engine's UI primitives take no pointer handlers, so this
//  listens on the Stack's element. Pointer handlers on the primitives
//  would let this listen directly on the Stack.

export interface PressAreaProps {
    /** A left click anywhere in it. */
    onClick?: () => void;
    /** A left click on the box itself, not on anything it holds. */
    onClickOutside?: () => void;
    /** A right click, whose page menu it keeps shut. */
    onContextMenu?: () => void;
    /** A left button going down in it. */
    onPressStart?: () => void;
    /** The button let go, or the pointer gone out of it. */
    onPressEnd?: () => void;
    className?: string;
    children: ReactNode;
}

/** A box that hears clicks, right clicks and a press's two ends. */
export function PressArea({
    onClick,
    onClickOutside,
    onContextMenu,
    onPressStart,
    onPressEnd,
    className,
    children,
}: PressAreaProps) {
    const ref = useRef<HTMLDivElement>(null);
    const click = useEffectEvent((event: MouseEvent) => {
        if (event.button !== 0) return;
        onClick?.();
        if (event.target === ref.current) onClickOutside?.();
    });
    const menu = useEffectEvent((event: MouseEvent) => {
        event.preventDefault();
        onContextMenu?.();
    });
    const down = useEffectEvent((event: PointerEvent) => {
        if (event.button === 0) onPressStart?.();
    });
    const up = useEffectEvent(() => onPressEnd?.());
    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        element.addEventListener("click", click);
        element.addEventListener("contextmenu", menu);
        element.addEventListener("pointerdown", down);
        for (const name of ["pointerup", "pointerleave", "pointercancel"])
            element.addEventListener(name, up);
        return () => {
            element.removeEventListener("click", click);
            element.removeEventListener("contextmenu", menu);
            element.removeEventListener("pointerdown", down);
            for (const name of ["pointerup", "pointerleave", "pointercancel"])
                element.removeEventListener(name, up);
        };
    }, []);
    return (
        <Stack
            ref={ref}
            gap={Gap.None}
            align={Align.Stretch}
            role="presentation"
            className={className}
        >
            {children}
        </Stack>
    );
}
