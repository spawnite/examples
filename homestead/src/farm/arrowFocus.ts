//  ponytail: a walk of the focus by the arrow keys for two panels, the
//  bag and the book, until the engine's menu navigation moves the focus
//  between a window's controls for the arrows and a pad's stick alike, as
//  Unity's automatic navigation and Godot's focus neighbours do. The
//  engine piece would take this rule, run it in every Window, and drop
//  this file.

/** Where an arrow key moves the focus. */
export enum FocusStep {
    Up = "up",
    Down = "down",
    Left = "left",
    Right = "right",
}

/** Each arrow key's step. */
export const arrowSteps: Readonly<Record<string, FocusStep>> = {
    ArrowUp: FocusStep.Up,
    ArrowDown: FocusStep.Down,
    ArrowLeft: FocusStep.Left,
    ArrowRight: FocusStep.Right,
};

/** Where one control stands on screen, as `getBoundingClientRect` reads it. */
type Box = Pick<DOMRectReadOnly, "left" | "right" | "top" | "bottom">;

/** A control the focus may move to, and where it stands. */
export interface FocusSpot<Control> {
    control: Control;
    box: Box;
}

/** What `findFocusStep` takes. */
export interface FocusStepOptions<Control> {
    /** Where the focus stands now. */
    from: Box;
    /** The column `from` stands in, which up and down keep to. */
    column: Box;
    controls: readonly FocusSpot<Control>[];
    step: FocusStep;
}

const middleX = (box: Box) => (box.left + box.right) / 2;
const middleY = (box: Box) => (box.top + box.bottom) / 2;

/** Whether `a` and `b` share a line across, as two controls of one row. */
const isSameRow = (a: Box, b: Box) => a.top < b.bottom && b.top < a.bottom;

/** The nearest of `spots` by `distance`, or none. */
function findNearest<Control>(
    spots: readonly FocusSpot<Control>[],
    distance: (box: Box) => number,
) {
    let nearest: FocusSpot<Control> | undefined;
    for (const spot of spots)
        if (!nearest || distance(spot.box) < distance(nearest.box))
            nearest = spot;
    return nearest?.control;
}

/** The control an arrow moves the focus to, or none at an edge, where it
 *  stays. Up and down move to the nearest row above or below in the same
 *  column, then to that row's control nearest across, so a row with no
 *  pin still takes the focus. Left and right move along the same row
 *  first, from a good to its pin, and past its end to the nearest row of
 *  the next column, which may be shorter, never to another row of the
 *  same column. */
export function findFocusStep<Control>({
    from,
    column,
    controls,
    step,
}: FocusStepOptions<Control>): Control | undefined {
    if (step === FocusStep.Up || step === FocusStep.Down) {
        const sign = step === FocusStep.Down ? 1 : -1;
        const along = (box: Box) => sign * (middleY(box) - middleY(from));
        const ahead = controls.filter(
            ({ box }) =>
                along(box) > 0 &&
                !isSameRow(box, from) &&
                middleX(box) >= column.left &&
                middleX(box) <= column.right,
        );
        const nextRow = findNearest(ahead, along);
        const row = ahead.find(({ control }) => control === nextRow)?.box;
        if (!row) return undefined;
        return findNearest(
            ahead.filter(({ box }) => isSameRow(box, row)),
            (box) => Math.abs(middleX(box) - middleX(from)),
        );
    }
    //  Wholly to that side, edge past edge, since a good's button is as
    //  wide as its name and a shorter name's middle stands further left.
    const isRight = step === FocusStep.Right;
    const gap = (box: Box) =>
        isRight ? box.left - from.right : from.left - box.right;
    const inRow = controls.filter(
        ({ box }) => gap(box) >= 0 && isSameRow(box, from),
    );
    if (inRow.length > 0) return findNearest(inRow, gap);
    //  Past the row's end, only the next column, never another row of
    //  this one.
    const nextColumn = controls.filter(({ box }) =>
        isRight ? middleX(box) > column.right : middleX(box) < column.left,
    );
    return findNearest(nextColumn, (box) =>
        Math.abs(middleY(box) - middleY(from)),
    );
}

/** What `takeArrowKey` takes. */
export interface ArrowKeyOptions {
    /** The panel's controls: the arrows walk the buttons inside it. */
    area: HTMLElement | null;
    /** The column the focused control stands in, which up and down keep
     *  to. Left out, the whole area is one column. */
    findColumn?: (focused: Element) => Element | undefined;
    /** Where the walk starts while none of the area's controls holds the
     *  focus: at its first control. Left out, at the area's first. */
    start?: HTMLElement | null;
}

/** The walk `moveArrowFocus` takes: `takeArrowKey`'s options, each
 *  filled in. */
interface ArrowWalk extends Required<ArrowKeyOptions> {
    area: HTMLElement;
}

/** Moves the focus one arrow `step` among the buttons of `area`, from the
 *  focused one, or to the first of `start` where none of them holds it,
 *  else to the control the window marks `autofocus`; at an edge it
 *  stays. The control it reaches scrolls into view. */
function moveArrowFocus(
    step: FocusStep,
    { area, findColumn, start }: ArrowWalk,
) {
    const controls = [...area.querySelectorAll<HTMLElement>("button")]
        .filter((control) => !control.matches(":disabled, [inert] *"))
        .map((control) => ({
            control,
            box: control.getBoundingClientRect(),
        }));
    const focused = document.activeElement;
    const from = controls.find(({ control }) => control === focused);
    const column = focused && findColumn(focused);
    //  A page with no control, such as a done chapter's route, falls
    //  back to where the window put the focus as it opened.
    const first =
        controls.find(({ control }) => !start || start.contains(control)) ??
        controls.find(({ control }) => control.hasAttribute("autofocus")) ??
        controls[0];
    const next =
        from && column
            ? findFocusStep({
                  from: from.box,
                  column: column.getBoundingClientRect(),
                  controls,
                  step,
              })
            : first?.control;
    next?.focus({ preventScroll: true });
    next?.scrollIntoView({ block: "nearest" });
}

/** Whether a key is the open panel's that holds `area`: aimed inside its
 *  window, or at the page, where the focus falls as a control it stood
 *  on goes. A key aimed at a window or a menu over it, such as the
 *  shop or the settings' tabs, stays that one's. */
export function isPanelKey(event: KeyboardEvent, area: HTMLElement | null) {
    const { target } = event;
    if (!(target instanceof Node) || target === document.body) return true;
    return area?.closest("[role=dialog]")?.contains(target) ?? false;
}

/** What an open panel does with an arrow key aimed at it, as
 *  `isPanelKey` reads it: moves the focus through its `area`'s buttons,
 *  as `findFocusStep` walks them, and says it used the key. Every other
 *  key it leaves. */
export function takeArrowKey(
    event: KeyboardEvent,
    {
        area,
        findColumn = () => area ?? undefined,
        start = null,
    }: ArrowKeyOptions,
) {
    if (!Object.hasOwn(arrowSteps, event.code) || !area) return false;
    moveArrowFocus(arrowSteps[event.code], { area, findColumn, start });
    return true;
}
