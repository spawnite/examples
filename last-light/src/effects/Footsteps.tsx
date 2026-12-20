import { useRef } from "react";
import {
    type Entity,
    playSound,
    preloadSound,
    useFootsteps,
    useParticles,
} from "@spawnite/engine";
import {
    stepMossRun1,
    stepMossRun2,
    stepMossRun3,
    stepMossRun4,
    stepMossRun5,
    stepMossRun6,
    stepMossWalk1,
    stepMossWalk2,
    stepMossWalk3,
    stepMossWalk4,
    stepMossWalk5,
    stepMossWalk6,
} from "@spawnite/assets/sounds";
import {
    heardStepMetres,
    pickVariant,
    quietStepSpeed,
    readStepVolume,
} from "../sound/steps";
import footstepFlecks from "./footstep-flecks.json";

//  Each footstep's flecks and sound. The flecks are a handful of duff and
//  bark chips kicked up, in the ground's browns, lit as the ground is,
//  with a short hop and a quick settle; the scene's `<Particles effects>`
//  holds the effect, `footstepFlecks`. The sound is a leather boot on moss
//  over soil from where the foot lands, the forest floor the valley is: a
//  walk's take, or a shorter run's past `runSpeed`, so a jog never plays
//  a walk's long roll. It lands as the drawn heel or toe meets the ground:
//  the engine times a gait's steps from its clips' own feet.

export { footstepFlecks };

/** Metres a second past which a step is a run's, which kicks more and
 *  plays a run's take. */
const runSpeed = 3.5;

/** The forest floor's steps at a walk and at a run, six takes each, any
 *  of which a step plays. */
const walkFiles: readonly string[] = [
    stepMossWalk1,
    stepMossWalk2,
    stepMossWalk3,
    stepMossWalk4,
    stepMossWalk5,
    stepMossWalk6,
];
const runFiles: readonly string[] = [
    stepMossRun1,
    stepMossRun2,
    stepMossRun3,
    stepMossRun4,
    stepMossRun5,
    stepMossRun6,
];
//  Loaded under the loading screen, so the first step is not late.
for (const url of [...walkFiles, ...runFiles])
    preloadSound(url, { placed: true });

/** How far each step's level falls under its speed's, and its pitch
 *  strays either way, so a walk never repeats one sample. */
const volumeSpread = 0.8;
const pitchSpread = 0.06;

/** Metres within which a step plays whole, an estimate to tune by ear. */
const stepNear = 2;

interface FootstepsProps {
    /** The character whose feet step. */
    entity: Entity;
}

/** Flecks and a step's sound at each of `entity`'s footsteps, on the
 *  effects bus. Mount it in a view, such as a CharacterSpawn's children. */
export function Footsteps({ entity }: FootstepsProps) {
    const particles = useParticles();
    const lastRef = useRef(-1);
    useFootsteps(
        entity,
        ({ position, speed, isHidden }) => {
            if (speed < quietStepSpeed) return;
            const isRun = speed > runSpeed;
            if (!isHidden)
                particles.spawn(footstepFlecks, {
                    at: position,
                    count: isRun ? 10 : 7,
                });
            const files = isRun ? runFiles : walkFiles;
            lastRef.current = pickVariant(lastRef.current, files.length);
            const volume = readStepVolume(speed);
            playSound(files[lastRef.current], {
                position,
                volume: [volume * volumeSpread, volume],
                pitch: [1 - pitchSpread, 1 + pitchSpread],
                minDistance: stepNear,
                maxDistance: heardStepMetres,
            });
        },
        { maxDistance: heardStepMetres },
    );
    return null;
}
