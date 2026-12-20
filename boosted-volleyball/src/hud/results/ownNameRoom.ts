import { useId, useLayoutEffect } from "react";

/** One canvas to measure names with, made on first use. */
let measure: CanvasRenderingContext2D | null | undefined;

/** The width `text` takes in `element`'s font, or null where the page
 *  cannot measure text, as under a test's DOM. */
function measureText(element: HTMLElement, text: string): number | null {
    if (measure === undefined)
        measure = document.createElement("canvas").getContext("2d");
    if (!measure) return null;
    //  From the longhands: Chrome reads the `font` shorthand as "" where a
    //  longhand has no place in it, such as the rows' tabular figures, and
    //  the canvas then measures in its 10 px default.
    const style = getComputedStyle(element);
    measure.font = [
        style.fontStyle,
        style.fontWeight,
        style.fontSize,
        style.fontFamily,
    ]
        .filter(Boolean)
        .join(" ");
    return measure.measureText(text).width;
}

/** The width a board row's name has beside the other parts of its cell,
 *  the same whether the name shows or not. */
export function readNameRoom(name: HTMLElement): number {
    const cell = name.parentElement;
    if (!cell) return 0;
    const others = [...cell.children].filter(
        (part) =>
            part !== name && getComputedStyle(part).position !== "absolute",
    );
    const gap = Number.parseFloat(getComputedStyle(cell).columnGap) || 0;
    return (
        cell.clientWidth -
        others.reduce(
            (sum, part) => sum + part.getBoundingClientRect().width,
            0,
        ) -
        gap * others.length
    );
}

/** Whether `name` would show its first letter and an ellipsis, or less:
 *  too little for two letters and the ellipsis, or for a name of two
 *  letters or fewer whole. */
export function isNameTight(name: HTMLElement): boolean {
    const text = name.textContent ?? "";
    const need = measureText(
        name,
        text.length <= 2 ? text : `${text.slice(0, 2)}…`,
    );
    return need !== null && readNameRoom(name) < need;
}

/** Hides the player's own name from sight, never from a screen reader,
 *  where beside YOU, MVP and the rank it would read as one letter: YOU
 *  already names the row. Every other name keeps its ellipsis. Returns the
 *  class that names the board it checks. It checks as `watched`, the own
 *  row's name and tags, changes, as the board or a part of the row
 *  resizes, and as a font finishes loading. */
export function useOwnNameRoom(watched: string): string {
    const boardId = useId();
    const boardClass = `ss-res-board-${boardId.replace(/[^\w-]/g, "")}`;
    useLayoutEffect(() => {
        const board = document.querySelector<HTMLElement>(`.${boardClass}`);
        if (!board) return;
        const names = () =>
            board.querySelectorAll<HTMLElement>(
                ".ss-res-line.is-you .ss-res-name",
            );
        const check = () => {
            for (const name of names())
                name.toggleAttribute("data-tight", isNameTight(name));
        };
        check();
        const fonts = document.fonts as FontFaceSet | undefined;
        fonts?.addEventListener("loadingdone", check);
        //  The board for the screen's size, the name's cell for a stat
        //  column that widens, and the row's other parts for a badge or a
        //  tag that settles after the first draw.
        const observer =
            typeof ResizeObserver === "undefined"
                ? null
                : new ResizeObserver(check);
        observer?.observe(board);
        for (const name of names()) {
            const cell = name.parentElement;
            if (cell) observer?.observe(cell);
            for (const part of cell?.children ?? [])
                if (part !== name) observer?.observe(part);
        }
        return () => {
            observer?.disconnect();
            fonts?.removeEventListener("loadingdone", check);
        };
    }, [boardClass, watched]);
    return boardClass;
}
