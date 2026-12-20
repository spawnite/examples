import { useLoading } from "@spawnite/engine";

/** Whether a press of the trigger fires nothing now, whatever the aim:
 *  the loading screen covers the game, as the engine's `<Weapon>` holds
 *  its own trigger. A captured cursor outlives a scene change's screen,
 *  and alone a press's fire command would run with the steps under it. */
export function isTriggerPressHeld(): boolean {
    return useLoading.getState().covered;
}

/** The left button's bit of a pointer event's `buttons`. */
const leftButton = 1;

const takenButtons = new WeakMap<Event, number>();

/** Notes `click`, a mouse press another use took, such as a tool's swing,
 *  so the trigger keeps no press for a gun not yet in hand from it, whichever heard the click first: a click never both swings a
 *  tool and fires a gun. `buttons` are the bits taken, the left's without
 *  it: a button beside them on the same pointer stays the weapon's. */
export function noteClickTaken(click: Event, buttons = leftButton) {
    takenButtons.set(click, readTakenButtons(click) | buttons);
}

/** The bits of the buttons another use took on `click`. */
export function readTakenButtons(click: Event) {
    return takenButtons.get(click) ?? 0;
}

/** Whether another use took `click`'s left button. */
export function isClickTaken(click: Event) {
    return (readTakenButtons(click) & leftButton) !== 0;
}
