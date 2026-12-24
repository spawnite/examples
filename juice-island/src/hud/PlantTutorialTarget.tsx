import { useWorldRead } from "@spawnite/engine";
import { IslandTutorialTarget } from "./IslandTutorialTarget";
import { findPlantHole, plantTutorial } from "../controls/tutorials";

/** The goal shows the tree. Leave the neighbouring plots clear. */
export function PlantTutorialTarget() {
    const plot = useWorldRead(findPlantHole);
    if (!plot) return null;
    return (
        <IslandTutorialTarget
            tutorial={plantTutorial}
            position={plot.position}
            radius={plot.radius}
        />
    );
}
