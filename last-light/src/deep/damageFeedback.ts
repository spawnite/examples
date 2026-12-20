import {
    damageFeedback,
    type HitReactionContext,
    type HitReactionResult,
} from "@spawnite/engine/damage-feedback";
import { DownedTrait, HealthTrait, type Entity } from "@spawnite/engine/core";

//  A short flash that stays near the edges, so a blow never hides the
//  action or a friend beside the player; the direction arcs carry the
//  side. A shade's blow still flashes and shakes at full strength. No hurt
//  sound here: the knockout's frame plays the Deep's slot.

/** The share of health a shade's blow takes, which flashes and shakes at
 *  full strength. */
const shadeBlowShare = 0.1;

/** A woodsman's health, as low health reads it: none while the player
 *  lies knocked out, whose frame the knockout's grey draws instead. */
export function readWoodsmanHealth(character: Entity) {
    if (character.has(DownedTrait)) return null;
    const health = character.get(HealthTrait);
    return health ? { current: health.current, maximum: health.maximum } : null;
}

/** The share of the engine's weight a woodsman's flinch plays at. The
 *  struck part's kick scales with the weight, so it drops with it. */
const flinchWeightShare = 0.25;

/** How much heavier a blow inside the cooldown must be to cut a flinch, at
 *  the engine's 0.25 scaled as the weights are, so a stronger blow still
 *  cuts a lighter flinch. */
export const woodsmanHeavierBy = 0.25 * flinchWeightShare;

/** A woodsman's flinch at `flinchWeightShare` of the engine's weight, on
 *  the side and variant the engine picks, and none for a blow that names
 *  no side. */
export function chooseWoodsmanHitClip({
    clip,
    weight,
}: HitReactionContext): HitReactionResult | null {
    return clip ? { clip, weight: weight * flinchWeightShare } : null;
}

/** The HUD's danger red (`--hud-danger` in styles.css), so a blow's arcs
 *  and flash read as the health's low state does. */
const dangerColor = "#e2483d";

/** Last Light's damage feedback, as the game lists it. The direction arcs
 *  are 22 px thick where the engine draws 36: Rust's 2022 combat update
 *  traded its blood splashes for small semicircles so a blow never hides
 *  the shooter (the HUD's reference note). */
export const woodsmanDamageFeedback = damageFeedback({
    indicator: { color: dangerColor, thickness: 22 },
    flash: {
        fullShare: shadeBlowShare,
        color: dangerColor,
        coverage: 0.3,
        fadeSeconds: 0.3,
    },
    //  A full stagger lifts the keeper's arms over the action. Keep the
    //  direction and variation of the flinch at a quarter of its weight.
    hitReaction: {
        heavyClips: false,
        heavierBy: woodsmanHeavierBy,
        chooseClip: chooseWoodsmanHitClip,
    },
    lowHealth: { color: dangerColor },
    shake: { fullShare: shadeBlowShare },
    health: readWoodsmanHealth,
});
