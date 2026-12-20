import { useEffect } from "react";
import {
    readDevtoolsActionContext,
    useAttachedWorld,
} from "@spawnite/engine/devtools";
import {
    createPageSeedDriver,
    findSeed,
    loadSeed,
    seedParameter,
    seedRules,
} from "./seeds";

/** Whether the address's seed is loading now, so a second mount, as
 *  React's strict mode makes, starts no second load. Once it loads, the
 *  address no longer names it. */
let isAddressSeedLoading = false;

/** Loads the seed the address names, such as `?start=village`, once the
 *  page's first map stands, then takes the parameter off the address, so
 *  a reload keeps what was played since. A built page loads none, so a
 *  shared link never resets a player's farm. */
export async function loadAddressSeed() {
    if (!import.meta.env.DEV || isAddressSeedLoading) return;
    const address = new URL(window.location.href);
    const value = address.searchParams.get(seedParameter);
    if (value === null) return;
    const seed = findSeed(value);
    if (!seed) {
        const names = seedRules.map((rule) => rule.seed).join(", ");
        console.error(
            `?${seedParameter}=${value} names no seed: use one of ${names}.`,
        );
        return;
    }
    isAddressSeedLoading = true;
    try {
        const context = readDevtoolsActionContext();
        const driver = createPageSeedDriver(context.world);
        await driver.settle();
        console.info(await loadSeed(context, seed, driver));
        address.searchParams.delete(seedParameter);
        window.history.replaceState(window.history.state, "", address);
    } catch (error) {
        console.error(error);
    } finally {
        isAddressSeedLoading = false;
    }
}

/** Loads the seed a development page's address names, as
 *  `?start=village` does, once the game's world is attached to the
 *  devtools. The devtools mount beside the canvas, and the canvas's frame
 *  loop attaches the world later, after the physics loads. */
export function SeedFromAddress() {
    const isAttached = useAttachedWorld() !== null;
    useEffect(() => {
        if (isAttached) void loadAddressSeed();
    }, [isAttached]);
    return null;
}
