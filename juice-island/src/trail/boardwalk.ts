import { boardwalkDeck, boardwalkLegs, type Spot } from "../land/layout";

//  The mangrove trail's boardwalk as points with their deck's height: the
//  deck stands over the water at `boardwalkDeck`, and each leg's two ends
//  come down to the sand they rest on, the beach's or the sandbar's, so a
//  character walks on and off it with no step.

/** Metres a leg's end stands over the sand under it. */
const restOver = 0.1;

/** Each leg's points with the deck's height at each, from `heightAt`, the
 *  ground's height at a point. */
export function listBoardwalkLegs(
    heightAt: (x: number, z: number) => number,
): Spot[][] {
    return boardwalkLegs.map((leg) =>
        leg.map(([x, z], index): Spot => {
            const isEnd = index === 0 || index === leg.length - 1;
            return [
                x,
                isEnd ? Math.max(heightAt(x, z), 0) + restOver : boardwalkDeck,
                z,
            ];
        }),
    );
}
