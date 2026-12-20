import { useEffect, useState } from "react";

//  A list cut at a window's edge reads as the whole list unless its last
//  row fades out, as a phone's scrolling lists and Stardew Valley's
//  collections cut theirs, so the fade shows while more lies below.
/** The classes that fade a scrolling box's bottom edge while more of it
 *  lies below, and none once it is scrolled to its end or fits. A control
 *  scrolled into view stops above the fade, as its scroll padding is the
 *  fade's height. The fade takes at most the box's lower half, so a short
 *  box at a large text keeps its top in sight. */
export const moreBelowClass =
    "scroll-pb-12 [mask-image:linear-gradient(to_bottom,black_max(50%,calc(100%-3rem)),transparent)]";

/** Whether more of the box `element` scrolls lies below its bottom edge,
 *  followed as it scrolls or its content or size changes. */
export function useMoreBelow(element: HTMLElement | null) {
    const [isMoreBelow, setMoreBelow] = useState(false);
    useEffect(() => {
        if (!element) return;
        const measure = () =>
            setMoreBelow(
                element.scrollTop + element.clientHeight <
                    element.scrollHeight - 1,
            );
        measure();
        element.addEventListener("scroll", measure, { passive: true });
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        for (const child of element.children) observer.observe(child);
        return () => {
            element.removeEventListener("scroll", measure);
            observer.disconnect();
        };
    }, [element]);
    return isMoreBelow;
}
