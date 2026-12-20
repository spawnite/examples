import { useMemo } from "react";
import type { Vector3Like } from "three";
import { playSound, preloadSound } from "@spawnite/engine";
import type { BakedKind } from "../creatures/kinds";
import type { ShadeBake } from "../creatures/shadeBake";
import {
    createHerdSteps,
    herdStepFiles,
    herdStepReach,
    listenToHerd,
    type HerdStepPlay,
    type SteppingCreature,
} from "./herdSteps";

//  Loaded under the loading screen, so the first step is not late.
for (const url of herdStepFiles) preloadSound(url, { placed: true });

/** Plays one creature's step from its feet, on the effects bus. */
export function playHerdStep({ url, at, volume, pitch }: HerdStepPlay) {
    playSound(url, {
        position: at,
        volume,
        pitch,
        minDistance: 2,
        maxDistance: herdStepReach,
    });
}

/** A herd's ears: call the answer once a frame, after the herd steps its
 *  clips, with its creatures and the camera's place. */
export function useHerdSteps(kind: BakedKind, bake: Pick<ShadeBake, "clips">) {
    return useMemo(() => {
        const steps = createHerdSteps();
        const readCycleSeconds = (clip: string) => bake.clips[clip].seconds;
        return (herd: Iterable<SteppingCreature>, listener: Vector3Like) =>
            listenToHerd(steps, herd, {
                kind,
                listener,
                readCycleSeconds,
                play: playHerdStep,
            });
    }, [kind, bake]);
}
