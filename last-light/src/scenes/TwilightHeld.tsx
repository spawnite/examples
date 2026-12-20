import { cycleSeconds, nightSeconds } from "../night/clock";
import { HeldClock } from "./ForestEdgeStandNoon";
import { NightAtSpawn } from "./Night";

//  A room and `spawnite simulate` load this file alone, so it exports the
//  game's plugins.
export { game } from "../game";

/** The night of Night with its clock held half a minute into the night,
 *  in the twilight: the place the hiding check's twilight edge reads. The sky is still red and the slope still
 *  lit, so the grass a level draws behind a character weighs most here. */
export function TwilightHeld() {
    return (
        <NightAtSpawn startSeconds={cycleSeconds - nightSeconds + 30}>
            <HeldClock />
        </NightAtSpawn>
    );
}
