import {
    formatHudLength,
    Gap,
    Row,
    Stack,
    Text,
    isMotionReduced,
    useSettings,
} from "@spawnite/engine";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { GuideStep, useBuildGuide, useGuideStep } from "./buildGuide";
import { buildTabs, listTabPieces, readPieceTab, tabNames } from "./palette";
import { pieceRows, type HomePiece } from "./pieces";
import {
    readSliceMiddle,
    readSliceSpan,
    useBuildWheel,
    wheelRadii,
    WheelTargetKind,
} from "./wheel";

//  The walk-through over the open wheel: the tab's key, then the piece's
//  slice, each lit until the player does it, with one line of words over
//  the tabs. It lies inside the wheel's own box and reads its geometry, so
//  it stands where the HUD stands the wheel, and the wheel draws the same
//  with it or without. The hammer's hotbar cell and the
//  right button's key, before the wheel opens, light in their own places.

/** HUD units from the wheel's box to the words, past the row of tabs. */
const wordsLift = 64;

/** The open wheel's box, by the name `BuildWheel.tsx` gives it for a
 *  screen reader, as the stylesheet finds its tabs by theirs: a rename
 *  there leaves the walk-through unlit on the wheel. */
const wheelSelector = '[role="group"][aria-label="Pieces"]';

/** The wheel's walk-through, or nothing while no press on it comes next. */
export function GuideOverlay() {
    const piece = useBuildGuide((state) => state.piece);
    const step = useGuideStep();
    const isStill = useSettings(isMotionReduced);
    const isShown = step === GuideStep.Tab || step === GuideStep.Piece;
    //  On the page's root, as the open card's flag is: the stylesheet
    //  lights the tab, which the wheel draws.
    useEffect(() => {
        if (step !== GuideStep.Tab) return;
        document.documentElement.dataset.llGuide = isStill ? "still" : "moving";
        return () => {
            delete document.documentElement.dataset.llGuide;
        };
    }, [step, isStill]);
    const wheel = useWheelBox(isShown);
    if (!piece || !isShown || !wheel) return null;
    return createPortal(
        <Stack
            gap={Gap.None}
            aria-label="Next press"
            role="status"
            className={isStill ? "ll-guide ll-still" : "ll-guide"}
        >
            {step === GuideStep.Piece && <GuidedSlice piece={piece} />}
            <GuideWords piece={piece} step={step} />
        </Stack>,
        wheel,
    );
}

/** The open wheel's box while `isShown`, or null: the HUD places the
 *  wheel in its slot after this mounts, so it is looked for each frame
 *  until it stands, and again once the wheel closes and opens. */
function useWheelBox(isShown: boolean): Element | null {
    const [wheel, setWheel] = useState<Element | null>(null);
    useEffect(() => {
        if (!isShown) {
            setWheel(null);
            return;
        }
        let frame = 0;
        const look = () => {
            const found = document.querySelector(wheelSelector);
            if (found?.isConnected) setWheel(found);
            else frame = requestAnimationFrame(look);
        };
        look();
        return () => cancelAnimationFrame(frame);
    }, [isShown]);
    return wheel?.isConnected ? wheel : null;
}

/** What to press, over the wheel's tabs. */
function GuideWords({ piece, step }: { piece: HomePiece; step: GuideStep }) {
    const isHeld = useBuildWheel((state) => state.isHeld);
    const name = pieceRows[piece].displayName.toLowerCase();
    const tab = readPieceTab(piece);
    return (
        <Row
            gap={Gap.None}
            className="ll-guide-words"
            style={{
                bottom: `calc(100% + ${formatHudLength(wordsLift)})`,
            }}
        >
            {step === GuideStep.Tab && tab ? (
                <Text>
                    Press{" "}
                    <Text className="ll-key">{buildTabs.indexOf(tab) + 1}</Text>{" "}
                    for {tabNames[tab]}
                </Text>
            ) : (
                <Text>
                    {isHeld
                        ? `Point at the ${name}, then let go`
                        : `Click the ${name}`}
                </Text>
            )}
        </Row>
    );
}

/** The piece's slice of the ring, lit until the wheel points at it. */
function GuidedSlice({ piece }: { piece: HomePiece }) {
    const target = useBuildWheel((state) => state.target);
    const tab = useBuildWheel((state) => state.tab);
    const pieces = listTabPieces(tab);
    const index = pieces.indexOf(piece);
    const isPointedAt =
        target?.kind === WheelTargetKind.Piece && target.index === index;
    if (index < 0 || isPointedAt) return null;
    const { outer, hub } = wheelRadii;
    const span = readSliceSpan(pieces.length);
    const from = readSliceMiddle(index, pieces.length) - span / 2;
    //  A stroke as wide as the ring, dashed to the slice alone: a dash of
    //  a circle starts at its right, a quarter turn past the wheel's top.
    const arc = {
        fill: "none",
        pathLength: 360,
        strokeDasharray: `${span} ${360 - span}`,
        transform: `rotate(${from - 90})`,
    } as const;
    return (
        <svg
            aria-hidden
            viewBox={`${-outer - 6} ${-outer - 6} ${2 * outer + 12} ${2 * outer + 12}`}
            className="ll-guide-slice"
            style={{
                width: formatHudLength(2 * outer + 12),
                height: formatHudLength(2 * outer + 12),
            }}
        >
            <circle
                {...arc}
                r={(outer + hub) / 2}
                strokeWidth={outer - hub}
                strokeOpacity={0.28}
            />
            <circle {...arc} r={outer} strokeWidth={6} />
        </svg>
    );
}
