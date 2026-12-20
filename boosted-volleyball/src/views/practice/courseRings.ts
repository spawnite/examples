import type { CourseLayout } from "../../practice/courses";

//  How the course view weighs a circuit's rings by their place in the
//  order, and where its pointer and beacon lead.

/** Each ring's brightness by its place: the one to take, the next, and a
 *  passed one as it starts to fade. The one after the next is drawn only
 *  as a thin outline, and the rest not at all, so a ring far down the
 *  route never reads as the next. */
export const ringStrength = { target: 1, next: 0.1, after: 0.03 };

/** Each ring's brightness for the ring to take at `gateIndex`. While
 *  that ring stands behind the car, `isGoalBehind`, only it draws, so no
 *  ring ahead pulls the eye against the turn round glyph. */
export function readRingStrength(
    index: number,
    gateIndex: number,
    isGoalBehind = false,
) {
    const ahead = index - gateIndex;
    if (ahead === 0) return ringStrength.target;
    if (ahead === 1 && !isGoalBehind) return ringStrength.next;
    return 0;
}

/** Whether the thin outline on the ring after the next shows, for the
 *  ring to take at `gateIndex` of `count`: not past the last ring, and
 *  not while the ring to take stands behind the car. */
export function isOutlineShown(
    gateIndex: number,
    count: number,
    isGoalBehind: boolean,
) {
    return !isGoalBehind && gateIndex + 2 < count;
}

/** The mark under each ring on the sand or the sea: the ring to take's
 *  brightest, the next's fainter unless the ring to take stands behind
 *  the car, the rest and a passed one none. */
export function readMarkStrength(
    index: number,
    gateIndex: number,
    isGoalBehind = false,
) {
    const ahead = index - gateIndex;
    if (ahead === 0) return 1;
    if (ahead === 1 && !isGoalBehind) return 0.45;
    return 0;
}

/** Where the pointer over the car leads: the ring to take, the landing
 *  deck once every ring is passed, or nowhere once the result shows. */
export function readPointerGoal(
    layout: CourseLayout,
    gateIndex: number,
    isResult = false,
) {
    if (isResult) return null;
    return gateIndex < layout.gates.length
        ? layout.gates[gateIndex].center
        : layout.endPad.center;
}

/** Whether the landing deck's beacon stands: once the landing is the one
 *  to take. */
export function isBeaconShown(layout: CourseLayout, gateIndex: number) {
    return gateIndex >= layout.gates.length;
}

interface RingGuideOptions {
    gateIndex: number;
    repEpoch: number;
    isBehind: boolean;
    nowSeconds: number;
    roundTripMilliseconds: number;
    jitterMilliseconds: number;
}

const ahead = { isTurnBack: false, isPointerHidden: false };
const crossing = { isTurnBack: false, isPointerHidden: true };
const missed = { isTurnBack: true, isPointerHidden: false };

/** The car can clear a ring before the room updates the count. Keep the
 *  following ring visible and suppress the turn cue until the reply is due. */
export function createRingGuide() {
    let gate = -1;
    let epoch = -1;
    let turnAtSeconds = 0;
    return (frame: RingGuideOptions) => {
        if (!frame.isBehind) {
            gate = -1;
            return ahead;
        }
        if (gate !== frame.gateIndex || epoch !== frame.repEpoch) {
            gate = frame.gateIndex;
            epoch = frame.repEpoch;
            //  Sample once so a changing ping cannot toggle the pointer.
            //  Allow for tick and delivery jitter, but never lose a real
            //  miss for more than a second after a connection stall.
            const wait =
                (frame.roundTripMilliseconds + 2 * frame.jitterMilliseconds) /
                    1000 +
                0.1;
            turnAtSeconds =
                frame.nowSeconds + Math.min(1, Math.max(0.28, wait));
        }
        return frame.nowSeconds < turnAtSeconds ? crossing : missed;
    };
}
