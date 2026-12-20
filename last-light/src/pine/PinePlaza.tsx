import { useMemo } from "react";
import {
    Entity,
    InstancedModel,
    Relevance,
    useHeadless,
    useWorld,
    Views,
} from "@spawnite/engine";
//  The road post's model, registered with its painted material.
import "../models";
import { createRoadPostMaterial } from "../forest/propMaterials";
import { gameMap } from "../lantern/valley";
import { WardenBrand } from "./WardenBrand";
import { readPostSpot } from "./bell";
import { PinePlazaTrait } from "./eventTrait";
import { PineBossBar } from "./PineBossBar";
import { PineBossLights } from "./PineBossLight";
import { PineBossTell } from "./PineBossTell";
import { PineCalls } from "./PineCalls";
import { PineFort } from "./PineFort";
import { PineBossSounds } from "../sound/PineBossSounds";

//  The Pine's plaza in a scene: the mark that the scene holds the Pine's
//  event, which the room stands the bell's post for, the post's look, and
//  the boss's bar, its slam's tell on the ground and its sounds, and the
//  fight's calls.
//  The post is the road post's waymark, with no art of its own
//  (provisional); the bell's press and record stand on the room's own
//  post entity, `src/pine/bell.ts`, which the world's record keeps.

/** Marks the Pine's plaza and places its fort and bell post. */
export function PinePlaza() {
    const world = useWorld();
    const spot = useMemo(() => readPostSpot(world), [world]);
    const isHeadless = useHeadless();
    const material = useMemo(
        () => (isHeadless ? undefined : createRoadPostMaterial()),
        [isHeadless],
    );
    const instances = useMemo(
        () => [
            { position: [spot.x, spot.y, spot.z] as [number, number, number] },
        ],
        [spot],
    );
    return (
        <>
            <Entity traits={[PinePlazaTrait]} relevance={Relevance.Always} />
            {gameMap === "valley" && <PineFort />}
            <Views>
                <InstancedModel
                    model="road-post"
                    instances={instances}
                    material={material}
                />
                <PineBossBar />
                <PineBossLights />
                <PineBossTell />
                {gameMap === "valley" && <WardenBrand />}
                <PineBossSounds />
                <PineCalls />
            </Views>
        </>
    );
}
