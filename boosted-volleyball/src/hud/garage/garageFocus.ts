// Keep this in step with the two columns of .is-swatches.
const swatchColumns = 2;

/** Walk the editor by rows. A drag on the car can leave the keyboard
 *  without a target. The next arrow returns to the draft in that case.
 *  True takes the key, false leaves it to the slider, and undefined
 *  lets Home move between the editor, search strip and rail. */
export function moveGarageFocus(root: Element, code: string) {
    const page = root.querySelector(".ss-garage");
    if (!page) return;
    const active = document.activeElement;
    const choice = page.querySelector<HTMLElement>(
        ".ss-card.is-chosen, .ss-number-slider",
    );
    if (!active || active === document.body) {
        choice?.focus({ preventScroll: true });
        return true;
    }
    if (!page.contains(active)) return;

    const horizontal = code === "ArrowLeft" || code === "ArrowRight";
    if (horizontal && active instanceof HTMLInputElement) return false;
    const back = page.querySelector<HTMLElement>(".ss-k-foot-back");
    const forward = code === "ArrowDown" || code === "ArrowRight";
    const step = forward ? 1 : -1;
    const row = active.closest(
        ".ss-garage-tabs, .ss-number-steps, .ss-garage-cards, .ss-showroom-bar",
    );
    const buttons = Array.from(
        row?.querySelectorAll<HTMLElement>(
            'button:enabled, input[type="range"]',
        ) ?? [],
    );
    const index = buttons.findIndex((item) => item === active);
    const columns = row?.classList.contains("is-swatches") ? swatchColumns : 1;
    const isList = row?.classList.contains("ss-garage-cards");
    const equip = page.querySelector<HTMLElement>(".ss-detail-button:enabled");
    const retry = page.querySelector<HTMLElement>(
        ".ss-studio-note button:enabled",
    );
    const bar =
        retry && active !== retry
            ? retry
            : page.querySelector<HTMLElement>(
                  ".ss-showroom-bar button:enabled",
              );
    let next: HTMLElement | undefined | null;
    // Back stands alone on the last row, under the car's controls.
    if (active === back) next = code === "ArrowUp" ? bar : null;
    else if (active === retry) next = forward ? bar : (equip ?? choice);
    else if (horizontal) {
        const column = index % columns;
        if (!isList || (column + step >= 0 && column + step < columns))
            next = buttons[index + step];
    } else if (row?.classList.contains("ss-garage-tabs")) {
        if (!forward) {
            // Let Home step up from the first tab to search or the rail.
            buttons[0]?.focus({ preventScroll: true });
            return;
        }
        next = choice;
    } else if (row?.classList.contains("ss-showroom-bar")) {
        next = forward ? back : (retry ?? equip ?? choice);
    } else {
        if (isList) next = buttons[index + step * columns];
        if (!next && forward) next = (active === equip ? null : equip) ?? bar;
        if (!next && !forward)
            next =
                active === equip
                    ? choice
                    : page.querySelector<HTMLElement>(
                          ".ss-garage-tabs .is-current",
                      );
    }
    next?.focus({ preventScroll: true });
    return true;
}
