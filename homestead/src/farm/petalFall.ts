import { useThree } from "@react-three/fiber";
import fallingPetals from "@spawnite/assets/particles/falling-petals.json";
import { useParticles } from "@spawnite/engine";
import { useCallback, useEffect, useRef } from "react";
import { Object3D, type ColorRepresentation, type Vector3Like } from "three";

/** One fall of petals: where it falls from, the seconds it keeps
 *  dropping new ones, or none where its caller ends it, and how it
 *  looks. */
export interface PetalFallOptions {
    at: Vector3Like;
    seconds?: number;
    /** × the effect's 6 petals a second, and the air it starts full of. */
    rateMultiplier?: number;
    scale?: number;
    color?: ColorRepresentation;
}

/** Answers a call that lets petals fall at a place for its seconds, or
 *  until the end it answers is called, then stops the fall; the engine
 *  keeps the petals in the air until they land. Every fall still playing
 *  ends as the view leaves. */
export function usePetalFall() {
    const particles = useParticles();
    const scene = useThree((state) => state.scene);
    const ends = useRef(new Set<() => void>());
    useEffect(
        () => () => {
            for (const end of ends.current) end();
        },
        [],
    );
    //  ponytail: `spawn` loops this looping effect forever and drops
    //  `count`. Back to `spawn` once it plays a spawn once.
    return useCallback(
        ({ at, seconds, ...look }: PetalFallOptions) => {
            const anchor = new Object3D();
            anchor.position.set(at.x, at.y, at.z);
            scene.add(anchor);
            const handle = particles.follow(fallingPetals, anchor, look);
            const stopping =
                seconds === undefined
                    ? undefined
                    : setTimeout(end, seconds * 1000);
            //  Once only: a second stop puts an ended emitter back.
            function end() {
                if (!ends.current.has(end)) return;
                clearTimeout(stopping);
                handle.stop();
                scene.remove(anchor);
                ends.current.delete(end);
            }
            ends.current.add(end);
            return end;
        },
        [particles, scene],
    );
}
