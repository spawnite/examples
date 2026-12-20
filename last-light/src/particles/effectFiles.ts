import { holdNightEffect } from "../effects/heldGlow";
import { resolveEffectSprites } from "../effects/effectFiles";
import campSmokeFile from "./camp-smoke.json";
import gunSmokeFile from "./gun-smoke.json";
import muzzleFlashFile from "./muzzle-flash.json";
import revolverFlashFile from "./revolver-flash.json";
import revolverSmokeFile from "./revolver-smoke.json";

//  The game's copies of the library's effects whose sprites are PNGs
//  beside them, as `effects/effectFiles.ts` says. Each sprite is the
//  library's own file under the same name. `spawnite add asset` writes an
//  effect packed, its sprites inline, and refuses a file already here, so
//  one added again is unpacked the same way, or the effect files' test
//  fails on its data URIs.

const sprites = import.meta.glob<string>("./*.png", {
    eager: true,
    query: "?url&no-inline",
    import: "default",
});

export const gunSmoke = resolveEffectSprites(gunSmokeFile, sprites);
export const muzzleFlash = resolveEffectSprites(muzzleFlashFile, sprites);
//  Hunt: Showdown's and Arc Raiders' daytime flashes keep a short core
//  that clips to white. Held whole, the
//  core read as a muted orange at noon, so it keeps half the exposure,
//  with the sparks that share its batch.
/** The revolver flash's materials that draw its flare sprite, by their
 *  uuids in the file: the core and its halo's, the sparks' and the
 *  keeper's, which share one batch. */
const revolverFlareMaterials = [
    "ad120d29-2115-4050-8554-a886bade266b",
    "424ea403-ccf3-46dd-85af-601892d76c2e",
    "aedf3984-7ca6-4499-8011-d3eb6bae52f6",
];

/** The revolver's flash: a tongue of flame along the shot round a small
 *  near-white core, with spurts at the cylinder's gap, which shrinks to
 *  about three quarters and dims to a quarter on its second frame. Tuned
 *  at night, its flame holds that look through the frame's exposure at
 *  every hour, so the noon's exposure of 2.4 no longer draws it twice as
 *  bright, and its core keeps half the exposure so it still clips to
 *  white by day. */
export const revolverFlash = holdNightEffect(
    resolveEffectSprites(revolverFlashFile, sprites),
    {
        weights: Object.fromEntries(
            revolverFlareMaterials.map((material) => [material, 0.5]),
        ),
    },
);
/** The revolver's smoke: the library's puffs, two of them, born as the
 *  muzzle rides the gun's flip. */
export const revolverSmoke = resolveEffectSprites(revolverSmokeFile, sprites);
/** A burnt camp's smoke: the library's puffs as a thin looping column
 *  over its fire, so the camp reads from the road by day. */
export const campSmoke = resolveEffectSprites(campSmokeFile, sprites);
