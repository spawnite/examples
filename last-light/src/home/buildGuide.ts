import { isMotionReduced, useSettings } from "@spawnite/engine";
import { create } from "zustand";
import { HammerMode, useHammer } from "./toolStore";
import { readPieceTab, type BuildTab } from "./palette";
import type { HomePiece } from "./pieces";
import { useBuildWheel } from "./wheel";

//  The first build's walk-through: which press comes next on the way to a
//  piece in hand, so the HUD can light that key alone. It is read from the
//  hammer and the wheel as they stand, with no steps of its own to keep, so
//  a press already made is never asked for and one undone is asked again.

/** The press to light. */
export enum GuideStep {
    /** The hammer's hotbar key. */
    Hammer = "hammer",
    /** The right mouse button, which opens the wheel. */
    Wheel = "wheel",
    /** The key of the wheel's tab that lists the piece. */
    Tab = "tab",
    /** The piece on the wheel. */
    Piece = "piece",
}

/** What the next press reads. */
export interface GuideFacts {
    isHolding: boolean;
    mode: HammerMode;
    inHand: HomePiece;
    isWheelOpen: boolean;
    tab: BuildTab;
}

/** The press that comes next toward `piece` in hand, or null once it is
 *  there to place. */
export function readGuideStep(
    piece: HomePiece,
    { isHolding, mode, inHand, isWheelOpen, tab }: GuideFacts,
): GuideStep | null {
    if (!isHolding) return GuideStep.Hammer;
    if (inHand === piece && mode === HammerMode.Build) return null;
    if (!isWheelOpen) return GuideStep.Wheel;
    return tab === readPieceTab(piece) ? GuideStep.Piece : GuideStep.Tab;
}

/** The piece the leading starter step walks the player to, or null. */
export const useBuildGuide = create(() => ({
    piece: null as HomePiece | null,
}));

/** The press the HUD lights now, or null with no piece to walk to. */
export function useGuideStep(): GuideStep | null {
    const piece = useBuildGuide((state) => state.piece);
    const isHolding = useHammer((state) => state.isHolding);
    const mode = useHammer((state) => state.mode);
    const inHand = useHammer((state) => state.piece);
    const isWheelOpen = useBuildWheel((state) => state.isOpen);
    const tab = useBuildWheel((state) => state.tab);
    return (
        piece &&
        readGuideStep(piece, { isHolding, mode, inHand, isWheelOpen, tab })
    );
}

/** The class that lights a key or a cell whose press is `step`, which
 *  src/styles.css draws, or none while another comes next. */
export function useGuidedClass(step: GuideStep): string {
    const isNext = useGuideStep() === step;
    const isStill = useSettings(isMotionReduced);
    if (!isNext) return "";
    return isStill ? "ll-guided ll-still" : "ll-guided";
}
