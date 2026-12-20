import { useLayoutEffect, useState } from "react";

//  ponytail: the engine draws its voice button and frame counter at the top
//  left, and gives a game no inset for them, so this reads the row itself. A
//  live inset from the engine would replace it.

/** The engine's row at the top left, and the slot its place joins. */
const rowSelector = "[data-corner-row]";
const slotSelector = '[data-slot="top-left"]';

/** Where the engine's top-left row ends, in CSS pixels from the left, and 0
 *  while it shows nothing. A ping that loses a digit keeps the end where it
 *  was, so nothing beside the row twitches. A new window size measures it
 *  again, since the row's size follows the window's. */
export function useCornerRowEnd() {
    const [end, setEnd] = useState(0);
    useLayoutEffect(() => {
        const read = () => {
            const box = document
                .querySelector(rowSelector)
                ?.getBoundingClientRect();
            return box && box.width > 0 ? Math.ceil(box.right) : 0;
        };
        const measure = () => setEnd(read());
        const grow = () => {
            const now = read();
            setEnd((before) => (now === 0 ? 0 : Math.max(before, now)));
        };
        measure();
        window.addEventListener("resize", measure);
        //  jsdom, where the tests run, measures nothing.
        if (typeof ResizeObserver !== "function")
            return () => window.removeEventListener("resize", measure);
        const sizes = new ResizeObserver(grow);
        const observe = () => {
            sizes.disconnect();
            const row = document.querySelector(rowSelector);
            if (row) sizes.observe(row);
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
    return end;
}
