import {
    type DetailLevel,
    InstancedModel,
    type InstancePlacement,
    type ModelMaterial,
    useActiveQualityLevel,
} from "@spawnite/engine";
import { hashNumbers } from "@spawnite/engine/core";
import { lowQualities } from "./lowQuality";

/** A draw from 0 up to 1 fixed by a point, to the millimetre, and a salt,
 *  so the island lays out the same on every page: the engine's
 *  `hashNumbers` mixes whole numbers. */
export function hashPoint(x: number, z: number, salt: number) {
    return hashNumbers(Math.round(x * 1000), Math.round(z * 1000), salt);
}

/** Each model's placements, keyed by its name: one instanced batch each. */
export type Scatter = Map<string, InstancePlacement[]>;

/** Add one placement to a model's batch. */
export function addPlacement(
    scatter: Scatter,
    model: string,
    placement: InstancePlacement,
) {
    const list = scatter.get(model) ?? [];
    list.push(placement);
    scatter.set(model, list);
}

/** One of `models`, picked by a draw from 0 up to 1. */
export function pickModel<Model extends string>(
    models: readonly Model[],
    draw: number,
) {
    return models[
        Math.min(models.length - 1, Math.floor(draw * models.length))
    ];
}

/** Each plant's far form, the same leaves in fewer sections, which a
 *  phone's levels draw past the work camera's reach so the opening view at
 *  Low holds the phone budget's 200,000 triangles. A far form keeps its
 *  near one's bounds, so a plant that hides a character still does. */
const farModels: Partial<Record<string, string>> = {
    palm: "palm-far",
    "tree-fern": "tree-fern-far",
    "leafy-shrub": "leafy-shrub-far",
    "flower-bush": "flower-bush-far",
};

/** Metres from the camera past which a phone's levels draw a plant's far
 *  form: past the work camera's subject, and short of the core camera,
 *  which stands 79 m from its island. */
const farDistance = 40;

/** The far level a phone's levels draw `model` at, or none: Medium and
 *  High draw every plant whole at every distance. */
export function useFarLevels(model: string): DetailLevel[] | undefined {
    const quality = useActiveQualityLevel();
    const far = farModels[model];
    if (!far || !lowQualities.has(quality)) return undefined;
    return [{ model: far, distance: farDistance }];
}

/** A scatter's batches and the material they wear. */
interface ScatterBatchesProps {
    scatter: Scatter;
    material?: ModelMaterial;
}

/** A scatter drawn as one instanced batch per model. */
export function ScatterBatches({ scatter, material }: ScatterBatchesProps) {
    return (
        <>
            {[...scatter].map(([model, placements]) => (
                <ScatterBatch
                    key={model}
                    model={model}
                    placements={placements}
                    material={material}
                />
            ))}
        </>
    );
}

interface ScatterBatchProps {
    model: string;
    placements: InstancePlacement[];
    material?: ModelMaterial;
}

/** One model's batch, with its far form at a phone's levels. */
export function ScatterBatch({
    model,
    placements,
    material,
}: ScatterBatchProps) {
    return (
        <InstancedModel
            model={model}
            instances={placements}
            material={material}
            levels={useFarLevels(model)}
        />
    );
}
