//  The meters' numbers, apart from their drawing: which state a bar's
//  share shows, and how a bar follows a value the room steps. The plate
//  writes them through refs each frame, so it never renders React while a
//  bar moves.

/** What a bar's share shows. */
export enum GaugeState {
    /** Nothing left: the track's edge goes red. */
    Empty = "empty",
    /** Under a quarter. */
    Low = "low",
    Normal = "normal",
    Full = "full",
}

/** The share under which a bar reads low. */
export const lowShare = 0.25;

/** The seconds a bar takes to close most of a step: about a 60 Hz tick's
 *  step drawn over four frames, so the room's steps never show. */
const easeSeconds = 0.05;

/** The state a bar's `share` of its maximum shows. */
export function readGaugeState(share: number): GaugeState {
    if (share <= 0) return GaugeState.Empty;
    if (share >= 1) return GaugeState.Full;
    return share < lowShare ? GaugeState.Low : GaugeState.Normal;
}

/** The share a bar draws after `deltaSeconds`, from `shown` toward the
 *  value's `share`: an exponential ease that never passes it, and lands on
 *  it once within a thousandth. */
export function easeShare(shown: number, share: number, deltaSeconds: number) {
    if (deltaSeconds <= 0) return shown;
    const next =
        share + (shown - share) * Math.exp(-deltaSeconds / easeSeconds);
    return Math.abs(next - share) < 0.001 ? share : next;
}
