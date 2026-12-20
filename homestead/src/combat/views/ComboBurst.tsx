import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
    AdditiveBlending,
    BoxGeometry,
    DoubleSide,
    MeshBasicMaterial,
    NormalBlending,
    PlaneGeometry,
    RingGeometry,
    type Group,
    type Mesh,
} from "three";
import {
    readLocalCharacter,
    readTrait,
    TransformTrait,
    useEvent,
    useParticles,
    useWorld,
} from "@spawnite/engine";
import { particles } from "../kits/diorama-village";
import { comboColors } from "../combo";
import { BurstAct, burstTuning, ComboBurstTrait } from "../comboBurst";
import { SkillName, SkillStruckEvent } from "../skillHits";

//  Each level its own kind of picture in the combo's colours: a gold ring
//  that sweeps out along the ground, ember blades that circle the body,
//  and violet slashes that cross each monster the storm strikes. Flat
//  colours added over the frame, no texture to load, a fixed pool each.

/** The burst's look, in metres and seconds. */
export const burstLook = {
    /** Seconds the shockwave's ring takes to reach its radius and fade. */
    ringSeconds: 0.3,
    /** Seconds one turn of the blades takes: three blades pass a point
     *  once each cut. */
    turnSeconds: burstTuning.orbitCutSeconds * 3,
    /** Metres the blades ride above the ground. */
    bladeHeight: 0.7,
    /** Seconds a storm slash shows, and the pool's size. */
    slashSeconds: 0.16,
    slashCount: 12,
};

const bladeCount = 3;
const flat = (color: string, isAdded = true) =>
    new MeshBasicMaterial({
        color,
        transparent: true,
        depthWrite: false,
        //  Added over the frame for light; the blades stay their own
        //  colour, which bright ground would wash to yellow.
        blending: isAdded ? AdditiveBlending : NormalBlending,
        toneMapped: false,
        side: DoubleSide,
    });
const puffAt = { x: 0, y: 0, z: 0 };

/** The combo burst's pictures for the local character. */
export function ComboBurstEffects() {
    const world = useWorld();
    const effects = useParticles();
    const parts = useMemo(
        () => ({
            ring: new RingGeometry(0.85, 1, 48),
            ringMaterial: flat(comboColors[1]),
            blade: new BoxGeometry(0.8, 0.07, 0.2),
            bladeMaterial: flat(comboColors[2], false),
            slash: new PlaneGeometry(1.6, 0.16),
            slashMaterials: Array.from({ length: burstLook.slashCount }, () =>
                flat(comboColors[3], false),
            ),
        }),
        [],
    );
    const ringRef = useRef<Mesh>(null);
    const orbitRef = useRef<Group>(null);
    const slashesRef = useRef<(Mesh | null)[]>([]);
    const slashAgesRef = useRef(
        Array.from({ length: burstLook.slashCount }, () => 99),
    );
    const nextSlashRef = useRef(0);
    const seenRef = useRef({ count: -1, ringAge: 99, isRingDue: false });

    useEvent(SkillStruckEvent, ({ record }) => {
        if (record.skill !== SkillName.ComboBurst || record.level !== 3) return;
        const index = nextSlashRef.current;
        nextSlashRef.current = (index + 1) % burstLook.slashCount;
        const slash = slashesRef.current[index];
        if (!slash) return;
        slash.position.set(record.x, record.y + 0.7, record.z);
        //  Each crosses at its own angle, so five read as a flurry.
        slash.rotation.set(0, 0, ((index * 67) % 180) * (Math.PI / 180));
        slashAgesRef.current[index] = 0;
    });

    useFrame((_, deltaSeconds) => {
        const character = readLocalCharacter(world);
        const burst = character && readTrait(character, ComboBurstTrait);
        const at = character?.get(TransformTrait)?.position;
        const seen = seenRef.current;
        const ring = ringRef.current;
        const orbit = orbitRef.current;
        if (!burst || !at || !ring || !orbit) return;
        if (seen.count < 0) seen.count = burst.count;
        if (burst.count !== seen.count) {
            seen.count = burst.count;
            seen.isRingDue = burst.level === 1;
        }
        //  The ring leaves at the slam, after the plunge's build-up.
        if (seen.isRingDue && burst.strikes > 0) {
            seen.isRingDue = false;
            seen.ringAge = 0;
            ring.position.set(at.x, at.y + 0.06, at.z);
            puffAt.x = at.x;
            puffAt.y = at.y + 0.05;
            puffAt.z = at.z;
            effects.spawn(particles.dustPuff, { at: puffAt });
        }
        //  The ring sweeps out to the shockwave's reach as it fades.
        seen.ringAge += deltaSeconds;
        const ringShare = seen.ringAge / burstLook.ringSeconds;
        ring.visible = ringShare < 1;
        if (ring.visible) {
            const radius = burstTuning.shockRadius * Math.sqrt(ringShare);
            ring.scale.setScalar(Math.max(0.01, radius));
            parts.ringMaterial.opacity = 1 - ringShare;
        }
        //  The blades follow the body round its circle.
        orbit.visible = burst.act === BurstAct.Orbit;
        if (orbit.visible) {
            orbit.position.set(at.x, at.y + burstLook.bladeHeight, at.z);
            orbit.rotation.y =
                (-2 * Math.PI * burst.seconds) / burstLook.turnSeconds;
            //  They fade in their last half second.
            parts.bladeMaterial.opacity = Math.min(
                1,
                (burstTuning.orbitSeconds - burst.seconds) * 2,
            );
        }
        for (let index = 0; index < burstLook.slashCount; index += 1) {
            const slash = slashesRef.current[index];
            if (!slash) continue;
            slashAgesRef.current[index] += deltaSeconds;
            const share = slashAgesRef.current[index] / burstLook.slashSeconds;
            slash.visible = share < 1;
            parts.slashMaterials[index].opacity = 1 - share;
            slash.scale.x = 0.6 + 0.4 * Math.min(1, share * 3);
        }
    });

    return (
        <>
            <mesh
                ref={ringRef}
                geometry={parts.ring}
                material={parts.ringMaterial}
                rotation-x={-Math.PI / 2}
                visible={false}
                renderOrder={10}
            />
            <group ref={orbitRef} visible={false}>
                {Array.from({ length: bladeCount }, (_, index) => {
                    const angle = (index * 2 * Math.PI) / bladeCount;
                    return (
                        <mesh
                            key={index}
                            geometry={parts.blade}
                            material={parts.bladeMaterial}
                            position={[
                                Math.cos(angle) * burstTuning.orbitRadius,
                                0,
                                Math.sin(angle) * burstTuning.orbitRadius,
                            ]}
                            //  Each blade lies along the circle, edge first.
                            rotation-y={-angle + Math.PI / 2}
                            renderOrder={10}
                        />
                    );
                })}
            </group>
            {parts.slashMaterials.map((material, index) => (
                <mesh
                    key={index}
                    ref={(mesh) => {
                        slashesRef.current[index] = mesh;
                    }}
                    geometry={parts.slash}
                    material={material}
                    visible={false}
                    renderOrder={10}
                />
            ))}
        </>
    );
}
