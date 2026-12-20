import type { Position, World } from "@spawnite/engine";
import {
    findGuideWaypoint,
    isGreeting,
    isTrackedStepDone,
    readMarkFoot,
} from "./guide";

//  A goal that waits on time, such as the oven baking the step's bread,
//  takes no press until it is ready, so its marker stands down. The dog
//  stays in sight and rests beside it until it gives.
/** Where the guide's dog rests while the guide's goal waits, such as the
 *  bakery while the bread bakes: the waiting thing's foot, or null where
 *  the goal waits on nothing. */
export function findDogRest(world: World): Position | null {
    if (isTrackedStepDone(world) || isGreeting(world)) return null;
    const waypoint = findGuideWaypoint(world);
    return waypoint?.isWaiting ? readMarkFoot(world, waypoint.entity) : null;
}
