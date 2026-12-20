import { designMapValley } from "../lantern/valley";
import dimensions from "./fortDimensions.json";

/** Metres in a wall's frame. The art script reads the same dimensions. */
export const pineFortDimensions = dimensions;

/** A point relative to the gateway. Across follows the wall to the right
 *  as seen from the road. Inward points toward the Pine. */
interface FortPoint {
    across: number;
    inward: number;
}

const { pine, roadBearings } = designMapValley;
const { walk, stair, tower, wallDistance, gatewayWidth } = pineFortDimensions;

/** Each wall follows one road. Its gateway stands at the middle, under the
 *  gatehouse that carries the walk over it. */
export const pineFortSides = roadBearings.map((roadBearing) => ({
    roadBearing,
    yawRadians: Math.PI / 2 - roadBearing,
    gateway: {
        x: pine.x + wallDistance * Math.cos(roadBearing),
        z: pine.z + wallDistance * Math.sin(roadBearing),
        width: gatewayWidth,
    },
}));

type FortSide = (typeof pineFortSides)[number];

/** Inward metres to the middle of the wall-walk, all the way round. */
export const pineFortWalkMiddle = walk.inset + walk.depth / 2;

/** Across metres where a side's corner tower begins: its walk runs on
 *  through the tower to the next side's. */
export const pineFortTowerFrom = wallDistance - (tower.size - tower.outset);

const lane = walk.inset + walk.depth + stair.width / 2;
const flight = (stair.treads / 2) * stair.treadDepth;

/** A side's one stair, along the inside of its wall right of the gateway,
 *  rising in two flights toward the corner tower. Heights are above the
 *  plaza. */
export const pineFortStair = {
    foot: { across: stair.footAcross, inward: lane, height: 0 },
    landing: {
        across: stair.footAcross + flight + stair.landing / 2,
        inward: lane,
        height: walk.height / 2,
    },
    top: {
        across:
            (stair.footAcross +
                2 * flight +
                stair.landing +
                pineFortTowerFrom) /
            2,
        inward: lane,
        height: walk.height,
    },
    width: stair.width,
};

/** A wall-frame point in the valley. */
export function readFortPoint(
    { gateway, roadBearing }: FortSide,
    point: FortPoint,
) {
    const outwardX = Math.cos(roadBearing);
    const outwardZ = Math.sin(roadBearing);
    return {
        x: gateway.x + point.across * outwardZ - point.inward * outwardX,
        z: gateway.z - point.across * outwardX - point.inward * outwardZ,
    };
}
