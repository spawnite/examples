import { useFrame } from "@react-three/fiber";
import {
    ModelView,
    TransformTrait,
    useCharacter,
    useEvent,
    useParticles,
    useTrait,
    useWorldRead,
    type EntityViewProps,
    type ParticleSpawner,
} from "@spawnite/engine";
import { useRef, useState } from "react";
import type { Group } from "three";
import "../models";
import { coalPop } from "../effects/coalPop";
import {
    ChestAnsweredEvent,
    isChestOffered,
    LandmarkChestTrait,
} from "./chest";
import { ChestGlow } from "./ChestGlow";
import { readChestLidTurn } from "./chestLid";
import { chestMoment, stepChestOpening } from "./chestMoment";
import { tierCues } from "./payCues";

/** The lid's hinge along the rim's back edge, as `models/watchpost_kit.py`
 *  sets `chest_lid_foot` and `chest_hinge`: its height over the chest's
 *  foot and its metres behind the middle, the lock on the front facing +z
 *  once the engine stands the model turned half round. */
const lidHinge = { y: 0.54, z: -0.41 } as const;

/** Height of the hollow's floor over the chest's foot, its top as
 *  `build_chest` in `models/home_kit.py` lays it, with a centimetre over. */
const hollowFloor = 0.09;

/** What one burst of a particle effect takes. */
type ParticleBurst = Parameters<ParticleSpawner["spawn"]>[1];

/** A landmark's chest: its hollow body and its lid, which swings open on
 *  its hinge once the chest is emptied for this player. Both models stand
 *  from the first draw, so opening swaps nothing and nothing loads. The
 *  opener's own answer plays the moment `chestMoment.ts` times: the lid
 *  rattles on its latch, swings, and as it clears the rim the embers burst
 *  and the hollow glows, then dies away. */
export function LandmarkChestView({ entity }: EntityViewProps) {
    const character = useCharacter();
    const site = useTrait(entity, LandmarkChestTrait)?.site ?? "";
    const isEmptied = useWorldRead(
        (world) => !!character && !isChestOffered(world, character, site),
    );
    const lidRef = useRef<Group>(null);
    //  A chest already emptied when it first draws stands open at once.
    const shareRef = useRef<number | null>(null);
    shareRef.current ??= isEmptied ? 1 : 0;
    //  `performance.now()` of the opener's answer, which the lid's rattle,
    //  the burst and the glow count from; null where this page heard none.
    const [answeredAt, setAnsweredAt] = useState<number | null>(null);
    //  The burst the answer owes, thrown on the frame the lid clears the
    //  rim, on the same clock as the lid.
    const spillRef = useRef<ParticleBurst | null>(null);
    //  The turn last written, so a lid at rest writes nothing.
    const writtenRef = useRef<number | null>(null);
    const particles = useParticles();
    useFrame((_, delta) => {
        const since =
            answeredAt === null ? null : performance.now() - answeredAt;
        if (
            spillRef.current &&
            since !== null &&
            since >= chestMoment.spillAtMs
        ) {
            particles.spawn(coalPop, spillRef.current);
            spillRef.current = null;
        }
        const hinge = lidRef.current;
        if (!hinge || shareRef.current === null) return;
        const step = stepChestOpening(
            shareRef.current,
            isEmptied,
            since,
            delta,
        );
        shareRef.current = step.share;
        if (step.turn === writtenRef.current) return;
        writtenRef.current = step.turn;
        hinge.rotation.x = -step.turn;
    });
    useEvent(ChestAnsweredEvent, ({ entity: opened, record }) => {
        if (opened !== entity || !record.tier || record.refusal) return;
        const at = entity.get(TransformTrait)?.position;
        if (!at) return;
        spillRef.current = {
            at: { x: at.x, y: at.y + 0.65, z: at.z },
            direction: { x: 0, y: 1, z: 0 },
            ...tierCues[record.tier].burst,
        };
        setAnsweredAt(performance.now());
    });
    return (
        <>
            <ModelView name="landmark-chest-body" entity={entity} />
            <group
                ref={lidRef}
                position={[0, lidHinge.y, lidHinge.z]}
                rotation-x={-readChestLidTurn(shareRef.current)}
            >
                <group position={[0, -lidHinge.y, -lidHinge.z]}>
                    <ModelView
                        name="landmark-chest-lid"
                        pivot="origin"
                        static={false}
                    />
                </group>
            </group>
            {answeredAt !== null && (
                <ChestGlow
                    answeredAt={answeredAt}
                    floor={hollowFloor}
                    onEnd={() => setAnsweredAt(null)}
                />
            )}
        </>
    );
}
