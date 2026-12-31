import { useFrame } from "@react-three/fiber";
import {
    GroundTrait,
    setFixedAnisotropy,
    useCharacter,
    useQueryFirst,
    useTrait,
} from "@spawnite/engine";
import {
    cosine,
    measureLength,
    sine,
    TransformTrait,
} from "@spawnite/engine/core";
import { useEffect, useMemo, useRef } from "react";
import {
    BufferAttribute,
    BufferGeometry,
    type Mesh,
    MeshStandardMaterial,
    RepeatWrapping,
    SRGBColorSpace,
    TextureLoader,
} from "three";

//  The register's painted detail: a disc of hand-painted ground laid over
//  the flat floor, only where the eye is drawn. At night it fills the
//  lantern's pool and ends on the pool's line; by day it follows the
//  player's feet and fades out a few metres round them, so the masses
//  beyond stay simple.
//  ponytail: a disc over the ground in the scene, drawn in the pool's or
//  the player's place; the ground shader drawing its own detail by a mask
//  lifts it, and lets the detail follow the cover under it.

const texture = "assets/register/painted-ground.webp";
/** Metres one repeat of the painted texture covers. */
const tile = 3.5;
/** Metres the disc stands over the ground, so the ground never shows through. */
const lift = 0.025;
const rings = 22;
const segments = 128;

export interface DetailRingProps {
    /** Where the disc stands: a fixed centre, or the player's feet. */
    centre: { x: number; z: number } | "player";
    /** Metres from the centre to the disc's edge at each angle. */
    radiusAt: (angle: number) => number;
    /** Metres over which the disc fades out inside its edge; 0 is a clean line. */
    fade: number;
    /** The share of the painted detail laid over the floor, 0 to 1. */
    strength: number;
}

/** A disc of painted ground detail, draped on the ground. */
export function DetailRing({
    centre,
    radiusAt,
    fade,
    strength,
}: DetailRingProps) {
    const surface = useTrait(useQueryFirst(GroundTrait), GroundTrait)?.surface;
    const character = useCharacter();
    const meshRef = useRef<Mesh>(null);
    const placedRef = useRef<{ x: number; z: number } | null>(null);

    const geometry = useMemo(() => {
        const made = new BufferGeometry();
        const count = (rings + 1) * segments + 1;
        made.setAttribute(
            "position",
            new BufferAttribute(new Float32Array(count * 3), 3),
        );
        made.setAttribute(
            "uv",
            new BufferAttribute(new Float32Array(count * 2), 2),
        );
        made.setAttribute(
            "color",
            new BufferAttribute(new Float32Array(count * 4), 4),
        );
        const indices: number[] = [];
        //  The centre is the last vertex; ring 0 is the innermost.
        const middle = count - 1;
        for (let step = 0; step < segments; step++)
            indices.push(middle, (step + 1) % segments, step);
        for (let ring = 0; ring < rings; ring++)
            for (let step = 0; step < segments; step++) {
                const next = (step + 1) % segments;
                const a = ring * segments + step;
                const b = ring * segments + next;
                const c = (ring + 1) * segments + step;
                const d = (ring + 1) * segments + next;
                indices.push(a, b, c, b, d, c);
            }
        made.setIndex(indices);
        return made;
    }, []);
    useEffect(() => () => geometry.dispose(), [geometry]);

    const material = useMemo(() => {
        const map = new TextureLoader().load(texture);
        // ponytail: keep the painted disc at 0.2.5's rate until plain
        // meshes can mark ground detail as decoration.
        setFixedAnisotropy(map, 1);
        map.wrapS = RepeatWrapping;
        map.wrapT = RepeatWrapping;
        map.colorSpace = SRGBColorSpace;
        return new MeshStandardMaterial({
            map,
            vertexColors: true,
            transparent: true,
            depthWrite: false,
            roughness: 1,
            metalness: 0,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
        });
    }, []);
    useEffect(
        () => () => {
            material.map?.dispose();
            material.dispose();
        },
        [material],
    );

    /** Lays the disc round `x`, `z` on the ground. */
    const lay = (x: number, z: number) => {
        if (!surface) return;
        const position = geometry.getAttribute("position") as BufferAttribute;
        const uv = geometry.getAttribute("uv") as BufferAttribute;
        const colour = geometry.getAttribute("color") as BufferAttribute;
        const writeVertex = (
            index: number,
            px: number,
            pz: number,
            alpha: number,
        ) => {
            position.setXYZ(
                index,
                px,
                surface.readHeightAt({ x: px, z: pz }) + lift,
                pz,
            );
            uv.setXY(index, px / tile, pz / tile);
            colour.setXYZW(index, 1, 1, 1, alpha * strength);
        };
        for (let ring = 0; ring <= rings; ring++)
            for (let step = 0; step < segments; step++) {
                const angle = (step / segments) * Math.PI * 2;
                const edge = radiusAt(angle);
                const reach = edge * ((ring + 1) / (rings + 1)) ** 0.8;
                const alpha =
                    fade > 0
                        ? Math.min(Math.max((edge - reach) / fade, 0), 1)
                        : 1;
                writeVertex(
                    ring * segments + step,
                    x + cosine(angle) * reach,
                    z + sine(angle) * reach,
                    alpha * alpha * (3 - 2 * alpha),
                );
            }
        writeVertex((rings + 1) * segments, x, z, 1);
        position.needsUpdate = true;
        uv.needsUpdate = true;
        colour.needsUpdate = true;
        geometry.computeVertexNormals();
        geometry.computeBoundingSphere();
        placedRef.current = { x, z };
    };

    //  A fixed disc is laid once the ground is known; one that follows the
    //  player is laid again each time the feet move a quarter metre.
    useFrame(() => {
        let at: { x: number; z: number } | undefined;
        if (centre === "player") {
            const feet = character?.get(TransformTrait)?.position;
            if (feet) at = { x: feet.x, z: feet.z };
        } else at = centre;
        if (!at || !surface) return;
        const placed = placedRef.current;
        if (placed && measureLength(placed.x - at.x, placed.z - at.z) < 0.25)
            return;
        lay(at.x, at.z);
        if (meshRef.current) meshRef.current.visible = true;
    });

    return (
        <mesh
            ref={meshRef}
            geometry={geometry}
            material={material}
            visible={false}
            frustumCulled={false}
            renderOrder={0}
        />
    );
}
