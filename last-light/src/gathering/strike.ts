import type { Vector3Like } from "three";
import { readStrikeSite, type PlacedSite } from "./forestSites";
import { isWithinPickReach } from "./stoneFace";

//  Whether a pick's strike from where a player stands lands on a stone
//  node: the one reach the node's prompt, the click, the interaction's
//  choice and the room's judgement read, so a prompt never shows on a
//  stone a swing cannot land on, and the room never refuses a swing the
//  page sent. Judged on the whole rock at every stage
//  (`readStrikePose`), so a stance that reached the whole rock reaches
//  each smaller stage. A walk stops beside every stage, never on it
//  (`readRockCollider`), and `test/gathering/strikeStance.test.ts` lands a
//  strike from every stance a walk stops at.

/** Whether a strike from feet at `feet` lands on `site`'s stone with
 *  `health` left, with `slack` metres more, which the room allows its copy
 *  of a walking body a move or two behind the player's page. */
export function isStrikeInReach(
    site: Pick<PlacedSite, "x" | "y" | "z" | "kind" | "reach" | "rock">,
    health: number,
    feet: Vector3Like,
    slack = 0,
) {
    return isWithinPickReach(feet, readStrikeSite(site, health), slack);
}
