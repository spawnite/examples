import { useThree } from "@react-three/fiber";
import { isCursorCaptured, takeInput, useWorld } from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import { characters } from "@spawnite/engine/characters";
import { sprinting } from "@spawnite/engine/sprinting";
import { useEffect } from "react";
import { noButtons, stepWheelButtons } from "../quickUse/wheelButtons";
import { hasFacingAt, readHoldings } from "./BuildWheel";
import { buildTabs, listTabPieces, readPieceTab } from "./palette";
import { Facing } from "./pieces";
import { HammerMode, takePiece, useHammer } from "./toolStore";
import {
    closeBuildWheel,
    gripBuildWheel,
    holdBuildWheelOpen,
    isWheelTap,
    moveBuildWheel,
    openBuildWheel,
    readPieceOffer,
    readWheelPick,
    showBuildTab,
    stepBuildTab,
    useBuildWheel,
    WheelTargetKind,
    type WheelPick,
} from "./wheel";

//  The presses of the hammer's wheel on a mouse's page: the right button
//  held opens it round the screen's middle and its release picks what it
//  points at, or leaves it open after a tap for a click or another hold;
//  the mouse's travel steers it, the mouse wheel and the number keys change
//  its tab, and the engine's `cancel` closes it. While it is open, the world takes no click and
//  no key but the walk's, and the cursor stays captured, so a pick, a
//  cancel and a tab change all leave the aim where it was.

/** The left and right buttons' bits in a pointer event's `buttons`. */
const leftBit = 1;
const rightBit = 2;

/** The inputs a picker leaves to the game while it holds the rest: the
 *  walk goes on, as the quick item's wheel lets it. */
export const walkInputs = [
    characters.inputs.move,
    characters.inputs.jump,
    characters.inputs.crouch,
    sprinting.inputs.sprint,
];

/** The digit keys that show each tab, in order. */
const tabKeys = ["Digit1", "Digit2", "Digit3"] as const;

/** What a pick does to the hammer. */
export function applyWheelPick(pick: WheelPick) {
    switch (pick.kind) {
        case WheelTargetKind.Piece:
            takePiece(pick.piece);
            return;
        case WheelTargetKind.TakeDown:
            useHammer.setState({ mode: HammerMode.Remove });
            return;
        case WheelTargetKind.Facing:
            useHammer.setState((state) => ({
                facing:
                    state.facing === Facing.Blackwood
                        ? Facing.Wood
                        : Facing.Blackwood,
            }));
    }
}

/** The pick the open wheel's pointer makes now for the local player of
 *  `world`, or null. */
function readOpenPick(world: World): WheelPick | null {
    const { tab, target } = useBuildWheel.getState();
    const holdings = readHoldings(world);
    if (!holdings) return null;
    const { facing } = useHammer.getState();
    return readWheelPick(
        target,
        listTabPieces(tab).map((piece) =>
            readPieceOffer(piece, facing, holdings),
        ),
    );
}

/** Opens the wheel on the tab of the piece in hand. */
function openOnHand(world: World) {
    const holdings = readHoldings(world);
    if (!holdings) return;
    const { piece } = useHammer.getState();
    openBuildWheel(
        readPieceTab(piece) ?? buildTabs[0],
        hasFacingAt(holdings.level),
    );
}

/** The wheel's presses, mounted while the hammer is out on a mouse. */
export function WheelPresses() {
    const world = useWorld();
    const canvas = useThree((state) => state.gl.domElement);
    const isOpen = useBuildWheel((state) => state.isOpen);

    //  The buttons and the travel, on the window's capture, ahead of the
    //  hammer's own click and every other listener on the canvas.
    useEffect(() => {
        let mouse = noButtons;
        let openedAt = 0;
        /** Whether the held wheel was a tap's, held again by a press: its
         *  release picks, or closes, and never leaves it open. */
        let isRegrip = false;
        const view = canvas.ownerDocument.defaultView;
        /** HUD units a pixel of the page is, a HUD unit a 1080th of its
         *  height. */
        const unitsPerPixel = () => 1080 / (view?.innerHeight || 1080);
        const take = (event: PointerEvent) => {
            if (event.pointerType === "touch") return;
            const wheel = useBuildWheel.getState();
            const pressed = event.buttons & ~mouse.held;
            const released = mouse.held & ~event.buttons;
            const { state, isPassedOn } = stepWheelButtons(
                mouse,
                event.buttons,
                wheel.isOpen,
            );
            mouse = state;
            if (!wheel.isOpen) {
                //  The right button's press opens it, over play alone.
                if (pressed & rightBit && isCursorCaptured(canvas)) {
                    openedAt = event.timeStamp;
                    isRegrip = false;
                    openOnHand(world);
                    mouse = { ...mouse, owned: mouse.owned | rightBit };
                    event.stopImmediatePropagation();
                }
                return;
            }
            if (event.type === "pointermove") {
                const scale = unitsPerPixel();
                if (isCursorCaptured(canvas))
                    moveBuildWheel(
                        event.movementX * scale,
                        event.movementY * scale,
                    );
                else {
                    const rect = canvas.getBoundingClientRect();
                    moveBuildWheel(
                        (event.clientX - rect.left - rect.width / 2) * scale -
                            wheel.x,
                        (event.clientY - rect.top - rect.height / 2) * scale -
                            wheel.y,
                    );
                }
            }
            if (wheel.isHeld && released & rightBit) {
                const after = useBuildWheel.getState();
                if (
                    !isRegrip &&
                    isWheelTap(
                        (event.timeStamp - openedAt) / 1000,
                        after.farthest,
                    )
                )
                    holdBuildWheelOpen();
                else {
                    const pick = readOpenPick(world);
                    if (pick) applyWheelPick(pick);
                    closeBuildWheel();
                }
            } else if (!wheel.isHeld && pressed & leftBit) {
                const pick = readOpenPick(world);
                if (pick) {
                    applyWheelPick(pick);
                    closeBuildWheel();
                } else if (!useBuildWheel.getState().target) closeBuildWheel();
            } else if (!wheel.isHeld && pressed & rightBit) {
                //  A hold from a tapped-open wheel picks on its release,
                //  as its hint says, or closes it on nothing.
                isRegrip = true;
                gripBuildWheel();
            }
            if (!isPassedOn) event.stopImmediatePropagation();
        };
        //  The page losing the player, to another window or the platform's
        //  menu, closes it and picks nothing.
        const forget = () => {
            mouse = noButtons;
            closeBuildWheel();
        };
        const types = ["pointermove", "pointerdown", "pointerup"] as const;
        for (const type of types)
            view?.addEventListener(type, take, { capture: true });
        view?.addEventListener("blur", forget);
        return () => {
            for (const type of types)
                view?.removeEventListener(type, take, { capture: true });
            view?.removeEventListener("blur", forget);
            closeBuildWheel();
        };
    }, [canvas, world]);

    //  The mouse wheel steps the tab while the wheel is open, and turns
    //  nothing else.
    useEffect(() => {
        if (!isOpen) return;
        const view = canvas.ownerDocument.defaultView;
        const turn = (event: WheelEvent) => {
            if (event.ctrlKey || event.deltaY === 0) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            stepBuildTab(event.deltaY > 0 ? 1 : -1);
        };
        const options = { capture: true, passive: false };
        view?.addEventListener("wheel", turn, options);
        return () => view?.removeEventListener("wheel", turn, options);
    }, [canvas, isOpen]);

    //  The keys: the number keys show a tab, the walk goes on, and the
    //  engine's `cancel` closes the wheel.
    useEffect(() => {
        if (!isOpen) return;
        const stopInput = takeInput({
            onKey: (event) => {
                const index = tabKeys.indexOf(
                    event.code as (typeof tabKeys)[number],
                );
                const tab = buildTabs[index];
                if (!tab) return false;
                showBuildTab(tab);
                return true;
            },
            keepInputs: walkInputs,
            onCancel: closeBuildWheel,
        });
        return stopInput;
    }, [isOpen]);
    return null;
}
