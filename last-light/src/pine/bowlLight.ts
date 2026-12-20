/** Where the fort's one fire light stands: the bowl it is over, and its
 *  share of full strength, 0 to 1. */
export interface BowlLightPlace {
    at: number;
    fade: number;
}

/** It heads for another bowl only while that bowl is `keepFor` metres
 *  nearer than its own, and fades out at the old bowl and in at the new
 *  over `fadeSeconds` each, so no bowl's light pops. */
export const bowlLightRules = { keepFor: 3, fadeSeconds: 0.25 } as const;

/** Steps `place` one frame on, from each bowl's distance to the point the
 *  player looks at, and returns it. The light heads for the nearest bowl
 *  only while that bowl stays `keepFor` metres nearer, judged again each
 *  frame, so a view that turns back mid-fade brings the light back up
 *  where it stands. With no place yet, it stands lit at the nearest bowl. */
export function stepBowlLight(
    place: BowlLightPlace,
    distances: readonly number[],
    deltaSeconds: number,
) {
    let nearest = 0;
    distances.forEach((distance, index) => {
        if (distance < distances[nearest]) nearest = index;
    });
    if (place.at < 0) {
        place.at = nearest;
        place.fade = 1;
        return place;
    }
    const heading =
        distances[place.at] - distances[nearest] > bowlLightRules.keepFor
            ? nearest
            : place.at;
    const step = deltaSeconds / bowlLightRules.fadeSeconds;
    if (heading === place.at) {
        place.fade = Math.min(1, place.fade + step);
        return place;
    }
    place.fade = Math.max(0, place.fade - step);
    if (place.fade === 0) place.at = heading;
    return place;
}
