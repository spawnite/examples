import { mill } from "./workshops";

/** Where a return leaves the flour of Hazel's next bake. */
export enum FlourStage {
    /** In her bag, for the oven. */
    Bag = "bag",
    /** At the mill, its grind with some seconds left. */
    Mill = "mill",
    /** In her bag as wheat, which she has yet to load. */
    Wheat = "wheat",
}

/** What `readFlourStage` takes, each in seconds from the return: until the
 *  run puts the bake in, until the bake in the oven is ready, and her
 *  walks. */
export interface FlourStageOptions {
    putInSeconds: number;
    /** 0 for one ready for her, and null for an empty oven. */
    ovenLeftSeconds: number | null;
    /** Whether the flour was ground before and the mill takes no batch of
     *  hers now, as with the player's in it. */
    isMillTaken: boolean;
    /** From where a return stands her straight to the oven. */
    toOvenSeconds: number;
    /** From there to the mill, which the grind's own seconds run beside. */
    toMillSeconds: number;
    /** From her collection at the mill to the oven. */
    fromMillSeconds: number;
}

/** Where a return leaves a bake's flour, and what is left of its grind. */
export interface FlourStageResult {
    stage: FlourStage;
    /** 0 at any stage but the mill. */
    leftSeconds: number;
}

/** The last stage of Hazel's chain a return can leave a bake's flour at
 *  with her putting it in the free oven no sooner than the run would. She
 *  collects a grind at the later of her walk's end and the grind's, so the
 *  grind lasts until the put-in less her way from the mill, unless her walk
 *  alone makes her late enough. A grind holds no longer than its own
 *  seconds, so flour that must wait past them goes back to wheat, whose
 *  walk and whole grind outlast it.
 *
 *  With a bake in the oven the grind ends no sooner than that bake, so she
 *  takes that out first. Her way from it by the crate and the mill then
 *  spaces the two as it does by day, whatever the grind has left.
 *
 *  With the mill taken she keeps the flour she had, whatever the wait: a
 *  batch of the player's leaves the mill only by the player's hand. She
 *  held that flour as the span began, so live play had it in the oven no
 *  later than her walk from her post does. */
export function readFlourStage({
    putInSeconds,
    ovenLeftSeconds,
    isMillTaken,
    toOvenSeconds,
    toMillSeconds,
    fromMillSeconds,
}: FlourStageOptions): FlourStageResult {
    const isOvenFree = ovenLeftSeconds === null;
    const ovenSeconds = ovenLeftSeconds ?? 0;
    if (isMillTaken || (isOvenFree && putInSeconds <= toOvenSeconds))
        return { stage: FlourStage.Bag, leftSeconds: 0 };
    //  A bake with longer left than a grind is one she has just put in: she
    //  takes the wheat to the mill in its wait.
    if (ovenSeconds > mill.seconds)
        return { stage: FlourStage.Wheat, leftSeconds: 0 };
    const waitSeconds =
        toMillSeconds + fromMillSeconds >= putInSeconds
            ? 0
            : putInSeconds - fromMillSeconds;
    if (isOvenFree && waitSeconds > mill.seconds)
        return { stage: FlourStage.Wheat, leftSeconds: 0 };
    return {
        stage: FlourStage.Mill,
        leftSeconds: Math.min(
            mill.seconds,
            Math.max(0, ovenSeconds, waitSeconds),
        ),
    };
}
