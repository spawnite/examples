import { findNavMeshPoint, type Position, type World } from "@spawnite/engine";
import { Vector3 } from "three";
import { gladePlaces } from "../../../maps/gladePlaces";
import { mineSeams } from "../../../maps/minePlaces";
import { isCardClear, isDogHidden } from "../../dogSight";
import { isOnGlade } from "../../gladeGoals";
import { FarmMap, FarmMapTrait } from "../../maps";
import {
    bakeryDogRestPosition,
    bakeryPosition,
} from "../../../maps/farmPlaces";

/** Metres its card is drawn toward the camera, over the knee-high cover,
 *  or short of the solid it would stand in. */
export const cardPull = 0.6;
/** Metres the drawn dog spans across: nose to tail in a frame side on, a
 *  jump's widest, and paw to paw in one facing the camera or away, read
 *  from the sheet's opaque pixels. */
export const drawnAcross = { side: 2.04, jump: 2.56, facing: 1 };
/** Where it may sit by a goal, from the goal: to a side, so it neither
 *  stands in the player's way nor hides behind them. */
const seats = [
    [1.8, -0.5],
    [-1.8, -0.5],
    [1.8, 1.2],
    [-1.8, 1.2],
] as const;
/** Where it sits by the road out, whose sides are hedge that would hide
 *  it: on the path's edge, short of the gap. */
const roadSeats = [[-0.7, 2.8]] as const;
/** Where it sits by the mine's main seam: out on the yard, short of it.
 *  The seam stands at the screen's right edge from the yard's middle,
 *  where a seat beside it falls under the minimap and the coins. */
const mainSeamSeats = [[-3, 2.5]] as const;
const mainSeam = mineSeams.find(({ id }) => id === "main")?.position ?? null;
//  The post's call and pips stand off its east side and its count over
//  it, so the dog sits west of it, level with it and never in front,
//  where it hides nothing the player reads there.
/** Where it sits by the post through the sword lesson. */
const postSeats = [[-2.6, -0.5]] as const;
/** Where it lies by the bakery while the bread bakes. */
const bakeryRests = [
    [
        bakeryDogRestPosition[0] - bakeryPosition[0],
        bakeryDogRestPosition[2] - bakeryPosition[2],
    ],
] as const;

/** The step's goal, the player's feet, the way the camera looks back
 *  from what it frames toward its eye, and whether the goal is the post
 *  of the sword lesson. */
interface SeatOptions {
    goal: Position;
    feet: Vector3;
    back: Vector3;
    isPostLesson?: boolean;
    isResting?: boolean;
}

/** The seat by `goal` farthest from the player's `feet` with floor under
 *  it, of those a camera looking back along `back` sees where any is, or
 *  null where none has floor. */
export function findSeat(
    world: World,
    { goal, feet, back, isPostLesson, isResting }: SeatOptions,
) {
    //  By its place, since the road is the goal from the dodge on, before
    //  its own step.
    const isRoad =
        isOnGlade(world) && Math.abs(goal[2] - gladePlaces.road[2]) < 1;
    const isMainSeam =
        world.get(FarmMapTrait)?.map === FarmMap.Mine &&
        !!mainSeam &&
        Math.hypot(goal[0] - mainSeam[0], goal[2] - mainSeam[2]) < 0.5;
    const isBakery =
        world.get(FarmMapTrait)?.map === FarmMap.Farm &&
        Math.hypot(goal[0] - bakeryPosition[0], goal[2] - bakeryPosition[2]) <
            0.5;
    const places = isPostLesson
        ? postSeats
        : isResting && isBakery
          ? bakeryRests
          : isRoad
            ? roadSeats
            : isMainSeam
              ? mainSeamSeats
              : seats;
    const free = places.flatMap(([east, south]) => {
        const seat = new Vector3(goal[0] + east, goal[1], goal[2] + south);
        const { point } = findNavMeshPoint(world, seat, { maxDistance: 0.3 });
        return point ? [seat.copy(point)] : [];
    });
    //  A seat the camera sees with room for the card drawn whole, side on,
    //  beats one it only sees, so a waiting dog needs no clamp. Where none
    //  is clear, the farthest hidden one still beats none.
    const seen = free.filter(
        (seat) => !isDogHidden(world, { place: seat, back }),
    );
    const roomy = seen.filter((seat) => isRoomy(world, seat, back));
    const picks = roomy.length > 0 ? roomy : seen.length > 0 ? seen : free;
    return picks.reduce<Vector3 | null>(
        (best, seat) =>
            best && best.distanceTo(feet) >= seat.distanceTo(feet)
                ? best
                : seat,
        null,
    );
}

/** Whether the card is drawn its whole pull, side on, from `place`
 *  toward a camera looking back along `back`. */
export const isRoomy = (world: World, place: Vector3, back: Vector3) =>
    isCardClear(world, {
        place,
        back,
        metres: cardPull,
        across: drawnAcross.side,
    });
