import { Color, MeshStandardMaterial } from "three";
import {
    definePaintedSurface,
    type ModelMaterial,
    registerClipTracks,
    registerCollisionMeshes,
    registerModel,
    SurfaceType,
} from "@spawnite/engine";
import { floorMaterials } from "./forest/floorMaterials";
import { premiumTrunkMaterials } from "./forest/premiumTrunkLooks";
import { premiumTrunkColliders } from "./forest/standTrees";
import {
    oreRockBrokenModel,
    oreRockMaterial,
    oreRockModel,
} from "./content/ore-rock";
import {
    sulfurRockBrokenModel,
    sulfurRockMaterial,
    sulfurRockModel,
} from "./content/sulfur-rock";
import { rockRubbleMaterial, rockRubbleModel } from "./content/rock-rubble";
import { propMaterials } from "./forest/propMaterials";
import { fallenLogCollider } from "./forest/fallenLog";
import {
    livingBirchFarModel,
    livingBirchMaterial,
    livingBirchModel,
    livingBirchTrunk,
} from "./content/living-birch";
import { graniteMaterials } from "./content/granite";
import { findModelFamilySurface } from "./content/modelSurfaces";
import models from "./models.json";
import {
    pineFortFarModel,
    pineFortMaterial,
    pineFortModel,
} from "./pine/fortMaterial";
import { ashenModelExtras } from "./weapons/ashenModel";
import {
    ashenModelName,
    runnerModelName,
    throwerModelName,
} from "./weapons/ashenNames";
import { runnerModelExtras } from "./weapons/runnerModel";
import { throwerModelExtras } from "./weapons/throwerModel";

//  The collision meshes the bake keeps beside the manifest, which the
//  physics fetches when the scene first builds a body.
registerCollisionMeshes(
    new URL("./models.collision-meshes.json", import.meta.url),
);
//  The clip tracks the bake keeps beside the manifest, which pose a
//  model's bone hit zones in the room and on the page.
registerClipTracks(new URL("./models.clip-tracks.bin", import.meta.url));
//  What a model wears in place of its file's materials, by id: the
//  floor's painted models the painted surface, the props' their grained
//  wood and clear glass, and the mineable rocks each their family's.
const materials = new Map<string, ModelMaterial>([
    ...Object.entries(floorMaterials),
    ...Object.entries(graniteMaterials),
    [oreRockModel, oreRockMaterial],
    [oreRockBrokenModel, oreRockMaterial],
    [sulfurRockModel, sulfurRockMaterial],
    [sulfurRockBrokenModel, sulfurRockMaterial],
    [rockRubbleModel, rockRubbleMaterial],
    //  The leafed birch, both its levels on its family's one material.
    [livingBirchModel, livingBirchMaterial],
    [livingBirchFarModel, livingBirchMaterial],
    ...Object.entries(propMaterials),
    //  The Deep's premium trunks, each its family's one material.
    ...Object.entries(premiumTrunkMaterials),
    [pineFortModel, pineFortMaterial],
    [pineFortFarModel, pineFortMaterial],
]);

/** How a mark is dulled toward the bark round it. */
interface DulledMaterialOptions {
    /** Multiplies the file's colour everywhere, a lamp's light included. */
    tint: string;
    /** The colour the surface turns toward in the sun. */
    sunlit: string;
    /** How far it turns toward `sunlit`, 0 to 1. */
    share: number;
}

/** A painted surface whose colour is its file's times `tint`, and which
 *  turns toward `sunlit` in the sun. */
function createDulledMaterial({
    tint,
    sunlit,
    share,
}: DulledMaterialOptions): ModelMaterial {
    const surface = definePaintedSurface({ sunlit: { color: sunlit, share } });
    const tintColor = new Color(tint);
    return (original) => {
        const painted = surface(original);
        if (painted instanceof MeshStandardMaterial)
            painted.color.multiply(tintColor);
        return painted;
    };
}

//  The blaze's fresh wood pale and warm against the bark, its upper rim
//  lit in the file, so from 8 m it reads as a cut of fresh wood and not
//  a dark slot in the trunk.
const blaze = createDulledMaterial({
    tint: "#d0b898",
    sunlit: "#dcb87e",
    share: 0.55,
});
for (const id of ["mark-blaze", "mark-blaze-spent"]) materials.set(id, blaze);

// Each model uses its registered material. The Ashen, thrower and runner
// carry their hit zones, fade and gaits. The fallen log carries its collider.
for (const [id, model] of Object.entries(models))
    registerModel(id, {
        ...model,
        surface:
            id === pineFortModel || id === pineFortFarModel
                ? SurfaceType.Wood
                : findModelFamilySurface(id),
        material: materials.get(id),
        ...(id === ashenModelName && ashenModelExtras),
        ...(id === throwerModelName && throwerModelExtras),
        ...(id === runnerModelName && runnerModelExtras),
        //  The fallen log stands as a flat-crowned prism wherever it is
        //  placed, a map's prop or the forest's batch
        //  (`forest/fallenLog.ts`).
        ...(id === "log-fallen" && { collider: fallenLogCollider }),
        //  The birch stands on its trunk's cylinder, which its alpha-cut
        //  material keeps the bake from fitting.
        ...(id === livingBirchModel && { collider: livingBirchTrunk }),
        //  A premium trunk stands on its trunk's cylinder until felled.
        ...(id in premiumTrunkColliders && {
            collider:
                premiumTrunkColliders[id as keyof typeof premiumTrunkColliders],
        }),
    });
