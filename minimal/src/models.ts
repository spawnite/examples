import {
    ModelClip,
    registerClipTracks,
    registerCollisionMeshes,
    registerModel,
} from "@spawnite/engine";
import models from "./models.json";

//  The robot keeps its run in the air: its own jump raises both arms for a
//  second and a half, longer than the jump.
const robotClips = { [ModelClip.Jump]: "run" };

//  Every model file under public/assets, under its id.
for (const [id, model] of Object.entries(models))
    registerModel(
        id,
        id === "visor-bot" ? { ...model, clips: robotClips } : model,
    );
//  The collision meshes the bake keeps beside the manifest, which the
//  physics fetches when the scene first builds a body.
registerCollisionMeshes(
    new URL("./models.collision-meshes.json", import.meta.url),
);
//  The clip tracks the bake keeps beside the manifest, which pose a
//  model's bone hit zones in the room and on the page.
registerClipTracks(new URL("./models.clip-tracks.bin", import.meta.url));
