import { useFrame } from "@react-three/fiber";
import meleePuff from "@spawnite/assets/particles/melee-puff.json";
import { fall2 } from "@spawnite/assets/sounds";
import { createSeededRandom, useParticles } from "@spawnite/engine";
import { useMemo, useRef, useState } from "react";
import { Vector3, type Group } from "three";
import { shapeFence, useOneShots } from "../kits/diorama-village";
import { KitMesh, KitStillContext } from "../kits/diorama-village/kitMesh";

//  A run of fence that stands, then tips over and sinks as what it shut
//  opens: a locked plot's broken fence.

/** The fields a fence is drawn from. */
export type FenceFields = Parameters<typeof shapeFence>[0]["fields"];

/** One run of a fence, from its parent's origin: where it starts and
 *  ends, the side it tips toward as it falls, and its own fields where
 *  they differ from the fence's, such as a gate's. */
export interface FenceRun {
    from: readonly [number, number];
    to: readonly [number, number];
    /** A point on the side the run falls toward. */
    toward: readonly [number, number];
    fields?: FenceFields;
}

/** The beats of the fence's fall, in seconds from the opening. */
const fallBeats = { staggerSeconds: 0.07, tipSeconds: 0.3, sinkSeconds: 0.5 };
const puffRadius = meleePuff.object.ps.shape.radius;
const scratch = new Vector3();

/** What `FallingFence` takes: its runs, the fields they share, and
 *  whether it is down. */
export interface FallingFenceProps {
    runs: readonly FenceRun[];
    fields: FenceFields;
    isDown: boolean;
}

/** The fence's runs, leaning a little, standing until `isDown`, then
 *  tipping over one after another with a puff and a thud and sinking
 *  away. A fence down as it mounts shows nothing. */
export function FallingFence({ runs, fields, isDown }: FallingFenceProps) {
    const [wasDown] = useState(isDown);
    const particles = useParticles();
    const [play, sounds] = useOneShots();
    const runsRef = useRef<Group>(null);
    const clockRef = useRef<number | null>(null);
    const landedRef = useRef(new Set<number>());
    const laid = useMemo(
        () =>
            runs.map(({ from, to, toward, fields: own }, index) => {
                const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
                const yaw = Math.atan2(-(to[1] - from[1]), to[0] - from[0]);
                //  Local +z, which a run tips toward to fall to `toward`.
                const middle = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
                const outward =
                    Math.sin(yaw) * (toward[0] - middle[0]) +
                        Math.cos(yaw) * (toward[1] - middle[1]) >
                    0
                        ? 1
                        : -1;
                const random = createSeededRandom(index * 13 + 5);
                return {
                    from,
                    yaw,
                    outward,
                    lean: (random() - 0.5) * 0.24,
                    parts: shapeFence({
                        fields: own ?? fields,
                        seed: index * 977 + 31,
                        placement: { length, rise: 0 },
                        readGroundHeight: () => 0,
                    }),
                };
            }),
        [runs, fields],
    );

    useFrame((_state, deltaSeconds) => {
        const group = runsRef.current;
        if (!group || !isDown || wasDown) return;
        const seconds = (clockRef.current ?? 0) + deltaSeconds;
        clockRef.current = seconds;
        group.children.forEach((child, index) => {
            const run = laid[index];
            const age = seconds - index * fallBeats.staggerSeconds;
            if (!run || age < 0) return;
            const tip = Math.min(age / fallBeats.tipSeconds, 1);
            //  Eased in, so it falls faster as it goes, as a post does.
            child.rotation.x =
                run.lean + run.outward * (Math.PI / 2 - run.lean) * tip * tip;
            if (tip >= 1 && !landedRef.current.has(index)) {
                landedRef.current.add(index);
                group.getWorldPosition(scratch);
                particles.spawn(meleePuff, {
                    at: {
                        x: scratch.x + run.from[0],
                        y: scratch.y + 0.1,
                        z: scratch.z + run.from[1],
                    },
                    color: "#a08a6a",
                    count: 10,
                    scale: 0.6 / puffRadius,
                });
                if (index % 3 === 0) play(fall2);
            }
            const sink = Math.max(0, age - fallBeats.tipSeconds);
            child.position.y = -0.5 * Math.min(sink / fallBeats.sinkSeconds, 1);
            child.visible = sink < fallBeats.sinkSeconds;
        });
    });

    if (wasDown) return null;
    return (
        <>
            <KitStillContext value={false}>
                <group ref={runsRef}>
                    {laid.map(({ from, yaw, lean, parts }) => (
                        <group
                            key={`${from.join()} ${yaw}`}
                            position={[from[0], 0, from[1]]}
                            rotation={[lean, yaw, 0, "YXZ"]}
                        >
                            {parts.map(({ texture, geometry }) => (
                                <KitMesh
                                    key={texture.name}
                                    texture={texture}
                                    geometry={geometry}
                                />
                            ))}
                        </group>
                    ))}
                </group>
            </KitStillContext>
            {sounds}
        </>
    );
}
