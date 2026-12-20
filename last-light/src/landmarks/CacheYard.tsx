import { Suspense, useMemo } from "react";
import { Box3, Mesh, type Material } from "three";
import {
    GlowSprite,
    readModel,
    useModel,
    type InstancePlacement,
} from "@spawnite/engine";
import { createRoadPostMaterial } from "../forest/propMaterials";
import { PaintedFlame } from "../lantern/PaintedFlame";
import models from "../models.json";
import { DrawWithin } from "./DrawWithin";
import { placeInYard, type PvpCacheSite } from "./sites";
import { faceAlong, fitToGround, placeOnCopy } from "./yardFit";
import type { YardProps } from "./LandmarkYards";
import { beadReach, cacheMarkerModel } from "./yardReach";
import { LampLight } from "../lantern/LampLight";

const barricades = [
    { right: -6.5, ahead: 2.4, turn: 0.3 },
    { right: 6.5, ahead: 2.4, turn: -0.3 },
    { right: 3.7, ahead: -6.4, turn: -0.5 },
];

const trunks = [
    { right: -8.5, ahead: -2.4, turn: 0.2 },
    { right: 8.5, ahead: -2.4, turn: -0.2 },
    { right: -4.5, ahead: -9, turn: -0.5 },
];

type ReadHeight = (x: number, z: number) => number;

export function layCacheYard(site: PvpCacheSite, readHeight: ReadHeight) {
    const yaw = faceAlong(site.gateBearing);
    const chest = placeInYard(site, site.chest);
    const plinth: InstancePlacement = {
        position: [chest.x, readHeight(chest.x, chest.z) - 0.06, chest.z],
        yawRadians: yaw + Math.PI / 2,
        scale: [0.9, 0.55, 0.8],
    };
    const logs = barricades.map(({ turn, ...point }): InstancePlacement => {
        const at = placeInYard(site, point);
        const facing = yaw + turn;
        const fit = fitToGround(readHeight, at, facing, models["log-fallen"]);
        return {
            position: [at.x, fit.y - 0.08, at.z],
            rotation: fit.rotation,
            yawRadians: facing,
            scale: [1.65, 1.5, 1.5],
        };
    });
    const markers = trunks.map(({ turn, ...point }): InstancePlacement => {
        const at = placeInYard(site, point);
        return {
            position: [at.x, readHeight(at.x, at.z), at.z],
            yawRadians: yaw + turn,
            // Fit the valley snag to the marker's height and trunk radius.
            scale: [0.37, 0.43, 0.37],
        };
    });
    const pit = placeInYard(site, { right: 2.6, ahead: -0.6 });
    const pitModel = models["watchpost-fire"];
    const fit = fitToGround(readHeight, pit, yaw, pitModel);
    const fire: InstancePlacement = {
        position: [pit.x, fit.y, pit.z],
        rotation: fit.rotation,
        yawRadians: yaw,
    };
    const flame = placeOnCopy(pitModel, pit, fit, yaw).placePoint(0, 0, 0.18);
    const props: YardProps = [
        ["rock-painted-e", [plinth]],
        ["log-fallen", logs],
        [cacheMarkerModel, markers],
        ["watchpost-fire", [fire]],
    ];
    return { markers, flame, props };
}

/** The road post's painted cloth, its own file, mounted above head height
 *  on the trunks. */
function CacheCloth({
    markers,
}: {
    markers: ReturnType<typeof layCacheYard>["markers"];
}) {
    const { scene } = useModel(readModel("road-post-cloth"));
    const strip = useMemo(() => {
        let cloth: { mesh: Mesh; material: Material } | undefined;
        scene.traverse((part) => {
            if (
                part instanceof Mesh &&
                !Array.isArray(part.material) &&
                part.material.name === "road-cloth"
            )
                cloth = { mesh: part, material: part.material };
        });
        if (!cloth)
            throw new Error(
                "The road post's cloth model needs a road-cloth material for the PvP cache.",
            );
        const bounds = new Box3().setFromObject(cloth.mesh);
        return {
            geometry: cloth.mesh.geometry,
            material: createRoadPostMaterial()(cloth.material),
            offset: [
                -(bounds.min.x + bounds.max.x) / 2,
                4.2 - bounds.max.y,
                0.36 - (bounds.min.z + bounds.max.z) / 2,
            ] as [number, number, number],
        };
    }, [scene]);
    return markers.map(({ position, yawRadians }) => (
        <group
            key={position.join(",")}
            position={position}
            rotation-y={yawRadians}
        >
            <DrawWithin reach={beadReach}>
                <mesh
                    dispose={null}
                    geometry={strip.geometry}
                    material={strip.material}
                    position={strip.offset}
                />
            </DrawWithin>
        </group>
    ));
}

export function CacheYardCues({
    yard,
}: {
    yard: ReturnType<typeof layCacheYard>;
}) {
    return (
        <>
            <Suspense fallback={null}>
                <CacheCloth markers={yard.markers} />
            </Suspense>
            <group position={yard.flame}>
                <DrawWithin reach={beadReach}>
                    <PaintedFlame
                        position={[0, 0, 0]}
                        height={0.58}
                        intensity={3.2}
                        flicker={0.11}
                    />
                </DrawWithin>
                <GlowSprite
                    color="#ff983e"
                    intensity={1.2}
                    size={0.8}
                    minPixels={2}
                />
                <LampLight
                    color="#ff983e"
                    intensity={4}
                    distance={8}
                    decay={1.5}
                    cue
                />
            </group>
        </>
    );
}
