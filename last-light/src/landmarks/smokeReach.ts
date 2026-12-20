//  Each camp's smoke column runs a frame callback while it stands, so the
//  valley's 62 camps and workings would run 62 however far the player
//  stood. A column stands only within the reach a player sees one from.
//  Inside the Deep the day air's fog ends at 130 m in depth 1 and 85 m in
//  depth 4 (`src/deep/DeepAir.tsx`), so no column shows past 130 m there.
//  From a home's clearing the noon's air holds, whose height fog the Deep
//  thickens to its cap of 0.6 (`deepDay` in `src/scenes/forestDark.ts`),
//  which never hides a column whole: there its size bounds the sight,
//  about 7 m of puffs, some 20 px tall at 300 m on a 1080 px screen (an
//  estimate).

/** Metres within which a camp's smoke shows whole and fades out. */
export const smokeSeenReach = 300;

/** Metres over which a column's rate fades to none at the seen reach, so
 *  it builds from its fire or thins out rather than appearing whole. */
export const smokeFadeMetres = 50;

/** Metres past which a column stands no longer. A column mounted at the
 *  seen reach emits nothing, so one at the edge never flickers, and its
 *  last puffs rise out before it goes. */
export const smokeLeaveReach = 350;

/** Steps of the rate, so a camp crossing the fade writes it a few times
 *  rather than at every pick. */
const smokeRateSteps = 4;

/** A point of a yard: x, y and z. */
type YardPoint = readonly [number, number, number];

/** Each camp whose smoke column stands, by its index in `points`, in
 *  their order, with its share of the column's rate. A camp within the
 *  seen reach stands, and one in `shown` stays to the leave reach. */
export function pickSmokeRates(
    points: readonly YardPoint[],
    at: { x: number; z: number },
    shown: ReadonlyMap<number, number>,
): Map<number, number> {
    const rates = new Map<number, number>();
    for (let camp = 0; camp < points.length; camp++) {
        const [x, , z] = points[camp];
        const metres = Math.hypot(x - at.x, z - at.z);
        const reach = shown.has(camp) ? smokeLeaveReach : smokeSeenReach;
        if (metres > reach) continue;
        const share = (smokeSeenReach - metres) / smokeFadeMetres;
        rates.set(
            camp,
            Math.round(Math.min(1, Math.max(0, share)) * smokeRateSteps) /
                smokeRateSteps,
        );
    }
    return rates;
}
