//  The Pine's siege, for `spawnite play profile --scenario pine-siege`: the
//  keeper in the Pine's plaza, its bell rung past its rests and its first
//  wave opened, and the run records once the wave stands in view, the
//  camera on it. Every step is a Play tools action a creator presses.
import {
    faceToward,
    findMiddle,
    listCreatures,
    runAction,
    waitFor,
    waitForCharacter,
    waitForNight,
    type MomentScope,
} from "./moment.ts";
import { readLocalCharacter, TransformTrait } from "@spawnite/engine";

/** Creatures in view before the run records: the wave's front. */
const inView = 6;
/** Metres from the keeper a creature counts in view. */
const viewMetres = 60;
/** Wall seconds from the first wave's opening to its front in view. */
const waveSeconds = 120;

export default async (scope: MomentScope): Promise<string> => {
    await waitForCharacter(scope);
    //  So the wave's strikes leave the keeper standing through the run.
    await runAction("State: invulnerable on");
    await runAction("Place: the Pine's plaza");
    await runAction("Night: ring the Pine's bell now");
    await runAction("Night: the Pine's first wave now");
    //  The event pours its dark over the plaza as its wave comes: the run
    //  records the night, not the pour.
    await waitForNight(scope, waveSeconds);
    const wave = await waitFor(
        () => {
            const at = readLocalCharacter(scope.world)?.get(
                TransformTrait,
            )?.position;
            if (!at) return undefined;
            const near = listCreatures(scope).filter(
                ({ x, z }) => Math.hypot(x - at.x, z - at.z) <= viewMetres,
            );
            return near.length >= inView ? near : undefined;
        },
        waveSeconds,
        `${inView} creatures did not come within ${viewMetres} m of the plaza`,
    );
    await faceToward(scope, findMiddle(wave));
    return `${wave.length} creatures of the Pine's first wave stand within ${viewMetres} m, the camera on them.`;
};
