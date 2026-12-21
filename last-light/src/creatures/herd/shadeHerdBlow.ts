import { findEntityWorld, readRoomSeconds } from "@spawnite/engine";
import { readCreatureBlowSeconds } from "../../night/shades";
import { readClawSeconds } from "../../night/claw";
import {
    readShadeClipSeconds,
    readShadeTellSeconds,
    SiegeShadeTrait,
} from "../../night/siege";
import { CastingTrait } from "@spawnite/engine/abilities";
import { ShadeVoice } from "../shadeVoices";
import type { Drawn } from "./shadeHerdDrawn";
import { raiseVoice } from "./shadeHerdVoice";

/** Reads `drawn`'s blow and its tell into it, as the cast and the rest
 *  after it read them: through the wind-up toward its release, then on
 *  from the release to the clip's end at `clipSeconds`; -1 outside both
 *  and after a cancel. So a page that first sees it mid-blow, or missed a
 *  send, plays the blow at the room's moment, and the player it is aimed
 *  at sees the tell end as the dodge does. */
export function stepBlow(drawn: Drawn, clipSeconds: number) {
    const { entity } = drawn;
    const world = findEntityWorld(entity);
    const claw = readClawSeconds(entity, readCreatureBlowSeconds(entity));
    const now = world ? readRoomSeconds(world) : 0;
    const within = (seconds: number) =>
        seconds >= 0 && seconds < clipSeconds ? seconds : -1;
    drawn.lunge = within(readShadeClipSeconds(entity, claw, now));
    drawn.tell = within(readShadeTellSeconds(entity, claw, now));
}

/** Asks the wind-up's voice as the page first sees `drawn`'s blow wind up,
 *  from where its blow stood the frame `before`: once a blow. A page sees
 *  a wind-up some way in, as the room's moment reaches it. */
export function voiceWindUp(
    drawn: Drawn,
    before: number,
    windUpSeconds: number,
) {
    if (before < 0 && drawn.tell >= 0 && drawn.tell < windUpSeconds)
        raiseVoice(drawn, ShadeVoice.WindUp);
}

/** What `isWardBlowLanding` reads of a creature's frame. */
export interface WardBlowFrame {
    /** Seconds into its blow's clip the frame before, and this frame. */
    before: number;
    now: number;
    /** Seconds of the clip's wind-up. */
    windUpSeconds: number;
    /** Whether a cast runs, whose landing the landed spell sounds. */
    isCasting: boolean;
    /** Game seconds its next blow on a ward lands at, -1 for none. */
    wardBlowAtSeconds: number;
}

/** Whether a heavy's blow on a ward night's ward lands this frame: its
 *  clip crossed the release with no cast, while it strikes the ward. */
export const isWardBlowLanding = ({
    before,
    now,
    windUpSeconds,
    isCasting,
    wardBlowAtSeconds,
}: WardBlowFrame) =>
    before >= 0 &&
    before < windUpSeconds &&
    now >= windUpSeconds &&
    !isCasting &&
    wardBlowAtSeconds >= 0;

/** Asks the blow's voice as a heavy's blow on a ward night's ward lands on
 *  the page, from where its blow stood the frame `before`: that blow is no
 *  cast, so no landed spell sounds it. */
export function voiceWardBlow(
    drawn: Drawn,
    before: number,
    windUpSeconds: number,
) {
    const { entity } = drawn;
    if (
        isWardBlowLanding({
            before,
            now: drawn.tell,
            windUpSeconds,
            isCasting: entity.has(CastingTrait),
            wardBlowAtSeconds:
                entity.get(SiegeShadeTrait)?.wardBlowAtSeconds ?? -1,
        })
    )
        raiseVoice(drawn, ShadeVoice.Blow);
}

/** How far through its flare a creature `seconds` into its blow stands, 0
 *  to 1: a rise over the wind-up with `flares` pulses on it, the section's
 *  "the spark flares" once and the heavy's "the cracks flare twice"; 0
 *  outside the wind-up. */
export function measureWindUp(
    seconds: number,
    { windUpSeconds, flares }: { windUpSeconds: number; flares: 1 | 2 },
) {
    if (seconds < 0 || seconds >= windUpSeconds) return 0;
    const share = seconds / windUpSeconds;
    return Math.abs(Math.sin(Math.PI * flares * share)) * 0.5 + share * 0.5;
}

/** The share of the tell's red at the head and eyes a creature `seconds`
 *  into its blow burns, 0 to 1: a third of it from the wind-up's first
 *  frame, so the tell reads at once, rising to full at the release; 0
 *  outside the wind-up. */
export function measureTell(
    seconds: number,
    { windUpSeconds }: { windUpSeconds: number },
) {
    if (seconds < 0 || seconds >= windUpSeconds) return 0;
    return tellFloor + (1 - tellFloor) * (seconds / windUpSeconds);
}
const tellFloor = 0.35;
