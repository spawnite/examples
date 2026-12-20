//  The held first night, for `spawnite play profile --scenario night-hold`:
//  a home planted on the nearest open ground, 3 m ahead of the keeper, its
//  bell rung at the nightfall, and the run records once the first wave
//  stands at the light's rim, the camera on it. Every step is a Play tools
//  action a creator presses.
import { createQuery, TransformTrait } from "@spawnite/engine";
import {
    LanternTrait,
    readLanternLight,
} from "../../../src/lantern/lantern.ts";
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

/** Creatures at the rim before the run records: a wave's front, which
 *  the first ward night brings at its smallest. */
const atRim = 3;
/** Metres past the light's radius a creature counts at its rim. */
const rimMargin = 4;
/** Wall seconds from the bell to the wave at the rim: the bell's lead,
 *  then the walk in. */
const waveSeconds = 120;

const lanterns = createQuery(LanternTrait, TransformTrait);

export default async (scope: MomentScope): Promise<string> => {
    await waitForCharacter(scope);
    //  The spawn stands by the Pine's plaza, where no home may stand.
    await runAction("Place: open ground for a home");
    await runAction("Home: plant here, with a chest");
    const home = await waitFor(
        () => scope.world.queryFirst(lanterns) ?? undefined,
        20,
        "The planted home did not reach the page",
    );
    await runAction("Night: ring the bell now");
    await waitForNight(scope, waveSeconds);
    const rim = await waitFor(
        () => {
            const light = readLanternLight(scope.world, home);
            if (!light) return undefined;
            const near = listCreatures(scope).filter(
                ({ x, z }) =>
                    Math.hypot(x - light.position.x, z - light.position.z) <=
                    light.radius + rimMargin,
            );
            return near.length >= atRim ? near : undefined;
        },
        waveSeconds,
        `${atRim} creatures did not reach the light's rim`,
    );
    await faceToward(scope, findMiddle(rim));
    return `${rim.length} creatures stand at the home light's rim, the camera on them.`;
};
