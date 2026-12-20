import {
    FloatingText,
    playSound,
    preloadSound,
    useEvent,
    useFloatingText,
} from "@spawnite/engine";
import { ballVolleyLight1, pointPearlBloom } from "@spawnite/assets/sounds";
import { BallKickedEvent } from "../behaviours/kicks.plugin";
import { RingScoredEvent } from "../behaviours/runs.plugin";

export function preloadRunSounds() {
    preloadSound([ballVolleyLight1, pointPearlBloom], { placed: true });
    return undefined;
}

//  Full volume within the follow camera's reach, silent across the meadow.
const range = { minDistance: 8, maxDistance: 22 };

/** Play each sound where the shot happened, even if the ball has returned. */
export function RunFeedback() {
    const text = useFloatingText();
    useEvent(BallKickedEvent, ({ record }) => {
        playSound(ballVolleyLight1, {
            position: record.at,
            ...range,
            volume: 0.9,
            pitch: [0.95, 1.05],
        });
    });
    useEvent(RingScoredEvent, ({ record }) => {
        playSound(pointPearlBloom, {
            position: record.at,
            ...range,
            volume: 0.8,
            pitch: [0.98, 1.02],
        });
        text.show({ at: record.at, text: "+1" });
    });
    return <FloatingText />;
}
