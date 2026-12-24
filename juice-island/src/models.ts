import manifest from "@spawnite/assets/models.json";
import { mangrove } from "@spawnite/assets/models";
import {
    registerClipTracks,
    registerCollisionMeshes,
    registerModel,
} from "@spawnite/engine";
import models from "./models.json";

//  Every model file the game serves, under its id, and the asset library's
//  models it draws, at the size the library measured each. The scene
//  imports this module, so a room registers the same entries a page does.

// All three outfits share a walk. Use the start phases and the midpoint
// of the stop range from spawnite model check to skip sampling at load.
const islanderStride = {
    startPhases: { forward: 0.15, backward: 0.95 },
    stopFadeSeconds: 0.3,
};
/** The player's own body, which `playerPaint.ts` registers again in each
 *  player colour. */
export const playerModel = { ...models.player, ...islanderStride };
for (const [id, model] of Object.entries(models)) {
    const islander =
        id === "player" || id === "player-hibiscus" || id === "player-orchid";
    registerModel(id, islander ? { ...model, ...islanderStride } : model);
}
//  The collision meshes the bake keeps beside the manifest, which the
//  physics fetches when the scene first builds a body.
registerCollisionMeshes(
    new URL("./models.collision-meshes.json", import.meta.url),
);
//  The clip tracks the bake keeps beside the manifest, which pose a
//  model's bone hit zones in the room and on the page.
registerClipTracks(new URL("./models.clip-tracks.bin", import.meta.url));
registerModel("mangrove", { ...manifest.mangrove, path: mangrove });
