import { useLiveReducedMotion } from "@spawnite/ui";
import { useEffect, useMemo, type Ref } from "react";
import type { BufferGeometry, Mesh } from "three";
import { useBeachSandMaps } from "../venue/beachSand";
import { createLandMaterial } from "../venue/landMaterial";
import type { ArenaNumbers } from "../../arena/dimensions";
import type { SandMaps } from "../court/sandLook";
import { keepBuilt } from "../court/keepBuilt";
import { useAppliedArena } from "../court/useAppliedArena";

const keepStage =
    keepBuilt<ReturnType<typeof createLandMaterial>["material"]>();

/** The whole party uses the same program. Arena reads and map pairs
 * can be different objects even when the numbers and textures match. */
export function readStageMaterial(
    numbers: ArenaNumbers,
    maps: SandMaps,
    still: boolean,
) {
    return keepStage(numbers, still, [maps.shade, maps.normal], () => {
        const land = createLandMaterial(numbers, maps, {
            isStage: true,
            still,
        });
        land.showBeach(true);
        return land.material;
    });
}

/** The foreground and the sand pressed up around each parked car take
 * the beach's grain and light in world space, across every mesh edge. */
export default function StageSand({
    geometry,
    shadowRef,
    shown = true,
}: {
    geometry: BufferGeometry;
    shadowRef?: Ref<Mesh>;
    shown?: boolean;
}) {
    const numbers = useAppliedArena();
    const maps = useBeachSandMaps();
    const still = useLiveReducedMotion();
    const material = useMemo(
        () => numbers && readStageMaterial(numbers, maps, still),
        [maps, numbers, still],
    );
    // The foreground owns the material. A car changing slots or
    // leaving the party must never dispose the other cars' program.
    useEffect(
        () => () => {
            if (!shadowRef) material?.dispose();
        },
        [material, shadowRef],
    );
    if (!material || !shown) return null;
    return (
        <mesh
            ref={shadowRef}
            geometry={geometry}
            material={material}
            renderOrder={shadowRef ? -4 : -3}
        />
    );
}
