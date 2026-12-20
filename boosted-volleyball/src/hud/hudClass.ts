import { useLiveReducedMotion } from "@spawnite/ui";

/** The match screen's class for a panel: its face and ink, and with the
 *  player's reduced motion on, no entrance or landing animation. */
export function useHudClass() {
    return useLiveReducedMotion() ? "ss-hud ss-still" : "ss-hud";
}
