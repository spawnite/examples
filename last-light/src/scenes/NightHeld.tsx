import { nightSkySecond } from "./forestLooks";
import { HeldClock } from "./ForestEdgeStandNoon";
import { NightAtSpawn } from "./Night";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

/** The night of Night with its clock held half a minute past the night's
 *  sky standing whole, in the whole night: the place the hiding check's night edge
 *  reads, so each run reads the dark whatever its load took, as a room
 *  reads its scene from its first step. The night's first two minutes are
 *  its twilight, a red sky over a slope still lit, which is not the dark
 *  the check is for. */
export function NightHeld() {
    return (
        <NightAtSpawn startSeconds={nightSkySecond + 30}>
            <HeldClock />
        </NightAtSpawn>
    );
}
