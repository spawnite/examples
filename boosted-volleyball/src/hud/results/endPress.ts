import {
    InputKind,
    isKeyRepeat,
    readBoundKeys,
    takeInput,
    useMenu,
} from "@spawnite/engine";
import { balls } from "../../ball/balls";
import { driving } from "../../car/inputs";
import { endTiming } from "../../rules/endTiming";
import { isDialogInFront } from "../home/dialog";
import { footerPressCounts } from "./footerPress";

// The set counts as a car control even though SetHud unmounts at the verdict.
const carControls = [
    ...Object.values(driving.inputs),
    driving.actions.ballCam,
    driving.actions.look,
    balls.actions.set,
];

export enum EndPressPhase {
    LineUp = "line-up",
    Pending = "pending",
    Counting = "counting",
    Settled = "settled",
}

export enum EndControl {
    Key = "key",
    Pad = "pad",
    Mouse = "mouse",
    Touch = "touch",
    Footer = "footer",
    Menu = "menu",
    Held = "held",
}

export enum EndPressAction {
    Ignore = "ignore",
    Skip = "skip",
    Settle = "settle",
}

interface EndPressTime {
    phase: EndPressPhase;
    /** Since the verdict for the line-up, or the board opening for all
     *  three board phases. A late report never resets the hand-off. */
    milliseconds: number;
}

type Control = EndControl | (typeof carControls)[number];

/** Decide at the start of a press. A winner still on the controls from the
 *  last rally never ends the line-up with them, the mouse buttons bound to
 *  the car among them. A loser skips with those same controls. */
export function readEndPress(
    { phase, milliseconds }: EndPressTime,
    control: Control,
    isWinner: boolean,
): EndPressAction {
    if (
        control === EndControl.Menu ||
        control === EndControl.Held ||
        (isWinner && carControls.some((input) => input === control))
    )
        return EndPressAction.Ignore;
    switch (phase) {
        case EndPressPhase.LineUp:
            return control !== EndControl.Footer &&
                footerPressCounts(
                    0,
                    milliseconds,
                    endTiming.skip - endTiming.verdict,
                )
                ? EndPressAction.Skip
                : EndPressAction.Ignore;
        case EndPressPhase.Counting:
            return footerPressCounts(0, milliseconds)
                ? EndPressAction.Settle
                : EndPressAction.Ignore;
        case EndPressPhase.Pending:
        case EndPressPhase.Settled:
            return EndPressAction.Ignore;
    }
}

const mouseButtons = [
    "MouseLeft",
    "MouseMiddle",
    "MouseRight",
    "MouseBack",
    "MouseForward",
] as const;

/** A pointer also reaches the window when the engine keeps its binding. */
function readPointerControl(event: PointerEvent): Control {
    if (event.target instanceof Element) {
        if (event.target.closest(".ss-res-buttons")) return EndControl.Footer;
        if (event.target.closest("button, [role=button]"))
            return EndControl.Menu;
    }
    if (event.pointerType !== "mouse")
        return event.target instanceof HTMLCanvasElement
            ? EndControl.Touch
            : EndControl.Menu;
    const code = mouseButtons[event.button];
    return (
        carControls.find((input) => {
            const keys =
                "kind" in input && input.kind === InputKind.Axis
                    ? [
                          ...(input.keys?.negative ?? []),
                          ...(input.keys?.positive ?? []),
                      ]
                    : input.keys;
            return readBoundKeys({ name: input.name, keys }).some(
                (key) => key === code,
            );
        }) ?? EndControl.Mouse
    );
}

/** The engine routes a winner's car keys and pad controls past the panel,
 *  even a trigger crossing half travel, to a car the room holds still. A
 *  board press continues to the focused button. */
export function listenEndPress(
    isWinner: boolean,
    readTime: () => EndPressTime,
    act: (action: EndPressAction) => void,
) {
    const begin = (control: Control) => {
        const menu = useMenu.getState();
        const action = readEndPress(
            readTime(),
            menu.open || menu.settingsOpen || isDialogInFront()
                ? EndControl.Menu
                : control,
            isWinner,
        );
        if (action !== EndPressAction.Ignore) act(action);
        return action === EndPressAction.Skip;
    };
    const release = takeInput({
        keepInputs: isWinner ? carControls : [],
        onKey: (event) =>
            begin(
                event.type === "keydown" && !isKeyRepeat(event)
                    ? EndControl.Key
                    : EndControl.Held,
            ),
        onGamepad: () => begin(EndControl.Pad),
    });
    const onPointer = (event: PointerEvent) => begin(readPointerControl(event));
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
        release();
        window.removeEventListener("pointerdown", onPointer, true);
    };
}
