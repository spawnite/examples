import {
    createQuery,
    DownedTrait,
    readEach,
    readTrait,
    TransformTrait,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { EnemyTrait } from "../combat/enemyGroups";
import { SwordTrait } from "../combat/swordplay";
import { DodgeShowingTrait, ShowingAct } from "./dodgeShowing";
import { gladeThoughtMoments } from "./gladeThoughts";
import { GuideStep, isCelebrating, isGreeting, readGuideStep } from "./guide";
import { isMomentWaiting } from "./moments";
import { isActing } from "./plot";

//  Ghost of Tsushima blows its guiding wind when the player asks, and
//  Dead Space draws its line at a press (from memory). A new player does
//  not know what to press, so here the hint comes by itself, only to a
//  player who stopped getting nearer, and leaves as they do.

/** What shows a lost player the way. */
export enum GoalHint {
    None = "none",
    Wind = "wind",
    Light = "light",
}

export const hintTuning = {
    /** Seconds with no headway before the wind blows, and before the
     *  light takes its place, both from the last headway. */
    windAfterSeconds: 4,
    lightAfterSeconds: 30,
    /** Metres nearer, along the walk, that count as headway: past a
     *  sidestep, and a third of a second's run. */
    headwayMetres: 1.2,
};

/** How lost the player is: the hint, the seconds since the last headway,
 *  and the most metres left since then, which headway is measured from. */
export interface LostState {
    hint: GoalHint;
    seconds: number;
    farthest: number;
}

/** One frame of the player's walk. */
export interface LostSample {
    /** Metres left along the walk to the goal. */
    metresLeft: number;
    /** Metres of those the goal's own steps put on, which are no headway of
     *  the player's and no loss of it. */
    goalShift?: number;
    /** Whether the player is at something, which counts as no search. */
    isBusy: boolean;
    deltaSeconds: number;
}

/** A player who just set out. */
export const startLost = (): LostState => ({
    hint: GoalHint.None,
    seconds: 0,
    farthest: -Infinity,
});

/** The state a frame after `lost`. */
export function stepLost(
    lost: LostState,
    { metresLeft, goalShift = 0, isBusy, deltaSeconds }: LostSample,
): LostState {
    const farthest = lost.farthest + goalShift;
    const isHeadway = farthest - metresLeft >= hintTuning.headwayMetres;
    if (isBusy || isHeadway) return { ...startLost(), farthest: metresLeft };
    const seconds = lost.seconds + deltaSeconds;
    return {
        seconds,
        farthest: Math.max(farthest, metresLeft),
        hint:
            seconds >= hintTuning.lightAfterSeconds
                ? GoalHint.Light
                : seconds >= hintTuning.windAfterSeconds
                  ? GoalHint.Wind
                  : GoalHint.None,
    };
}

/** Metres left at which the player is at the goal, and at a lesson, whose
 *  player steps about. */
const goalReach = 4;
const lessonReach = 7;
/** Metres from a standing enemy within which the player fights. */
const fightReach = 7;

const enemies = createQuery(EnemyTrait, TransformTrait);

function isFighting(world: World, character: Entity) {
    const feet = readTrait(character, TransformTrait)?.position;
    if (!feet) return false;
    let isNear = false;
    readEach(world, enemies, ([, { position }], enemy) => {
        isNear ||=
            !enemy.has(DownedTrait) &&
            Math.hypot(position.x - feet.x, position.z - feet.z) < fightReach;
    });
    return isNear;
}

/** Whether the player is at something in the world with `metresLeft` to
 *  the goal: at the goal itself, a lesson, a line said to them, lying in
 *  their grave, who cannot walk on, or what `isPlayerOccupied` counts. */
export function isPlayerBusy(
    world: World,
    character: Entity,
    metresLeft: number,
) {
    const step = readGuideStep(world);
    const isLesson =
        step === GuideStep.TrainPost || step === GuideStep.DodgeDummy;
    return (
        metresLeft < (isLesson ? lessonReach : goalReach) ||
        character.has(DownedTrait) ||
        gladeThoughtMoments.some((moment) => isMomentWaiting(world, moment)) ||
        isPlayerOccupied(world, character)
    );
}

/** Whether the player is in the middle of something a lesson should not
 *  cover: an act such as a chop, a swing, a greeting, the road's cheer, a
 *  fight or the dog's showing. */
export function isPlayerOccupied(world: World, character: Entity) {
    const showing = world.get(DodgeShowingTrait)?.act ?? ShowingAct.None;
    return (
        showing !== ShowingAct.None ||
        isActing(world, character) ||
        !!readTrait(character, SwordTrait)?.swing ||
        isGreeting(world) ||
        isCelebrating(world) ||
        isFighting(world, character)
    );
}
