import {
    HitZonesTrait,
    readSecondsSince,
    type Entity,
    type World,
} from "@spawnite/engine";
import { ShadeKind } from "../../night/shades";
import { HitSide } from "../shadeHits";
import { hushShadeVoice } from "../shadeVoices";
import type { BakedKind } from "../kinds";
import {
    KindTimeline,
    isKindFlinchShown,
    readKindTimelinePose,
} from "../../weapons/cores";
import { ShadeHitTrait } from "../flinch";
import type { Drawn } from "./shadeHerdDrawn";
import { readHerdMotion } from "./shadeHerdMotions";

/** Whether `kind` stumbles on the room's note, which the page follows
 *  on the room's clock: the heavy, a guardian and the Warden. */
export const isStumbleFollowed = (
    kind: BakedKind,
): kind is ShadeKind.Breaker | ShadeKind.Guardian | ShadeKind.Warden =>
    kind === ShadeKind.Breaker ||
    kind === ShadeKind.Guardian ||
    kind === ShadeKind.Warden;

/** Whether the room holds `entity` in the stumble it noted `since` seconds
 *  ago. The Warden's is noted on the step that stops its strike, so it
 *  takes over from the blow at once: before the page's own clock reaches
 *  the note, and while the zones still hold the blow's last frame. */
export const isStumbleHeld = (
    entity: Entity,
    kind: ShadeKind.Breaker | ShadeKind.Guardian | ShadeKind.Warden,
    flinch: KindTimeline.FlinchLeft | KindTimeline.FlinchRight,
    since: number,
) =>
    kind === ShadeKind.Warden
        ? readKindTimelinePose(kind, flinch, Math.max(since, 0)) !== null
        : isKindFlinchShown(
              kind,
              entity.get(HitZonesTrait) ?? [],
              flinch,
              since,
          );

/** Plays the stumble the room noted on a heavy, a guardian or the Warden
 *  while the room holds it, on the room's clock each frame: the room notes one a
 *  window, on a hit its flinch rule checks it for, or as it stops a strike
 *  of the Warden's, and stands it still while it plays, so every page draws the stumble where and for as long
 *  as the room holds it, however its own frames run. */
export function followStumble(world: World, drawn: Drawn, herdKind: BakedKind) {
    if (!isStumbleFollowed(herdKind)) return;
    const hit = drawn.entity.get(ShadeHitTrait);
    const atSeconds = hit?.atSeconds ?? -1;
    if (drawn.dying >= 0) return;
    const hitClips = readHerdMotion(herdKind).hits;
    if (!hit || atSeconds < 0) {
        //  The room ended the stumble, so its clip ends here too: the page
        //  never runs a heavy's hit clip on its own clock.
        if (drawn.hit >= 0 && hitClips.includes(drawn.hitClip)) drawn.hit = -1;
        return;
    }
    const since = readSecondsSince(drawn.entity, ShadeHitTrait, atSeconds);
    const isHeld = isStumbleHeld(
        drawn.entity,
        herdKind,
        hit.side === HitSide.Left
            ? KindTimeline.FlinchLeft
            : KindTimeline.FlinchRight,
        since,
    );
    const hitClip =
        readHerdMotion(herdKind).hits[hit.side === HitSide.Left ? 0 : 1];
    //  A blow the page draws outranks the stumble and keeps a new note
    //  for the frame after it, as the room's zones follow the blow. The
    //  Warden's note is its blow's end.
    if (drawn.lunge >= 0 && herdKind !== ShadeKind.Warden) return;
    //  The note's cues once, on the frame that first draws it.
    if (atSeconds !== drawn.stumbleAtSeconds) {
        drawn.stumbleAtSeconds = atSeconds;
        if (isHeld) {
            //  The stagger knocks the voice it says out of its mouth.
            hushShadeVoice(world, drawn.entity);
            //  The room ends the notice's hold on a hit, so its clip ends
            //  too.
            drawn.noticeClip = -1;
            drawn.isHitNew = true;
        }
    }
    //  The pose each frame, from the room's note, so a stumble a blow
    //  cut into plays on once the blow ends.
    if (isHeld) {
        drawn.hit = Math.max(since, 0);
        drawn.hitClip = hitClip;
    } else if (drawn.hit >= 0 && drawn.hitClip === hitClip) drawn.hit = -1;
}
