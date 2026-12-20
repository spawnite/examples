import { useThree } from "@react-three/fiber";
import {
    isCursorCaptured,
    readLocalCharacter,
    useAction,
    useCoarsePointer,
    useMenu,
    useWorld,
} from "@spawnite/engine";
import { useEffect, useRef } from "react";
import { useGroupPanel } from "../group/GroupPanel";
import { useMapScreen } from "../map/MapScreen";
import { isTriggerPressHeld, noteClickTaken } from "../weapons/triggerHold";
import { readQuickItemInHand, readSelectedQuickItem } from "./quickHand";
import {
    startQuickUse,
    stopQuickUse,
    takeQuickItem,
    tapQuickItem,
} from "./quickPage";
import { quickUse } from "./quickUse.plugin";
import {
    closeWheel,
    moveWheel,
    openWheel,
    useQuickWheel,
    wheelHoldSeconds,
} from "./wheel";
import { noButtons, stepWheelButtons } from "./wheelButtons";

//  The presses of quick use on the player's page: Q tapped and held, the
//  pointer's travel over the open wheel, and the left mouse button held to
//  use. The button's press goes no further: a weapon drawn at the use's end
//  fires nothing from it.

/** Whether the page takes a play press now: no menu, no loading screen. */
const isPlayPressTaken = () => useMenu.getState().open || isTriggerPressHeld();

// The map and group window leave movement live while they show.
const isMapOrGroupOpen = () =>
    useMapScreen.getState().isOpen || useGroupPanel.getState().isOpen;

const isQuickKeyTaken = () => isPlayPressTaken() || isMapOrGroupOpen();

export function QuickPresses() {
    return (
        <>
            <QuickKey />
            <UsePress />
            <WheelPointer />
        </>
    );
}

/** Q: a tap takes the item in hand or puts it away, and a hold opens the
 *  wheel, whose release takes what it stands on. On a touch screen the
 *  wheel stays open for a tap on a segment. */
function QuickKey() {
    const world = useWorld();
    const isCoarse = useCoarsePointer();
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const stopTimer = () => {
        if (timerRef.current !== null) clearTimeout(timerRef.current);
        timerRef.current = null;
    };
    useAction(quickUse.actions.item, {
        onPress: () => {
            if (isQuickKeyTaken()) return;
            if (useQuickWheel.getState().isOpen) {
                closeWheel();
                return;
            }
            const character = readLocalCharacter(world);
            if (!character) return;
            stopTimer();
            timerRef.current = setTimeout(() => {
                timerRef.current = null;
                if (isQuickKeyTaken()) return;
                openWheel(
                    readQuickItemInHand(character) ??
                        readSelectedQuickItem(character),
                );
            }, wheelHoldSeconds * 1000);
        },
        onRelease: ({ canceled }) => {
            const isLost = canceled || isQuickKeyTaken();
            if (timerRef.current !== null) {
                stopTimer();
                if (!isLost) tapQuickItem(world);
                return;
            }
            if (isCoarse && !isLost) return;
            const item = closeWheel();
            if (item && !isLost) takeQuickItem(world, item);
        },
    });
    useEffect(() => {
        const cancel = () => {
            stopTimer();
            closeWheel();
        };
        const stopMap = useMapScreen.subscribe(({ isOpen }) => {
            if (isOpen) cancel();
        });
        const stopGroup = useGroupPanel.subscribe(({ isOpen }) => {
            if (isOpen) cancel();
        });
        return () => {
            stopMap();
            stopGroup();
            cancel();
        };
    }, []);
    return null;
}

/** Has `event` read as no travel to every listener after this one, as a
 *  turn of the camera reads it. */
function dropTravel(event: PointerEvent) {
    Object.defineProperties(event, {
        movementX: { value: 0 },
        movementY: { value: 0 },
    });
}

/** Every pointer event the wheel takes while it is open. */
const pointerEvents = ["pointermove", "pointerdown", "pointerup"] as const;

/** Hands the pointer's travel and presses to the open wheel and to nothing
 *  else, so the camera holds still and no button acts under it. The
 *  release of a button held before it opened goes on, so a trigger or an
 *  aim lets go. */
function WheelPointer() {
    useEffect(() => {
        let mouse = noButtons;
        const take = (event: PointerEvent) => {
            if (event.pointerType === "touch") return;
            const { isOpen } = useQuickWheel.getState();
            const { state, isPassedOn } = stepWheelButtons(
                mouse,
                event.buttons,
                isOpen,
            );
            mouse = state;
            if (isOpen && event.type === "pointermove")
                moveWheel(event.movementX, event.movementY);
            if (!isPassedOn) {
                event.stopImmediatePropagation();
                return;
            }
            //  A release can carry travel, which is the wheel's alone.
            if (isOpen) dropTravel(event);
            //  A press the wheel took is no weapon's after it closes.
            if (mouse.owned) noteClickTaken(event, mouse.owned);
        };
        const forget = () => {
            mouse = noButtons;
        };
        for (const type of pointerEvents)
            window.addEventListener(type, take, { capture: true });
        window.addEventListener("blur", forget);
        return () => {
            for (const type of pointerEvents)
                window.removeEventListener(type, take, { capture: true });
            window.removeEventListener("blur", forget);
        };
    }, []);
    return null;
}

/** The left mouse button, held to use the item in hand, and the phone's
 *  Use button. On the window's capture, ahead of the trigger's and the
 *  swing's own listeners, which read the press as taken. */
function UsePress() {
    const world = useWorld();
    const canvas = useThree((state) => state.gl.domElement);
    useEffect(() => {
        let held = 0;
        let isUsing = false;
        const stop = () => {
            if (isUsing) stopQuickUse(world);
            isUsing = false;
        };
        //  A second button pressed while one is held arrives as a move, so
        //  each event is read for the bits it changed, as the trigger's.
        const read = (event: PointerEvent) => {
            if (event.pointerType === "touch") return;
            const pressed = event.buttons & ~held;
            const released = held & ~event.buttons;
            held = event.buttons;
            if (released & 1) stop();
            if (!(pressed & 1) || useQuickWheel.getState().isOpen) return;
            const character = readLocalCharacter(world);
            if (!character || !readQuickItemInHand(character)) return;
            noteClickTaken(event);
            //  The click that locks the view uses nothing.
            if (isCursorCaptured(canvas) && !isPlayPressTaken())
                isUsing = startQuickUse(world);
        };
        const letGo = () => {
            held = 0;
            stop();
        };
        const loseCapture = () => {
            if (canvas.ownerDocument.pointerLockElement !== canvas) letGo();
        };
        window.addEventListener("pointerdown", read, { capture: true });
        window.addEventListener("pointermove", read, { capture: true });
        window.addEventListener("pointerup", read, { capture: true });
        window.addEventListener("pointercancel", letGo, { capture: true });
        window.addEventListener("blur", letGo);
        canvas.ownerDocument.addEventListener("pointerlockchange", loseCapture);
        return () => {
            stop();
            window.removeEventListener("pointerdown", read, { capture: true });
            window.removeEventListener("pointermove", read, { capture: true });
            window.removeEventListener("pointerup", read, { capture: true });
            window.removeEventListener("pointercancel", letGo, {
                capture: true,
            });
            window.removeEventListener("blur", letGo);
            canvas.ownerDocument.removeEventListener(
                "pointerlockchange",
                loseCapture,
            );
        };
    }, [canvas, world]);
    useAction(quickUse.actions.use, {
        onPress: () => startQuickUse(world),
        onRelease: () => stopQuickUse(world),
    });
    return null;
}
