import type { World } from "@spawnite/engine/core";
import { isMatchActive } from "../rules/matchState";
import { isMatchRoom } from "../tuning/tuning";
import { PracticeActivity, readPracticeActivity } from "./activity";

//  The landing guide, the ball's landing marker for a player learning to
//  read a ball: in open practice where the player turned it on in Settings.
//  Never in a lesson, which asks for no ball in flight, nor in a match,
//  where it would show one player more than the others.

/** Whether the landing guide shows on `world`'s court now, with the
 *  player's own setting `isPlayerGuide`. */
export function isLandingGuideShown(world: World, isPlayerGuide: boolean) {
    if (isMatchRoom(world) || isMatchActive(world)) return false;
    return (
        isPlayerGuide &&
        readPracticeActivity(world).activity === PracticeActivity.Open
    );
}
