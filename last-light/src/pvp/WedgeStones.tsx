import { useMemo } from "react";
import {
    GroundTrait,
    InstancedModel,
    requireHeightfieldSurface,
    useQueryFirst,
    useTrait,
} from "@spawnite/engine";
import { isUnderWater } from "../forest/biome";
import { gameValley } from "../lantern/valley";
import { listWedgeStones } from "./wedgeStoneLayout";

//  The wedge's line of stones on the game's valley: each stone on the ground
//  under it, none in the lake, with the collider its model's hull gives, so
//  a character walks between the stones and never through one.

/** Metres a stone beds into the ground, so it never stands on a point. */
const sink = 0.08;

/** The line of stones along each edge of the wedge in the dark. */
export function WedgeStones() {
    const groundSurface = useTrait(
        useQueryFirst(GroundTrait),
        GroundTrait,
    )?.surface;
    //  The forest stands on a heightfield.
    const surface = groundSurface && requireHeightfieldSurface(groundSurface);
    const instances = useMemo(() => {
        if (!surface) return [];
        const readHeight = (x: number, z: number) =>
            surface.readHeightAt({ x, z });
        return listWedgeStones(
            gameValley,
            (x, z) => !isUnderWater(readHeight(x, z), surface.sea),
        ).map(({ x, z, yawRadians, scale }) => ({
            position: [x, readHeight(x, z) - sink, z] as [
                number,
                number,
                number,
            ],
            yawRadians,
            scale,
        }));
    }, [surface]);
    if (instances.length === 0) return null;
    return <InstancedModel model="seam-stone" instances={instances} />;
}
