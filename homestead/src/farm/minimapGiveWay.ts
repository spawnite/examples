import { useLayoutEffect, useState } from "react";

/** A phone's map side, as `smallMinimapClass` gives it, in CSS pixels. */
export const smallMinimapSide = 112;

/** A finger's least press, the smallest side the map gives way to. */
const fingerSide = 44;

/** The boxes `element` lays out in its flow: its children, and theirs
 *  through each `display: contents` wrapper, as a Panel's portal is. One
 *  placed out of the flow, such as the open bag's tray, takes no room. */
function listFlowBoxes(element: Element): Element[] {
    return [...element.children].flatMap((child) => {
        const { display, position } = getComputedStyle(child);
        if (display === "contents") return listFlowBoxes(child);
        if (display === "none" || position === "absolute") return [];
        if (position === "fixed") return [];
        return [child];
    });
}

/** The height `cell`'s stack takes, its padding included: the engine
 *  grows a corner's cell past its stack, so its own box says nothing. */
function readStackHeight(cell: Element) {
    const boxes = listFlowBoxes(cell).map((box) => box.getBoundingClientRect());
    const { paddingTop, paddingBottom } = getComputedStyle(cell);
    const padding =
        Number.parseFloat(paddingTop) + Number.parseFloat(paddingBottom);
    if (boxes.length === 0) return padding;
    const top = Math.min(...boxes.map((box) => box.top));
    const bottom = Math.max(...boxes.map((box) => box.bottom));
    return bottom - top + padding;
}

//  ponytail: the engine lets a screen column's stacks run past its foot,
//  into the app's inset, where they outgrow it, as the map, the coins and
//  the buttons do on a phone held sideways at large text. The map gives
//  way here until a column keeps its bottom cell clear of the inset.
/** The side the map in `plate` takes on a short screen: a phone's 112 px
 *  where its screen column holds every stack, less what they run past the
 *  column's foot otherwise, down to a finger's 44 px. Measured again as
 *  the column, a cell or a stack in it resizes. */
export function useMinimapSide(plate: HTMLElement | null) {
    const [side, setSide] = useState(smallMinimapSide);
    useLayoutEffect(() => {
        const map = plate?.firstElementChild;
        const column = plate?.closest("[data-slot]")?.parentElement;
        if (!map || !column) return;
        const measure = () => {
            const cells = [...column.children];
            const gap = Number.parseFloat(getComputedStyle(column).rowGap) || 0;
            const stacks = cells.reduce(
                (sum, cell) => sum + readStackHeight(cell),
                gap * (cells.length - 1),
            );
            const overflow = stacks - column.clientHeight;
            const now = map.getBoundingClientRect().height;
            const next = Math.min(smallMinimapSide, now - overflow);
            setSide(Math.round(Math.max(fingerSide, next)));
        };
        const sizes = new ResizeObserver(measure);
        const observe = () => {
            sizes.disconnect();
            sizes.observe(column);
            for (const cell of column.children) {
                sizes.observe(cell);
                for (const box of listFlowBoxes(cell)) sizes.observe(box);
            }
        };
        //  A Panel joins or leaves a cell as its portal's wrapper does.
        const joins = new MutationObserver(observe);
        for (const cell of column.children)
            joins.observe(cell, { childList: true });
        observe();
        return () => {
            sizes.disconnect();
            joins.disconnect();
        };
    }, [plate]);
    return side;
}
