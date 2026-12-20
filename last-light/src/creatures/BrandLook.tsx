import { SpellLook } from "@spawnite/engine/abilities";
import {
    homeThrowerBrand,
    pineThrowerBrand,
    throwerBrand,
} from "../night/claw";
import {
    brandAsh,
    brandEmbers,
    brandFlash,
    brandSmoke,
    brandCore,
    brandHalo,
    brandWake,
} from "../effects/effectFiles";

//  The thrower's brand in flight, as every page draws the engine's
//  projectile the room launches at the release: the same smoke and red
//  core the hand charged through the wind-up, with its drawn halo (`casterCues.ts`), a wake
//  of wisps along its straight line, and a burst of red embers and shreds
//  of shadow where it ends, on a player, on cover or at its range
//  (`brandEmbers` in `effectFiles.ts`). A cue under the art rule's
//  parity, so no quality level draws it differently.
//  The scene's `<Particles effects>` holds every effect it names, as
//  `shadeEffects` lists them.

/** The brand's look, for the thrower's herd to mount. */
export function BrandLook() {
    return (
        <>
            {[throwerBrand, pineThrowerBrand, homeThrowerBrand].map(
                (ability) => (
                    <SpellLook
                        key={ability.name}
                        ability={ability}
                        projectile={[
                            brandSmoke,
                            brandCore,
                            brandHalo,
                            brandWake,
                        ]}
                        impact={[brandFlash, brandEmbers, brandAsh]}
                    />
                ),
            )}
        </>
    );
}
