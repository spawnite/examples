import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
    BoxGeometry,
    CircleGeometry,
    DoubleSide,
    MeshBasicMaterial,
    RingGeometry,
    type Group,
    type Mesh,
} from "three";
import {
    readLocalCharacter,
    readTrait,
    useEvent,
    useParticles,
    useWorld,
} from "@spawnite/engine";
import { particles } from "../kits/diorama-village";
import {
    ProjectileEndedEvent,
    ProjectileName,
    ProjectilesTrait,
    type Shot,
} from "../projectiles";

//  Skyfall's shot in flat colours, no texture to load: a shadow that
//  darkens under a ring the width of its strike while the blade drops,
//  then the blade standing in the ground.

/** Skyfall's look, in metres and seconds. */
export const swordShotLook = {
    /** Metres over the landing point the blade starts its fall. */
    dropHeight: 5,
    /** Seconds the landed blade stands before it is gone. */
    standSeconds: 0.45,
};

/** Shots drawn at once; more wait for a slot. */
const drawnCount = 3;

const flat = (color: string, opacity = 1) =>
    new MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        toneMapped: false,
        side: DoubleSide,
    });

const landing = { x: 0, z: 0 };

/** Where `shot` lands: its range along its flight from where it left. */
const readLanding = (
    shot: Pick<Shot, "x" | "z" | "aimX" | "aimZ" | "range" | "travelled">,
    out: typeof landing,
) => {
    out.x = shot.x + shot.aimX * (shot.range - shot.travelled);
    out.z = shot.z + shot.aimZ * (shot.range - shot.travelled);
    return out;
};
const puffAt = { x: 0, y: 0, z: 0 };

/** The local character's Skyfalls. */
export function SwordShots() {
    const world = useWorld();
    const effects = useParticles();
    const parts = useMemo(
        () => ({
            shadow: new CircleGeometry(1, 32),
            shadowMaterials: Array.from({ length: drawnCount }, () =>
                flat("#1a1024", 0),
            ),
            ring: new RingGeometry(0.92, 1, 48),
            ringMaterials: Array.from({ length: drawnCount }, () =>
                flat("#fff1c9", 0),
            ),
            blade: new BoxGeometry(0.14, 1.3, 0.05),
            guard: new BoxGeometry(0.5, 0.08, 0.08),
            bladeMaterial: flat("#fff6e0"),
            guardMaterial: flat("#8a5a2b"),
        }),
        [],
    );
    const shadowsRef = useRef<(Mesh | null)[]>([]);
    const ringsRef = useRef<(Mesh | null)[]>([]);
    const bladesRef = useRef<(Group | null)[]>([]);
    //  Each landed blade's place and age, and the next slot.
    const landedRef = useRef(
        Array.from({ length: drawnCount }, () => ({
            x: 0,
            y: 0,
            z: 0,
            age: 99,
        })),
    );
    const nextLandedRef = useRef(0);

    useEvent(ProjectileEndedEvent, ({ record }) => {
        if (record.kind !== ProjectileName.Skyfall) return;
        const index = nextLandedRef.current;
        nextLandedRef.current = (index + 1) % drawnCount;
        Object.assign(landedRef.current[index], {
            x: record.x,
            y: record.y,
            z: record.z,
            age: 0,
        });
        puffAt.x = record.x;
        puffAt.y = record.y + 0.05;
        puffAt.z = record.z;
        effects.spawn(particles.dustPuff, { at: puffAt });
        effects.spawn(particles.meleePuff, { at: puffAt, count: 14 });
    });

    useFrame((_, deltaSeconds) => {
        const character = readLocalCharacter(world);
        const pool = character && readTrait(character, ProjectilesTrait)?.pool;
        let fallCount = 0;
        for (const shot of pool?.shots ?? []) {
            if (!shot.isLive) continue;
            const share = shot.travelled / Math.max(shot.range, 0.01);
            if (
                shot.kind.name === ProjectileName.Skyfall &&
                fallCount < drawnCount
            ) {
                readLanding(shot, landing);
                const ground = shot.y - shot.kind.height + 0.04;
                const shadow = shadowsRef.current[fallCount];
                const ring = ringsRef.current[fallCount];
                const blade = bladesRef.current[fallCount];
                if (shadow && ring && blade) {
                    const radius = shot.burstRadius;
                    shadow.visible = ring.visible = blade.visible = true;
                    shadow.position.set(landing.x, ground, landing.z);
                    ring.position.set(landing.x, ground + 0.01, landing.z);
                    //  The shadow grows and darkens as the blade comes.
                    shadow.scale.setScalar(radius * (0.3 + 0.5 * share));
                    parts.shadowMaterials[fallCount].opacity =
                        0.2 + 0.4 * share;
                    ring.scale.setScalar(radius);
                    parts.ringMaterials[fallCount].opacity = 0.35 + 0.4 * share;
                    //  It falls faster as it comes, as a dropped thing does.
                    const height =
                        swordShotLook.dropHeight * (1 - share * share);
                    blade.position.set(
                        landing.x,
                        ground + 0.5 + height,
                        landing.z,
                    );
                }
                fallCount += 1;
            }
        }
        for (let index = fallCount; index < drawnCount; index += 1) {
            const shadow = shadowsRef.current[index];
            const ring = ringsRef.current[index];
            const blade = bladesRef.current[index];
            if (shadow) shadow.visible = false;
            if (ring) ring.visible = false;
            //  A landed blade stands where it struck for a moment.
            const landed = landedRef.current[index];
            landed.age += deltaSeconds;
            if (!blade) continue;
            blade.visible = landed.age < swordShotLook.standSeconds;
            blade.position.set(landed.x, landed.y + 0.45, landed.z);
        }
        for (let index = 0; index < fallCount; index += 1)
            landedRef.current[index].age += deltaSeconds;
    });

    return (
        <>
            {parts.shadowMaterials.map((material, index) => (
                <mesh
                    key={`shadow${index}`}
                    ref={(mesh) => {
                        shadowsRef.current[index] = mesh;
                    }}
                    geometry={parts.shadow}
                    material={material}
                    rotation-x={-Math.PI / 2}
                    visible={false}
                    renderOrder={9}
                />
            ))}
            {parts.ringMaterials.map((material, index) => (
                <mesh
                    key={`ring${index}`}
                    ref={(mesh) => {
                        ringsRef.current[index] = mesh;
                    }}
                    geometry={parts.ring}
                    material={material}
                    rotation-x={-Math.PI / 2}
                    visible={false}
                    renderOrder={10}
                />
            ))}
            {parts.shadowMaterials.map((_, index) => (
                <group
                    key={`blade${index}`}
                    ref={(group) => {
                        bladesRef.current[index] = group;
                    }}
                    visible={false}
                >
                    <mesh
                        geometry={parts.blade}
                        material={parts.bladeMaterial}
                        renderOrder={10}
                    />
                    <mesh
                        geometry={parts.guard}
                        material={parts.guardMaterial}
                        position-y={0.55}
                        renderOrder={10}
                    />
                </group>
            ))}
        </>
    );
}
