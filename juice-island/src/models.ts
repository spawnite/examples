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
for (const [id, model] of Object.entries(models)) registerModel(id, model);
//  The collision meshes the bake keeps beside the manifest, which the
//  physics fetches when the scene first builds a body.
registerCollisionMeshes(
    new URL("./models.collision-meshes.json", import.meta.url),
);
//  The clip tracks the bake keeps beside the manifest, which pose a
//  model's bone hit zones in the room and on the page.
registerClipTracks(new URL("./models.clip-tracks.bin", import.meta.url));
registerModel("mangrove", { ...manifest.mangrove, path: mangrove });
