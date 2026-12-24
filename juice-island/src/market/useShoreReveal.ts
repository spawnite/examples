import { useFrame } from "@react-three/fiber";
import { isMotionReduced, useSettings } from "@spawnite/engine";
import { useRef, useState } from "react";
import { revealSeconds, ShoreStage } from "./shore";

/** Seconds since this page saw the shore bought, and whether the coast has
 * come to rest. An island that was open before the page arrived, or a
 * player who asked for less motion, starts at rest. */
export function useShoreReveal(stage: ShoreStage) {
    const isStill = useSettings(isMotionReduced);
    const secondsRef = useRef(Infinity);
    const previousRef = useRef(stage);
    const [isSettled, setIsSettled] = useState(true);
    useFrame((_, deltaSeconds) => {
        const previous = previousRef.current;
        previousRef.current = stage;
        const wasBought =
            previous === ShoreStage.Offered && stage === ShoreStage.Open;
        if (wasBought && !isStill) {
            secondsRef.current = 0;
            if (isSettled) setIsSettled(false);
            return;
        }
        if (secondsRef.current === Infinity) return;
        // A page left in the background returns to one long frame.
        secondsRef.current += Math.min(deltaSeconds, 0.1);
        if (secondsRef.current < revealSeconds && !isStill) return;
        secondsRef.current = Infinity;
        if (!isSettled) setIsSettled(true);
    });
    return { secondsRef, isSettled };
}
