import type { Entity } from "@spawnite/engine/core";

//  A build's stage shows as the hammer strikes, on the swing clip's own
//  mark, so a paused or slowed page keeps the two together. A strike that
//  never draws, as when the presser leaves mid-swing, still lands once
//  the whole swing's game time has passed, so a look never waits on it.

/** A delivery whose swing has not struck yet: who swings, the stage it
 *  raised the site to, and the game seconds it was pressed at. */
export interface PendingStrike {
    by: Entity;
    stage: number;
    startedAtSeconds: number;
}

/** What `settleStrike` reads: the delivery waiting, if any, and what
 *  just happened. */
export type StrikeHappening =
    /** A delivery raised the site at `startedAtSeconds` of game time. */
    | {
          kind: "raised";
          by: Entity | null;
          stage: number;
          startedAtSeconds: number;
      }
    /** `by`'s swing clip crossed its strike mark. */
    | { kind: "struck"; by: Entity }
    /** A frame drew after `elapsedSeconds` of a swing of `swingSeconds`,
     *  the world's site at `stage` and the look at `shown`. */
    | {
          kind: "frame";
          elapsedSeconds: number;
          swingSeconds: number;
          stage: number;
          shown: number;
      };

/** What `settleStrike` returns: the stages to land now, in order, and the
 *  delivery still waiting. */
export interface SettleStrikeResult {
    landed: number[];
    pending: PendingStrike | null;
}

/** Lands what `happening` lets land of `pending` and a new delivery. */
export function settleStrike(
    pending: PendingStrike | null,
    happening: StrikeHappening,
): SettleStrikeResult {
    if (happening.kind === "raised") {
        const landed = pending ? [pending.stage] : [];
        const { by, stage, startedAtSeconds } = happening;
        //  A delivery with no swinger has no strike to wait for.
        if (!by) return { landed: [...landed, stage], pending: null };
        return { landed, pending: { by, stage, startedAtSeconds } };
    }
    if (!pending) {
        //  A site the world moved with no delivery, as a playtest's set
        //  does, has no strike to wait for.
        const isSet =
            happening.kind === "frame" && happening.stage !== happening.shown;
        return { landed: isSet ? [happening.stage] : [], pending: null };
    }
    //  Only a set moves a site back, so the stage waiting no longer stands.
    if (happening.kind === "frame" && happening.stage < pending.stage)
        return { landed: [happening.stage], pending: null };
    const isDue =
        happening.kind === "struck"
            ? happening.by === pending.by
            : happening.elapsedSeconds >= happening.swingSeconds;
    return isDue
        ? { landed: [pending.stage], pending: null }
        : { landed: [], pending };
}

/** What `readShownStage` takes: a site's stage, whether its building
 *  stands, and the stages its recipe raises it in. */
export interface ReadShownStageOptions {
    stage: number;
    isStanding: boolean;
    buildStages: number;
}

/** The stage a site's look stands for. A building that stands shows its
 *  last whatever its site's, as a playtest's set of its state or an old
 *  save leaves it. */
export function readShownStage({
    stage,
    isStanding,
    buildStages,
}: ReadShownStageOptions) {
    return isStanding ? Math.max(stage, buildStages) : stage;
}
