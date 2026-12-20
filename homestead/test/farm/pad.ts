import { act } from "@testing-library/react";
import { InputType, readPreferredInput } from "@spawnite/engine";
import { onTestFinished, vi } from "vitest";

//  A pad as the page's own reader meets it: a standard pad the browser's
//  `navigator.getGamepads()` lists, read on each animation frame once the
//  page hears the keys and pads, as `trackMovementKeys` does.

//  ponytail: the engine's testing entry connects no virtual pad and draws
//  no page, so a test stands a pad in the browser's list and lays out the
//  boxes jsdom leaves at nought. A virtual pad in the testing entry lifts
//  it.

/** The standard pad's button indices the tests press. */
export const padButton = {
    A: 0,
    B: 1,
    X: 2,
    Y: 3,
    RightBumper: 5,
    LeftTrigger: 6,
    View: 8,
    LeftStick: 10,
    DpadUp: 12,
    DpadDown: 13,
    DpadLeft: 14,
    DpadRight: 15,
} as const;

/** The ids the browser gives an Xbox and a Nintendo pad. */
export const padIds = {
    xbox: "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)",
    nintendo: "Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)",
} as const;

/** A standard pad at rest in the browser's list, until the test ends,
 *  once the page's reader has polled it. At the end a mouse's move puts
 *  the pad down, so the next test's prompts start on the keys. */
export async function connectPad(id: string = padIds.xbox) {
    const pad = {
        id,
        index: 0,
        mapping: "standard",
        connected: true,
        timestamp: 0,
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, () => ({
            pressed: false,
            touched: false,
            value: 0,
        })),
    };
    const { navigator, document } = window;
    const getGamepads = Object.getOwnPropertyDescriptor(
        navigator,
        "getGamepads",
    );
    Object.defineProperty(navigator, "getGamepads", {
        configurable: true,
        value: () => [pad],
    });
    //  jsdom's page never has the focus, and the reader reads only then.
    const hasFocus = document.hasFocus;
    document.hasFocus = () => true;
    onTestFinished(() => {
        if (getGamepads)
            Object.defineProperty(navigator, "getGamepads", getGamepads);
        else Reflect.deleteProperty(navigator, "getGamepads");
        document.hasFocus = hasFocus;
        putDownPad();
        //  The page's files share one worker, so a pad left in hand turns
        //  every prompt of the next file to the pad's buttons.
        if (readPreferredInput() === InputType.Gamepad)
            throw new Error(
                "the pad stayed in hand after the test: no reader of the keys and mouse heard the mouse's move, so mount trackMovementKeys before connectPad, for its stop to run after the pad is put down",
            );
    });
    window.dispatchEvent(new Event("gamepadconnected"));
    await waitFrames();
    return pad;
}

/** A pad `connectPad` stood in the browser's list. */
export type Pad = Awaited<ReturnType<typeof connectPad>>;

/** Waits two animation frames, so the page's reader polls the pad. */
export const waitFrames = () =>
    act(
        () =>
            new Promise<void>((resolve) =>
                requestAnimationFrame(() =>
                    requestAnimationFrame(() => resolve()),
                ),
            ),
    );

/** Sets `pad`'s button at `index` down or up, and waits two frames. */
async function setPadButton(pad: Pad, index: number, isDown: boolean) {
    const button = pad.buttons[index];
    if (!button) throw new Error(`the pad has no button ${index}`);
    const value = isDown ? 1 : 0;
    Object.assign(button, { pressed: isDown, touched: isDown, value });
    await waitFrames();
}

/** Holds `pad`'s button at `index` down for two frames, and on. */
export const holdPad = (pad: Pad, index: number) =>
    setPadButton(pad, index, true);

/** Lets go of `pad`'s button at `index`, and waits two frames. */
export const releasePad = (pad: Pad, index: number) =>
    setPadButton(pad, index, false);

/** Presses and lets go of `pad`'s button at `index`, two frames each. */
export async function pressPad(pad: Pad, index: number) {
    await holdPad(pad, index);
    await releasePad(pad, index);
}

/** Takes a pad up, as a player's first press of one does, so the prompts
 *  follow it until the test ends. The left stick's press, which the farm
 *  binds to nothing, takes it up. */
export async function takeUpPad(id?: string) {
    const pad = await connectPad(id);
    await pressPad(pad, padButton.LeftStick);
    return pad;
}

/** Moves the mouse far enough to take the prompts back from a pad, as a
 *  pointer event, which the page hears a mouse through. */
function putDownPad() {
    act(() => {
        for (const clientX of [0, 40])
            window.dispatchEvent(
                new PointerEvent("pointermove", {
                    pointerType: "mouse",
                    clientX,
                    clientY: 0,
                }),
            );
    });
}

/** Draws every element, until the test ends: the pad's route moves the
 *  focus only to a control the page draws, which jsdom draws none of. */
export function drawEveryControl() {
    //  jsdom builds no DOMRectList, so an array of one box stands in.
    const drawn = vi
        .spyOn(Element.prototype, "getClientRects")
        .mockImplementation(
            () => [DOMRect.fromRect()] as unknown as DOMRectList,
        );
    onTestFinished(() => drawn.mockRestore());
}

/** Lays each element out at the box `readBox` gives it, until the test
 *  ends, where jsdom leaves every box at nought. */
export function placeBoxes(readBox: (element: HTMLElement) => DOMRect) {
    const box = vi
        .spyOn(HTMLElement.prototype, "getBoundingClientRect")
        .mockImplementation(function (this: HTMLElement) {
            return readBox(this);
        });
    onTestFinished(() => box.mockRestore());
}
