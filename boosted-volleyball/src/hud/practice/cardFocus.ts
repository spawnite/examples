//  Where an arrow moves the focus on a practice card: to the nearest press
//  that way, as a console menu's d-pad does, or along the presses in
//  order where the page lays none out.

/** A press's box on the page, as `getBoundingClientRect` gives it. */
export interface FocusBox {
    left: number;
    top: number;
    width: number;
    height: number;
}

const arrows: Readonly<Record<string, readonly [number, number]>> = {
    ArrowRight: [1, 0],
    ArrowLeft: [-1, 0],
    ArrowDown: [0, 1],
    ArrowUp: [0, -1],
};

const centre = (box: FocusBox) => ({
    x: box.left + box.width / 2,
    y: box.top + box.height / 2,
});

/** The press `key` moves the focus to from the one at `at` (-1 for none),
 *  among presses laid out in `boxes`, or null for a key that is no arrow.
 *  Right and Left stay on the press's row, and an arrow with nothing that
 *  way keeps the focus where it is. */
export function readFocusStep(
    boxes: readonly FocusBox[],
    at: number,
    key: string,
): number | null {
    const arrow = arrows[key];
    if (!arrow || boxes.length === 0) return null;
    if (at < 0 || at >= boxes.length) return 0;
    const [dx, dy] = arrow;
    if (!boxes.some((box) => box.width > 0 || box.height > 0)) {
        return (at + dx + dy + boxes.length) % boxes.length;
    }
    const from = boxes[at];
    const mid = centre(from);
    let best = at;
    let bestScore = Infinity;
    boxes.forEach((box, index) => {
        if (index === at) return;
        //  The gap between the facing edges, negative where the box is
        //  not that way.
        const gap =
            dx > 0
                ? box.left - (from.left + from.width)
                : dx < 0
                  ? from.left - (box.left + box.width)
                  : dy > 0
                    ? box.top - (from.top + from.height)
                    : from.top - (box.top + box.height);
        if (gap < -1) return;
        if (
            dx !== 0 &&
            (box.top >= from.top + from.height ||
                box.top + box.height <= from.top)
        )
            return;
        const there = centre(box);
        const across =
            dx !== 0 ? Math.abs(there.y - mid.y) : Math.abs(there.x - mid.x);
        //  The nearer row wins over the nearer column.
        const score = gap + 2 * across;
        if (score < bestScore) {
            bestScore = score;
            best = index;
        }
    });
    return best;
}

/** Moves the focus to the live press `key` points at among `root`'s, from
 *  the one that holds the focus, or to the first where none in `root`
 *  does: whether `key` was an arrow. */
export function stepFocusInside(root: Element, key: string) {
    const presses = [
        ...root.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
    ];
    const at = presses.findIndex((press) => press === document.activeElement);
    const next = readFocusStep(
        presses.map((press) => press.getBoundingClientRect()),
        at,
        key,
    );
    if (next === null) return false;
    presses[next]?.focus();
    return true;
}
