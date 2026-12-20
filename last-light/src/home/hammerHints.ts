import { isAllowanceNear, type PieceAllowance } from "./allowance";
import type { GuideStep } from "./buildGuide";

//  The hammer's hints step back once a player has learnt them, as
//  Fortnite fades its build hints: each of the strip's keys once the page
//  has placed a few pieces and has shown that key, and the home's count of
//  pieces until it nears its cap. The wheel shows the count whenever it is
//  open.

/** Placements of a page after which the strip's keys may fade. */
export const keyStripPlacements = 5;

/** What each of the strip's keys does, by which the page counts it seen:
 *  two keys can share words in two modes. */
export type KeyHint =
    | "place"
    | "remove"
    | "turn-in-hand"
    | "turn-placed"
    | "to-take-down"
    | "to-build"
    | "wheel";

/** Seconds a key stands on the strip before the page counts it seen. */
export const keySeenSeconds = 5;

/** What fades a key: the page's placements, the build guide's step, the
 *  keys the page has seen, and whether the key is barred here. */
export interface KeyHintFacts {
    placements: number;
    step: GuideStep | null;
    seenKeys: readonly KeyHint[];
    isBarred: boolean;
}

/** Whether the strip's key for `hint`, what it does, fades: once the page has placed
 *  a few pieces and has shown the key for a while, so a key a player first
 *  meets later, such as R on a piece that turns, still shows. A key the
 *  build guide points at, or one barred here, keeps its place. */
export function isKeyFaded(
    hint: KeyHint,
    { placements, step, seenKeys, isBarred }: KeyHintFacts,
) {
    return (
        placements >= keyStripPlacements &&
        step === null &&
        !isBarred &&
        seenKeys.includes(hint)
    );
}

/** Whether the home's count of pieces shows: near its cap, or while the
 *  wheel is open. */
export function isPieceCountShown(
    allowance: Pick<PieceAllowance, "placed" | "most">,
    isWheelOpen: boolean,
) {
    return isWheelOpen || isAllowanceNear(allowance);
}
