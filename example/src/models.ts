import {
    registerClipTracks,
    registerCollisionMeshes,
    registerModel,
} from "@spawnite/engine";
import models from "./models.json";

//  Every model file the example serves, under its id, and its own names
//  for them. The kit's tall tree, a metre high, is tall enough that the
//  character cannot step onto it, where the kit's boulder is not.
for (const [id, model] of Object.entries(models)) registerModel(id, model);
//  The collision meshes the bake keeps beside the manifest, which the
//  physics fetches when the scene first builds a body.
registerCollisionMeshes(
    new URL("./models.collision-meshes.json", import.meta.url),
);
//  The clip tracks the bake keeps beside the manifest, which pose a
//  model's bone hit zones in the room and on the page.
registerClipTracks(new URL("./models.clip-tracks.bin", import.meta.url));
registerModel("tree", models["tree-tall"]);
