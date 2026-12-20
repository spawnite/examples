import {
    pauseDayClock,
    resumeDayClock,
    useAuthorityEffect,
    useLandscapeEntity,
} from "@spawnite/engine";

/** Stops the day at the hour the scene opens on, and lets it run again
 *  once taken out. Without it the day runs, 20 minutes from one noon to
 *  the next, and a room's runs on while its page is closed, so a creator
 *  who steps away comes back to night. */
export function StillDay() {
    const ground = useLandscapeEntity();
    useAuthorityEffect(
        (authority) => {
            pauseDayClock(authority, { ground });
            //  A scene's exit may take the Landscape, and its clock, first.
            return () => {
                if (ground.isAlive()) resumeDayClock(authority, { ground });
            };
        },
        [ground],
    );
    return null;
}
