import {
    engineActions,
    InputPrompt,
    InputType,
    Stack,
    takeInput,
    useAction,
    usePreferredInput,
} from "@spawnite/engine";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { farm } from "./farm.plugin";
import { findPadStart } from "./padCards";

/** What `PadCardRow` takes: the cards. A card a press does not act on is
 *  disabled, and a lit card has `aria-pressed`. */
export interface PadCardRowProps {
    children: ReactNode;
}

/** The row's card the d-pad starts on, as `findPadStart` picks it. */
function findStartCard(row: HTMLElement) {
    const cards = [...row.querySelectorAll("button")];
    const start = findPadStart(
        cards.map((card) => ({
            isPressable: !card.disabled,
            isLit: card.getAttribute("aria-pressed") === "true",
        })),
    );
    return start === undefined ? null : cards[start];
}

//  Zelda's and My Time at Portia's d-pads open a list that the stick or
//  the d-pad then walks and A confirms. A press can't both pick a card
//  and move along the row, so a pad picks every card by one rule: the
//  d-pad steps in, moves, and A presses, and a stray tap at a counter
//  spends nothing.
/** The cards of the row at hand, which a pad's `chooseCard` steps into:
 *  the row then holds the input, so the d-pad and the stick walk its
 *  cards from the lit one and A presses one, until B, the row leaving
 *  the screen, its last card that takes a press going, or the pad being
 *  put down. A row with no card that takes a press is not stepped into.
 *  It draws no box of its own, so the cards keep the layout of the panel
 *  round it. */
export function PadCardRow({ children }: PadCardRowProps) {
    const [row, setRow] = useState<HTMLDivElement | null>(null);
    const [isEntered, setIsEntered] = useState(false);
    const [focused, setFocused] = useState<HTMLButtonElement | null>(null);
    const isPad = usePreferredInput() === InputType.Gamepad;
    const [wasPad, setWasPad] = useState(isPad);
    //  Heard whatever the device in hand: `chooseCard` binds pad buttons
    //  alone, and the press that picks a pad up arrives before the page
    //  has drawn the pad as the input in hand.
    useAction(farm.actions.chooseCard, {
        onPress: () => {
            if (row && findStartCard(row)) setIsEntered(true);
        },
    });
    const isHeld = isEntered && row !== null;
    useEffect(() => {
        if (!isHeld || !row) return;
        //  The press is heard before the page draws the pad's controls,
        //  so the row looks again at what it drew: a pad's board can have
        //  no fill to press where the keyboard's had one.
        const start = findStartCard(row);
        if (!start) {
            setIsEntered(false);
            return;
        }
        const giveBack = takeInput({
            root: row,
            onCancel: () => setIsEntered(false),
        });
        const follow = (event: FocusEvent) => {
            if (event.target instanceof HTMLButtonElement)
                setFocused(event.target);
        };
        row.addEventListener("focusin", follow);
        start.focus({ preventScroll: true, focusVisible: true });
        //  As the engine does as the focus moves, so a row that scrolls
        //  shows the card it starts on.
        start.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        //  The last card that took a press went, such as the last offer
        //  bought or a counter closing.
        const watch = new MutationObserver(() => {
            if (!findStartCard(row)) setIsEntered(false);
        });
        watch.observe(row, {
            subtree: true,
            childList: true,
            attributeFilter: ["disabled"],
        });
        return () => {
            watch.disconnect();
            row.removeEventListener("focusin", follow);
            setFocused(null);
            giveBack();
            if (row.contains(document.activeElement))
                (document.activeElement as HTMLElement).blur();
        };
    }, [isHeld, row]);
    if (wasPad !== isPad) {
        setWasPad(isPad);
        if (!isPad) setIsEntered(false);
    }
    return (
        <Stack ref={setRow} className="contents">
            {children}
            {/*  The card the pad stands on shows the button that presses
                 it, in the glyph of the pad in hand. */}
            {isHeld &&
                focused &&
                createPortal(
                    <InputPrompt
                        input={engineActions.interact}
                        className="pointer-events-none absolute top-0.5 right-0.5"
                    />,
                    focused,
                )}
        </Stack>
    );
}
