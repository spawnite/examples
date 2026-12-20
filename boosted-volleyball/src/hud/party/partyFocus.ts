import { GamepadButton, takeInput } from "@spawnite/engine";
import { useEffect } from "react";
import { isStudioOpening } from "../carPreview/studioOpening";
import { isDialogInFront } from "../home/dialog";
import type { MenuPressControl } from "../kit/menu";

//  The way to the party on the cars for a keyboard and a pad: the mode
//  column's arrows and the d-pad stay on the menu, so one press of its own
//  walks the members' tags, and the press that selects opens the card.

/** The party's press: P on a keyboard, View on a pad, which the home
 *  gives nothing else. */
export const partyPress: MenuPressControl = {
    code: "KeyP",
    pad: GamepadButton.Select,
};

/** Moves the focus to the member's tag after the focused one, wrapping,
 *  and answers whether any tag takes it. */
export function focusNextPlate(): boolean {
    //  The strip's marks and its Friends where the strip shows, beside the
    //  key's cap, in a fixed row; the tags on the sand otherwise.
    const marks = [
        ...document.querySelectorAll<HTMLButtonElement>(
            ".ss-party-strip button.ss-party-mark, .ss-party-strip button.ss-party-friends",
        ),
    ];
    const plates =
        marks.length > 0
            ? marks
            : [
                  ...document.querySelectorAll<HTMLButtonElement>(
                      ".ss-plate-pane.is-tag .ss-plate-button",
                  ),
              ];
    if (plates.length === 0) return false;
    const at = plates.findIndex((plate) => plate === document.activeElement);
    plates[(at + 1) % plates.length]?.focus({ preventScroll: true });
    return true;
}

/** Takes the party's press while the home shows the party on the cars;
 *  a card or an ask in front keeps every press its own. */
export function usePartyFocusKey() {
    useEffect(
        () =>
            takeInput({
                onKey: (event) => {
                    if (event.type !== "keydown" || event.repeat) return false;
                    if (event.code !== partyPress.code) return false;
                    //  The camera flying into a studio takes no press.
                    if (isDialogInFront() || isStudioOpening()) return false;
                    return focusNextPlate();
                },
                onGamepad: (button) => {
                    if (
                        button !== partyPress.pad ||
                        isDialogInFront() ||
                        isStudioOpening()
                    )
                        return false;
                    return focusNextPlate();
                },
            }),
        [],
    );
}
