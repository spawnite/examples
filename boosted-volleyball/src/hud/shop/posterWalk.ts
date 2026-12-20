/** One tall feature beside two companions, then rows of three.
 * The feature remembers which companion sent the player left. */
export function posterStep(
    index: number,
    code: string,
    count: number,
    companion: number,
    isStacked = false,
) {
    const left = code === "ArrowLeft";
    const right = code === "ArrowRight";
    const up = code === "ArrowUp";
    if (up && (index === 0 || (!isStacked && index === 1))) return;
    if (isStacked) {
        if (up) return index - 1;
        return code === "ArrowDown" ? Math.min(index + 1, count - 1) : index;
    }
    if (index === 0) {
        if (right) return Math.min(companion, count - 1);
        return code === "ArrowDown" && count > 3 ? 3 : index;
    }
    if (index < 3) {
        if (left) return 0;
        if (right) return index;
        if (up) return 1;
        if (index === 1) return Math.min(2, count - 1);
        return count > 3 ? Math.min(5, count - 1) : index;
    }
    if (left) return index % 3 === 0 ? index : index - 1;
    if (right) return index % 3 === 2 ? index : Math.min(index + 1, count - 1);
    if (up) return index < 6 ? (index === 3 ? 0 : 2) : index - 3;
    return index + 3 < count ? index + 3 : index;
}

/** The offer stays mounted, hidden, while its car is on the way. */
function isInView(element: HTMLElement) {
    return !element.closest("[aria-hidden='true']");
}

/** Shared by the keyboard and d-pad. Up from the top row leaves the
 * poster board for the search strip or rail. */
export function moveShopFocus(page: Element, code: string) {
    const current = document.activeElement;
    const cards = Array.from(page.querySelectorAll<HTMLElement>(".ss-card"));
    const index = cards.findIndex((card) => card === current);
    if (index >= 0) {
        const isStacked =
            cards.length > 1 && cards[0].offsetTop !== cards[1].offsetTop;
        const companion = cards[2]?.classList.contains("is-last") ? 2 : 1;
        const step = posterStep(
            index,
            code,
            cards.length,
            companion,
            isStacked,
        );
        if (step === undefined) return;
        const next = cards[step];
        next.focus({ preventScroll: true });
        if (isStacked || cards.length > 3)
            next.scrollIntoView?.({ block: "nearest" });
        return true;
    }
    if (!current || current === document.body) {
        Array.from(
            page.querySelectorAll<HTMLElement>(
                ".ss-card.is-chosen, .ss-detail-button:enabled, [role=radio][tabindex='0'], .ss-shop-back",
            ),
        )
            .find(isInView)
            ?.focus({ preventScroll: true });
        return true;
    }
    if (!page.contains(current)) return;
    const stops = Array.from(
        page.querySelectorAll<HTMLElement>("button:enabled, input[type=range]"),
    ).filter((button) => button.tabIndex >= 0 && isInView(button));
    const at = stops.findIndex((button) => button === current);
    if (code === "ArrowLeft" || code === "ArrowRight")
        return !(
            current instanceof HTMLInputElement ||
            current.matches("[role=radio]")
        );
    const up = code === "ArrowUp";
    if (up && at === 0) return;
    stops[at + (up ? -1 : 1)]?.focus({ preventScroll: true });
    return true;
}
