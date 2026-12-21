import { useLayoutEffect, useState, type CSSProperties } from "react";

//  ponytail: the engine draws its voice button and frame counter at the top
//  left, and gives a game no inset for them, so this reads the row itself. A
//  live inset from the engine would replace it.

/** The engine's row at the top left, and the slot its place joins. */
const rowSelector = "[data-corner-row]";
const slotSelector = '[data-slot="top-left"]';

/** The right and bottom edges of the engine controls in screen pixels.
 *  Keep the width when the ping loses a digit so the title stays still. */
export function useCornerRowStyle() {
    const [end, setEnd] = useState(0);
    const [bottom, setBottom] = useState(0);
    useLayoutEffect(() => {
        const rows = () => document.querySelectorAll(rowSelector);
        const update = (growOnly: boolean) => {
            // On touch the badge and the buttons stack in separate rows.
            const stacked = window.matchMedia?.("(pointer: coarse)").matches;
            let right = 0;
            let lower = 0;
            for (const row of rows()) {
                const box = row.getBoundingClientRect();
                if (box.width > 0) {
                    right = Math.max(right, box.right);
                    lower = Math.max(lower, box.bottom);
                }
                if (!stacked) break;
            }
            const now = Math.ceil(right);
            setEnd((before) =>
                growOnly && now > 0 ? Math.max(before, now) : now,
            );
            setBottom(Math.ceil(lower));
        };
        const measure = () => update(false);
        measure();
        window.addEventListener("resize", measure);
        //  jsdom, where the tests run, measures nothing.
        if (typeof ResizeObserver !== "function")
            return () => window.removeEventListener("resize", measure);
        const sizes = new ResizeObserver(() => update(true));
        const observe = () => {
            sizes.disconnect();
            for (const row of rows()) sizes.observe(row);
            measure();
        };
        const joins = new MutationObserver(observe);
        const slot = document.querySelector(slotSelector);
        if (slot) joins.observe(slot, { childList: true, subtree: true });
        observe();
        return () => {
            window.removeEventListener("resize", measure);
            sizes.disconnect();
            joins.disconnect();
        };
    }, []);
    // React's CSSProperties omits custom properties.
    return {
        "--ss-corner-end": `${end}px`,
        "--ss-corner-row-bottom": `${bottom}px`,
    } as CSSProperties;
}
