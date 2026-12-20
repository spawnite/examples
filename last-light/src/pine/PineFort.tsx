import { useMemo } from "react";
import {
    Entity,
    GroundTrait,
    InstancedModel,
    SurfaceType,
    useQueryFirst,
    useTrait,
    type DetailLevel,
    type InstancePlacement,
} from "@spawnite/engine";
import { triangleMesh } from "@spawnite/engine/core";
import { FortBraziers, layFortBraziers } from "./FortBraziers";
import { FortLanterns, layFortLanterns, layFortWindows } from "./FortLanterns";
import { pineFortFarModel, pineFortModel } from "./fortMaterial";
import { pineFortDimensions, pineFortSides } from "./fortLayout";

const levels: DetailLevel[] = [
    { model: pineFortFarModel, distance: 50, castShadow: false },
];

const fortCollider = {
    shape: triangleMesh(),
    surface: SurfaceType.Wood,
};

/** The fortress: one side's model turned onto each road, its two visual
 *  levels over a simpler solid whose stairs are slopes into the walk, a
 *  fire bowl inside each gate, and its lanterns and lit tower windows. */
export function PineFort() {
    const surface = useTrait(useQueryFirst(GroundTrait), GroundTrait)?.surface;
    const fort = useMemo(() => {
        if (!surface) return null;
        const sides = pineFortSides.map(({ gateway, yawRadians }) => ({
            ...gateway,
            y: surface.readHeightAt(gateway),
            yawRadians,
        }));
        const instances: InstancePlacement[] = sides.map(
            ({ x, y, z, yawRadians }) => ({
                position: [x, y + pineFortDimensions.modelFoot, z],
                yawRadians,
            }),
        );
        const bowls = layFortBraziers((point) => surface.readHeightAt(point));
        const lanterns = layFortLanterns((point) =>
            surface.readHeightAt(point),
        );
        const windows = layFortWindows((point) => surface.readHeightAt(point));
        return { sides, instances, bowls, lanterns, windows };
    }, [surface]);
    if (!fort) return null;

    return (
        <>
            <InstancedModel
                model={pineFortModel}
                levels={levels}
                instances={fort.instances}
                collider={false}
                conceals
            />
            {fort.sides.map(({ x, y, z, yawRadians }) => (
                <Entity
                    key={yawRadians}
                    name="Pine fort wall and stairs"
                    position={[x, y + pineFortDimensions.modelFoot, z]}
                    // Entity model collision adds the model's front turn.
                    rotation={[0, yawRadians + Math.PI, 0]}
                    model="pine-fort-palisade-collision"
                    collider={fortCollider}
                    view={false}
                />
            ))}
            <FortBraziers bowls={fort.bowls} />
            <FortLanterns lanterns={fort.lanterns} windows={fort.windows} />
        </>
    );
}
