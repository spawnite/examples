import { SiegeTrait, throwFlare } from "../../src/night/siege";
import { readLanternLights } from "../../src/night/lanterns";
import { runAuthoritativeSystemForTest } from "@spawnite/engine/testing";
import type { NightScene } from "./scene";

/** Throws a flare of the one night `night` fights, as the end of a player's
 *  throw does, for a case whose players' bodies hold no quick use. Its
 *  step runs the throw and a tick. */
export function throwTestFlare(night: NightScene) {
    runAuthoritativeSystemForTest(
        { world: night.world, step: () => night.step(1 / 60) },
        (step) => {
            const siege = step.world.queryFirst(SiegeTrait);
            const lantern = readLanternLights(step).find(
                (light) => light.entity === siege?.get(SiegeTrait)?.lantern,
            );
            if (!siege || !lantern)
                throw new Error("throwTestFlare: no night is fought.");
            throwFlare(step, siege, lantern);
        },
    );
}
