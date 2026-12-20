import { type InstancedModelProps, type ModelMaterial } from "@spawnite/engine";
import type { Material } from "three";
import { floorRock } from "../forest/floorMaterials";

const boulder = "granite-boulder";
const farBoulder = "granite-boulder-far";

let sharedRock: Material | undefined;
const granite: ModelMaterial = (source) => (sharedRock ??= floorRock(source));

export const graniteMaterials = {
    [boulder]: granite,
    [farBoulder]: granite,
};

export const graniteBoulder = {
    model: `assets/granite/${boulder}.glb`,
    conceals: true,
    levels: [
        {
            model: `assets/granite/${farBoulder}.glb`,
            distance: 30,
        },
    ],
} satisfies Omit<InstancedModelProps, "instances">;
