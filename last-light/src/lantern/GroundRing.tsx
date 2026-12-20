import { useFrame } from "@react-three/fiber";
import {
    useWorld,
    type CollisionMask,
    type GroundSurface,
} from "@spawnite/engine";
import { castRay, type Entity } from "@spawnite/engine/core";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
    BufferAttribute,
    BufferGeometry,
    DoubleSide,
    MeshBasicMaterial,
    Vector3,
} from "three";

//  A ring lying on the ground, a ribbon whose every point stands on the
//  ground under it: the placeholder for a light's hard edge and a land's
//  rim, which the look stream replaces with the light mask's line.

/** Points round the ring. */
export const ringSegments = 96;
const segments = ringSegments;
/** Segments a dash covers, and the same left open after it. */
const dashSegments = 3;
/** Metres the ribbon stands over the ground, so the ground never hides it. */
const lift = 0.06;
/** Metres over the ring's center the rays start from, and their reach. */
const rayRise = 40;
const rayReach = 120;
/** Frames a still ring keeps looking for ground it has not found, such as
 *  past a cliff's edge, before it stops. */
const mostTries = 120;

const from = new Vector3();
const down = new Vector3(0, -1, 0);

/** The triangles of the ribbon's segments, two a segment, every one for a
 *  solid ring, or `dashSegments` on and as many off for a dashed one, the
 *  claim map's sign of ground a lantern may not take. */
export function buildRingIndex(isDashed: boolean): number[] {
    const index: number[] = [];
    for (let i = 0; i < segments; i++) {
        if (isDashed && Math.floor(i / dashSegments) % 2 === 1) continue;
        const a = i * 2;
        const b = ((i + 1) % segments) * 2;
        index.push(a, b, a + 1, a + 1, b, b + 1);
    }
    return index;
}

//  One index holds both, solid then dashed, and the draw range picks one,
//  so a ghost that turns refused and back uploads nothing new.
const solidCount = buildRingIndex(false).length;
const dashedCount = buildRingIndex(true).length;
const bothIndex = [...buildRingIndex(false), ...buildRingIndex(true)];

export interface GroundRingProps {
    /** The ring's center in the world; the ring draws in its parent's
     *  space with the center at its origin. */
    center: { x: number; y: number; z: number };
    radius: number;
    /** Metres across the ribbon. */
    width: number;
    color: string;
    opacity?: number;
    /** Samples the terrain surface directly for previews that cross props. */
    readHeightAt?: GroundSurface["readHeightAt"];
    /** Entities the rays pass through, such as the player's character. */
    ignore?: readonly Entity[];
    /** The layers the rays meet, such as the ground alone; every layer
     *  where left out. */
    collisionMask?: CollisionMask;
    /** Lays the ribbon on the ground again every frame, for a ring that
     *  moves, such as a ghost's. A still ring lays itself until every point
     *  found the ground. */
    isMoving?: boolean;
    /** Draws the ribbon in dashes, for land a lantern may not take. */
    isDashed?: boolean;
    /** Draws the ring: a hidden one stays laid, to show again with no new
     *  rays. */
    isVisible?: boolean;
}

/** A ring of `radius` metres on the ground round `center`. */
export function GroundRing({
    center,
    radius,
    width,
    color,
    opacity = 0.85,
    readHeightAt,
    ignore,
    collisionMask,
    isMoving = false,
    isDashed = false,
    isVisible = true,
}: GroundRingProps) {
    const world = useWorld();
    const geometry = useMemo(() => {
        const made = new BufferGeometry();
        made.setAttribute(
            "position",
            new BufferAttribute(new Float32Array(segments * 2 * 3), 3),
        );
        made.setIndex(bothIndex);
        return made;
    }, []);
    useLayoutEffect(() => {
        if (isDashed) geometry.setDrawRange(solidCount, dashedCount);
        else geometry.setDrawRange(0, solidCount);
    }, [geometry, isDashed]);
    const material = useMemo(
        () =>
            new MeshBasicMaterial({
                color,
                transparent: true,
                opacity,
                depthWrite: false,
                side: DoubleSide,
                toneMapped: false,
            }),
        // The colour and opacity change in place below.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [],
    );
    useEffect(() => {
        material.color.set(color);
        material.opacity = opacity;
    }, [material, color, opacity]);
    useEffect(
        () => () => {
            geometry.dispose();
            material.dispose();
        },
        [geometry, material],
    );
    const isLaidRef = useRef(false);
    const laidForRef = useRef("");
    const heightReaderRef = useRef<typeof readHeightAt>(undefined);
    const triesRef = useRef(0);

    useFrame(() => {
        const key = `${center.x},${center.y},${center.z},${radius},${width}`;
        if (
            key !== laidForRef.current ||
            readHeightAt !== heightReaderRef.current
        ) {
            isLaidRef.current = false;
            triesRef.current = 0;
            heightReaderRef.current = readHeightAt;
        }
        if (isLaidRef.current && !isMoving) return;
        laidForRef.current = key;
        const positions = geometry.getAttribute("position") as BufferAttribute;
        let missed = 0;
        for (let i = 0; i < segments; i++) {
            const angle = (i / segments) * Math.PI * 2;
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            for (const [side, reach] of [
                [0, radius - width / 2],
                [1, radius + width / 2],
            ] as const) {
                const x = cos * reach;
                const z = sin * reach;
                const worldX = center.x + x;
                const worldZ = center.z + z;
                let height = center.y;
                if (readHeightAt) {
                    height = readHeightAt({ x: worldX, z: worldZ });
                } else {
                    from.set(worldX, center.y + rayRise, worldZ);
                    const hit = castRay(world, {
                        from,
                        direction: down,
                        maxDistance: rayReach,
                        ...(ignore && { ignore: [...ignore] }),
                        ...(collisionMask && { collisionMask }),
                    });
                    if (hit) height = hit.point.y;
                    else missed++;
                }
                positions.setXYZ(i * 2 + side, x, height - center.y + lift, z);
            }
        }
        positions.needsUpdate = true;
        geometry.computeBoundingSphere();
        triesRef.current++;
        isLaidRef.current = missed === 0 || triesRef.current >= mostTries;
    });

    return (
        <mesh
            geometry={geometry}
            material={material}
            frustumCulled={false}
            renderOrder={2}
            visible={isVisible}
        />
    );
}
