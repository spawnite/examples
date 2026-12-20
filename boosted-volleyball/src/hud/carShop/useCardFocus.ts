import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from "react";

//  The focus on a list's cards, read by class, since the engine's Button
//  takes no focus handler: which card holds the focus, so its offer is
//  the one the detail and the showroom show, and whether a click lands on
//  the card already chosen, so a click chooses first and acts second.

/** A card's class, which names its id and marks the chosen card. The
 *  engine's plain button draws an off toggle at half its opacity, so the
 *  chosen card is a class rather than a pressed state. */
export function readCardClass(id: string, isChosen: boolean): string {
    return `ss-card ss-card-id-${id}${isChosen ? " is-chosen" : ""}`;
}

const idPrefix = "ss-card-id-";

/** Focus previews the card even when the browser leaves a clicked button unfocused. */
export function focusCard(root: string, id: string) {
    const card = document.querySelector(`.${root} .${idPrefix}${id}`);
    if (card instanceof HTMLElement) card.focus({ preventScroll: true });
}

/** The id of the card under `root` that holds `target`, or null. */
function readCardId(root: string, target: EventTarget | null) {
    if (!(target instanceof Element)) return null;
    const card = target.closest(`.${root} .ss-card`);
    if (!card) return null;
    const named = Array.from(card.classList).find((name) =>
        name.startsWith(idPrefix),
    );
    return named ? named.slice(idPrefix.length) : null;
}

/** A press's claim on the focus: the card it came from, in the page
 *  that sent it, until its answer lands. */
interface FocusHandoff {
    id: string;
    page: Element;
    timer?: number;
}

/** What `useCardFocus` gives its page. */
export interface CardFocus {
    /** Hands the focus to the card `id` as the page opens, from wherever
     *  it stands outside the page, such as the rail button that opened it. */
    enterCard(this: void, id: string | null): void;
    /** Brings the focus back to the card `id` once `settled` does and no
     *  dialog holds the page, where the focus stands nowhere, on the card
     *  or on the detail's action. The player's own move to another control
     *  drops the return, and so do a later press and the page's close. */
    holdFocusFor(this: void, id: string, settled: Promise<unknown>): void;
    /** Whether a press of the card `id` acts: Enter, A, or a click on the
     *  card that was chosen before the click. */
    isActingPress(this: void, id: string): boolean;
    /** Whether Enter or A acts on the chosen item without a cap on the control. */
    needsActionHint: boolean;
    /** Whether another button of the page holds the focus, such as a tab
     *  or a preview scheme, so the hints can say A selects it. */
    isFocusOnControl: boolean;
}

/** Whether a press on `target` runs the detail action under `root`. */
function isActionTarget(
    root: string,
    target: EventTarget | null,
    actsOnSlider: boolean,
): boolean {
    return (
        target instanceof Element &&
        (target.closest(`.${root} :is(.ss-card, .ss-detail-button)`) !== null ||
            (actsOnSlider && target.matches(`.${root} input[type=range]`)))
    );
}

/** Whether `element` is where a press leaves the focus: the handed card or
 *  the detail's action, in the handoff's page. */
function isHandedFocus(handoff: FocusHandoff, element: Element): boolean {
    return (
        handoff.page.contains(element) &&
        (element.classList.contains(`${idPrefix}${handoff.id}`) ||
            element.classList.contains("ss-detail-button"))
    );
}

/** The focus on the cards under the element of class `root`, reporting
 *  each focused card's id to `onFocusCard`. */
export function useCardFocus(
    root: string,
    chosenId: string | null,
    onFocusCard: (id: string, from: EventTarget | null) => void,
    { actsOnSlider = false } = {},
): CardFocus {
    const chosenRef = useRef(chosenId);
    chosenRef.current = chosenId;
    const onFocusRef = useRef(onFocusCard);
    onFocusRef.current = onFocusCard;
    const wasChosenRef = useRef(true);
    const handoffRef = useRef<FocusHandoff | null>(null);
    const [needsActionHint, setNeedsActionHint] = useState(false);
    const [isFocusOnControl, setIsFocusOnControl] = useState(false);
    const dropHandoff = useCallback(() => {
        window.clearTimeout(handoffRef.current?.timer);
        handoffRef.current = null;
    }, []);
    useEffect(() => {
        let pointed: string | null = null;
        const released = () => {
            pointed = null;
        };
        const focused = (event: FocusEvent) => {
            const handoff = handoffRef.current;
            //  A sheet's own controls sit in a dialog: only the player's
            //  move to another control drops the return.
            if (
                handoff &&
                event.target instanceof Element &&
                !event.target.closest("dialog") &&
                !isHandedFocus(handoff, event.target)
            )
                dropHandoff();
            const action = isActionTarget(root, event.target, actsOnSlider);
            setNeedsActionHint(
                action &&
                    event.target instanceof Element &&
                    !event.target.querySelector(".ss-k-confirm"),
            );
            setIsFocusOnControl(
                !action &&
                    event.target instanceof Element &&
                    event.target.closest(`.${root} button`) !== null,
            );
            const id = readCardId(root, event.target);
            if (id !== null)
                onFocusRef.current(
                    id,
                    pointed === id ? null : event.relatedTarget,
                );
        };
        //  The focus leaving for nowhere fires no focusin.
        const blurred = (event: FocusEvent) => {
            if (event.relatedTarget !== null) return;
            setNeedsActionHint(false);
            setIsFocusOnControl(false);
        };
        const pressed = (event: PointerEvent) => {
            const id = readCardId(root, event.target);
            pointed = id;
            if (id !== null) wasChosenRef.current = id === chosenRef.current;
        };
        document.addEventListener("pointerup", released, true);
        document.addEventListener("pointercancel", released, true);
        document.addEventListener("focusin", focused);
        document.addEventListener("focusout", blurred);
        document.addEventListener("pointerdown", pressed, { capture: true });
        return () => {
            document.removeEventListener("pointerup", released, true);
            document.removeEventListener("pointercancel", released, true);
            document.removeEventListener("focusin", focused);
            document.removeEventListener("focusout", blurred);
            document.removeEventListener("pointerdown", pressed, {
                capture: true,
            });
            dropHandoff();
        };
    }, [root, actsOnSlider, dropHandoff]);
    const enterCard = useCallback(
        (id: string | null) => {
            if (id === null) return;
            const active = document.activeElement;
            if (active?.closest(`.${root}`)) return;
            focusCard(root, id);
        },
        [root],
    );

    // Wait for the answer and its controls to commit together. A settled
    // purchase promise can still have a disabled action on the page.
    const [answered, setAnswered] = useState<FocusHandoff | null>(null);
    useLayoutEffect(() => {
        if (!answered) return;
        const handoff = answered;
        const { id, page } = handoff;
        //  A sheet hands the focus back as it closes, so the return
        //  waits for no dialog to stand open, a few seconds at most.
        let tries = 0;
        const tryReturn = () => {
            if (handoffRef.current !== handoff) return;
            if (document.querySelector("dialog[open]") && tries++ < 40) {
                handoff.timer = window.setTimeout(tryReturn, 50);
                return;
            }
            handoffRef.current = null;
            const active = document.activeElement;
            if (
                active !== null &&
                active !== document.body &&
                !isHandedFocus(handoff, active)
            )
                return;
            // The Shop replaces the whole board on inspection. Never
            // land on a second Buy after an uncertain answer.
            const card =
                page.querySelector(`.${idPrefix}${id}`) ??
                page.querySelector(
                    ".ss-inspect .ss-detail-button:enabled:not(.ss-k-quiet)",
                ) ??
                page.querySelector(".ss-shop-back");
            if (card instanceof HTMLElement)
                card.focus({ preventScroll: true });
        };

        tryReturn();
        return () => window.clearTimeout(handoff.timer);
    }, [answered]);
    const holdFocusFor = useCallback(
        (id: string, settled: Promise<unknown>) => {
            const page = document.querySelector(`.${root}`);
            if (!page) return;
            dropHandoff();
            const handoff: FocusHandoff = { id, page };
            handoffRef.current = handoff;

            const answer = () => {
                if (handoffRef.current === handoff) setAnswered(handoff);
            };
            settled.then(answer, answer);
        },
        [root, dropHandoff],
    );
    const isActingPress = useCallback((id: string) => {
        const wasChosen = wasChosenRef.current;
        wasChosenRef.current = true;
        return wasChosen && id === chosenRef.current;
    }, []);
    return {
        enterCard,
        holdFocusFor,
        isActingPress,
        needsActionHint,
        isFocusOnControl,
    };
}
