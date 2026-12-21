import {
    readSecondsSince,
    readDrawnSeconds,
    createClipSlotPlay,
    type Entity,
    type World,
} from "@spawnite/engine";
import {
    CommonFeintTrait,
    isHeavyBodied,
    ShadeKind,
    ShadeNoticeTrait,
} from "../../night/shades";
import { ShadeVoice } from "../shadeVoices";
import { AshenClip } from "../kinds";
import {
    readKindNoticePose,
    isHitSince,
    readKindRoarPose,
} from "../../weapons/cores";
import { commonPlaces } from "../../night/table";
import { ShadeHitTrait } from "../flinch";
import type { Drawn, Recorded } from "./shadeHerdDrawn";
import { raiseVoice } from "./shadeHerdVoice";

/** Seconds a notice runs, and the seconds of its rise to full: a flash of
 *  the eyes and the head as the creature turns to its hunt, then a fall
 *  back to rest. The game's own first values, for the Deep's play
 *  check. */
export const noticeSeconds = 0.6;
const noticeRiseSeconds = 0.06;

/** How hot a notice `seconds` in burns, 0 to 1: a quick rise, then a
 *  fall over the rest of `noticeSeconds`; 0 outside it. */
export function measureNotice(seconds: number) {
    if (seconds < 0 || seconds >= noticeSeconds) return 0;
    if (seconds < noticeRiseSeconds) return seconds / noticeRiseSeconds;
    const fall =
        (seconds - noticeRiseSeconds) / (noticeSeconds - noticeRiseSeconds);
    return (1 - fall) * (1 - fall);
}

/** How hot a common's feint burns at its peak, against a notice's 1:
 *  the game's own first value, for the play check. */
const feintHeat = 0.8;

/** How hot a feint `seconds` in burns, 0 to `feintHeat`: one swell over
 *  the feint's seconds, so the common picked next to plant reads as the
 *  one coming before it moves; 0 outside it. */
export function measureFeint(seconds: number) {
    if (seconds < 0 || seconds >= commonPlaces.feintSeconds) return 0;
    return (
        feintHeat * Math.sin((Math.PI * seconds) / commonPlaces.feintSeconds)
    );
}

/** Seconds into `common`'s feint on the room's clock, or -1 outside it. */
export function readFeintSeconds(common: Entity) {
    const at = common.get(CommonFeintTrait)?.atSeconds ?? -1;
    if (at < 0) return -1;
    const into = readSecondsSince(common, CommonFeintTrait, at);
    return into >= 0 && into < commonPlaces.feintSeconds ? into : -1;
}

/** Starts cues while the notice plays. A hit or blow cuts the flash.
 *  After a natural clip end, a flash that started finishes its fade. */
export function stepNotice(
    world: World,
    drawn: Drawn,
    clipSeconds: number | null,
    kind: ShadeKind,
    isRoar: boolean,
) {
    const atSeconds = drawn.entity.get(ShadeNoticeTrait)?.atSeconds ?? -1;
    const now = readDrawnSeconds(world, drawn.entity);
    const isNew =
        atSeconds >= 0 &&
        now >= atSeconds &&
        atSeconds !== drawn.noticeAtSeconds;
    const hitAt = drawn.entity.get(ShadeHitTrait)?.atSeconds ?? -1;
    if (isNew) {
        drawn.noticeAtSeconds = atSeconds;
        drawn.noticeClip = 0;
        drawn.noticeFlashAtSeconds = -1;
        //  The room starts the Pine's Warden's roar only once its last
        //  flinch is over (`readWardenAim`), so a roar stamped after the
        //  last hit ends a flinch a slow page's own timer still plays.
        if (isRoar && !isHitSince(hitAt, atSeconds)) drawn.hit = -1;
    }
    if (drawn.noticeClip < 0 && drawn.noticeFlashAtSeconds < 0) {
        drawn.notice = -1;
        return;
    }
    if (
        drawn.hit >= 0 ||
        drawn.lunge >= 0 ||
        (isHitSince(hitAt, drawn.noticeAtSeconds) && hitAt <= now)
    ) {
        drawn.noticeClip = -1;
        drawn.noticeFlashAtSeconds = -1;
        drawn.notice = -1;
        return;
    }
    if (drawn.noticeClip >= 0) {
        const age = Math.max(0, now - drawn.noticeAtSeconds);
        //  The Pine's Warden's roar keys its own length, as the room's
        //  zones read it (`readKindStepPose`).
        const isNoticePose =
            !isHeavyBodied(kind) ||
            (isRoar
                ? readKindRoarPose(kind, age)
                : readKindNoticePose(kind, age)) !== null;
        if (
            clipSeconds === null ||
            age >= clipSeconds ||
            (kind === ShadeKind.Warden && !isNoticePose)
        )
            drawn.noticeClip = -1;
        else {
            drawn.noticeClip = age;
            if (isNew && isNoticePose) {
                drawn.noticeFlashAtSeconds = now;
                raiseVoice(drawn, ShadeVoice.Notice);
            }
        }
    }
    const flashAge =
        drawn.noticeFlashAtSeconds >= 0 ? now - drawn.noticeFlashAtSeconds : -1;
    drawn.notice = flashAge >= 0 && flashAge < noticeSeconds ? flashAge : -1;
    if (flashAge >= noticeSeconds) drawn.noticeFlashAtSeconds = -1;
}

/** Each page voices a notice once. The recorded flash follows the play
 *  start, or first sight of the creature for a page that joins mid-play.
 *  The feint cues follow the shared body clock. */
export function stepDrawnNotice(drawn: Drawn, { world, clock }: Recorded) {
    const seconds = readDrawnSeconds(world, drawn.entity);
    const play = clock.readPlay(drawn.entity, noticePlay);
    const isNoticeClip = play?.clip === AshenClip.Notice;
    const feintAt = drawn.entity.get(CommonFeintTrait)?.atSeconds ?? -1;
    const feint = seconds - feintAt;
    //  The cut samples the notice asset at the feint's age. The play can
    //  start a tick later, so compare the frame rather than its start tick.
    if (
        isNoticeClip &&
        feintAt >= 0 &&
        feint >= 0 &&
        feint <= commonPlaces.feintSeconds + 0.001 &&
        Math.abs(play.timeSeconds - feint) < 0.001
    ) {
        drawn.feintElapsedSeconds = feint;
        drawn.notice = -1;
        drawn.noticePlay = -1;
        return;
    }
    drawn.feintElapsedSeconds = -1;
    if (isNoticeClip) {
        drawn.noticeFlashAtSeconds = Math.max(
            play.startedAtSeconds,
            drawn.firstDrawnAtSeconds,
        );
        if (play.play !== drawn.noticePlay)
            raiseVoice(drawn, ShadeVoice.Notice);
        drawn.noticePlay = play.play;
    }
    const into =
        drawn.noticePlay >= 0 ? seconds - drawn.noticeFlashAtSeconds : -1;
    drawn.notice = into >= 0 && into < noticeSeconds ? into : -1;
}
const noticePlay = createClipSlotPlay();
