import { useQuery, useWorld } from "@spawnite/engine";
import { useRef } from "react";
import { BallTrait } from "../../ball/ball";
import { createHitWatch, type HitWatch } from "./hitWatch";
import { SetRing } from "../set/SetRing";
import { SetRangeView } from "../set/SetRangeView";
import { createSetPresses, type SetPresses } from "../set/setCues";
import { BallMarks } from "./BallMarks";
import { HitFlash, readGuess } from "./HitFlash";

//  What a player reads the ball by: its soft shadow straight under it, the
//  marker where it will land and a dot where it will first turn off a wall
//  while the tuning's `landingMarker` is on, a rim and a tail on it after a
//  hard hit, a burst at each hit by its tier, and the ball's bounces, heard,
//  with the dust of a hard landing. The marks read the page's own flight, so
//  they show where the ball goes, not where the drawn ball lags.

/** What the ball draws beside its own view: each ball's marks, the hit
 *  flash with a set's column of light, and the set's reach around the
 *  player's own car. */
export function BallViews() {
    const world = useWorld();
    const balls = useQuery(BallTrait);
    //  The guess on the page at mount is old.
    const watchRef = useRef<HitWatch | null>(null);
    const watch = (watchRef.current ??= createHitWatch(readGuess(world)));
    const pressesRef = useRef<SetPresses | null>(null);
    const presses = (pressesRef.current ??= createSetPresses());
    return (
        <>
            {balls.map((ball) => (
                <BallMarks key={String(ball)} ball={ball} watch={watch} />
            ))}
            <HitFlash watch={watch} presses={presses} />
            <SetRing presses={presses} />
            <SetRangeView />
        </>
    );
}
