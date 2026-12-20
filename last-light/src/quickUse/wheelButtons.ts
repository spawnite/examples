//  Whose each mouse button is under the wheel: a button pressed while the
//  wheel is open is the wheel's until it is let go, and every other is
//  play's, whichever else is held beside it.

/** The buttons held, and those of them the wheel owns, each as the bits of
 *  a pointer event's `buttons`. */
export interface WheelButtons {
    held: number;
    owned: number;
}

export const noButtons: WheelButtons = { held: 0, owned: 0 };

/** The buttons after an event that leaves `buttons` held, and whether the
 *  event goes on to play's own listeners: any while the wheel is shut, and
 *  under it only the letting go of a button that is play's. */
export function stepWheelButtons(
    { held, owned }: WheelButtons,
    buttons: number,
    isOpen: boolean,
): { state: WheelButtons; isPassedOn: boolean } {
    const pressed = buttons & ~held;
    const releasedOfPlay = held & ~buttons & ~owned;
    return {
        state: {
            held: buttons,
            owned: (isOpen ? owned | pressed : owned) & buttons,
        },
        isPassedOn: !isOpen || releasedOfPlay !== 0,
    };
}
