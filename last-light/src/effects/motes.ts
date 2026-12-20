import type { MotesProps } from "@spawnite/engine";

//  Last Light's motes, each a `<Motes>` a scene mounts: specks that show
//  only where light falls, so they draw the eye to the sun patches by day
//  and never drift in the dark.

/** Dust hanging in the sun patches under the canopy, drifting down the
 *  wind and turning slowly. */
export const sunDust: MotesProps = {
    //  Small, muted specks show in light shafts against the shaded canopy
    //  and blend into the brighter sky.
    count: 420,
    size: 0.007,
    minLightRatio: 2,
    color: "#7c7050",
    windShare: 0.03,
    turbulence: 0.25,
    turbulenceSeconds: 9,
    twinkle: 0.45,
};
