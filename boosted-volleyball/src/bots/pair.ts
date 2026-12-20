import { MathUtils } from "three";
import { readServeSpot, type CourtCar, type CourtRead } from "./court";
import { BotRole } from "./roles";

//  The returning pair: two bots on one side, the front near the net and
//  the back deep, each taking the balls nearest it. The touch itself is
//  the planner's, and whom a ball goes to is the shared choice's.

/** How deep in its half a lone bot waits: a little nearer the net than the
 *  middle, 16 m on a 76 m court. */
const loneDepth = 0.42;

/** Where a bot alone on its half waits: on the court's long axis, about the
 *  middle of its half, or as deep as a receiver for the other side's
 *  serve. */
export function readLoneSpot(
    read: CourtRead,
    { sign }: CourtCar,
    moment: "serve" | "ready" | "support" | "cover",
) {
    const isReceiving = moment === "serve" && read.drop.x * sign < 0;
    const depth = isReceiving
        ? read.serveSpots.receiverX
        : read.halfLength * loneDepth;
    return { x: sign * depth, z: 0 };
}

/** Where a bot of the pair waits at `moment`. */
export function readPairSpot(
    read: CourtRead,
    me: CourtCar,
    moment: "serve" | "ready" | "support" | "cover",
) {
    const sign = me.sign;
    const isFront = me.role !== BotRole.Back;
    if (moment === "serve") return readServeSpot(read, sign, isFront ? 1 : -1);
    //  Off the ball, a step to the side the ball is not on, so the taker
    //  has the lane.
    const away = read.drop.z > 0 ? -1 : 1;
    if (moment === "support")
        return isFront
            ? {
                  x: sign * 5,
                  z: MathUtils.clamp(read.drop.z + away * 5, -12, 12),
              }
            : {
                  x: sign * 18,
                  z: MathUtils.clamp(read.drop.z + away * 6, -12, 12),
              };
    if (moment === "cover")
        return isFront ? { x: sign * 6, z: away * 6 } : { x: sign * 20, z: 0 };
    return isFront ? { x: sign * 7, z: 3 } : { x: sign * 20, z: -3 };
}
