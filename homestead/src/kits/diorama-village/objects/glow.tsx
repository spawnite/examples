import { Billboard } from "@react-three/drei";
import { useEffect, useMemo } from "react";
import {
    AdditiveBlending,
    Color,
    MeshBasicMaterial,
    type ColorRepresentation,
} from "three";
import { createHaloTexture } from "./flame";

//  ponytail: one soft round texture for every glow the kit's cave lays,
//  never disposed: 4 KB for the page's life.
let haloTexture: ReturnType<typeof createHaloTexture> | undefined;
const readHaloTexture = () => (haloTexture ??= createHaloTexture());

/** An additive glow of `color` at `intensity`, lit by nothing, so it shows
 *  at every quality level, bloom or none. Made once for its values. */
export function useGlowMaterial(color: ColorRepresentation, intensity: number) {
    const material = useMemo(
        () =>
            new MeshBasicMaterial({
                map: readHaloTexture(),
                color: new Color(color).multiplyScalar(intensity),
                blending: AdditiveBlending,
                transparent: true,
                depthWrite: false,
                toneMapped: false,
            }),
        [color, intensity],
    );
    useEffect(() => () => material.dispose(), [material]);
    return material;
}

/** What `GlowHalo` takes: its middle, its size across, and its glow. */
export interface GlowHaloProps {
    position: readonly [number, number, number];
    size: number;
    color: ColorRepresentation;
    intensity: number;
}

/** A round glow turned to the camera, as a flame's halo is: the light a
 *  crystal or a mushroom gives the air round it, which reads on a phone
 *  where the point lights and the bloom are fewer. */
export function GlowHalo({ position, size, color, intensity }: GlowHaloProps) {
    const material = useGlowMaterial(color, intensity);
    return (
        <Billboard position={position}>
            <mesh material={material} renderOrder={1}>
                <planeGeometry args={[size, size]} />
            </mesh>
        </Billboard>
    );
}

/** What `GlowPool` takes: its middle, its size across and along, its
 *  material, which its owner may recolour each frame, and whether it lies
 *  on the ground or stands on a wall facing +z. */
export interface GlowPoolProps {
    position: readonly [number, number, number];
    size: readonly [number, number];
    material: MeshBasicMaterial;
    /** @defaultValue `false`, lying on the ground */
    onWall?: boolean;
}

/** A soft pool of light lying on the ground, as a lamp's or a door's
 *  light falls on the floor under it, or on the wall behind a glow. */
export function GlowPool({
    position,
    size,
    material,
    onWall = false,
}: GlowPoolProps) {
    return (
        <mesh
            position={position}
            rotation-x={onWall ? 0 : -Math.PI / 2}
            material={material}
            renderOrder={1}
        >
            <planeGeometry args={size} />
        </mesh>
    );
}
