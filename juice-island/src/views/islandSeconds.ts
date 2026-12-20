import { readUnixSeconds, useWorldRead, type World } from "@spawnite/engine";

/** The room's wall clock in whole seconds. */
function readIslandSecond(world: World) {
    return Math.floor(readUnixSeconds(world));
}

/** The room's wall clock as this page holds it, in whole seconds, so a
 *  fruit turns golden on the tree as its second comes. Read after each
 *  step, so every tree and grow ring on the page moves to the next second
 *  in one commit, where a timer each would fire out of step and commit
 *  the scene dozens of times a second. */
export function useIslandSeconds() {
    return useWorldRead(readIslandSecond);
}
