import {
    createSeededRandom,
    useTrait,
    type Entity,
    type PixelTexture,
} from "@spawnite/engine";
import { use, useMemo } from "react";
import type { BufferGeometry } from "three";
import { addBeam } from "./beams";
import { KitMesh, KitStillContext } from "./kitMesh";
import { createMeshBuilder } from "./meshes";
import { drawBetween } from "./palette";
import { StruckShake, StruckTrait } from "./struck";

/** One texture's faces, as a builder gives them. */
interface Part {
    texture: PixelTexture;
    geometry: BufferGeometry;
}

//  Hades' and Hyper Light Drifter's crates burst into a few boards that
//  lie where they fell. A broken prop is its staves strewn round its
//  foot, flat and askew, the boards of its own wood.
/** What `shapeSplinters` takes: its seed, the metres round the foot it
 *  strews within, how many boards, and their shortest and longest. */
export interface SplinterOptions {
    seed: number;
    reach: number;
    count?: number;
    length?: readonly [shortest: number, longest: number];
}

/** A broken crate's or barrel's boards: `count` staves 0.12 m wide
 *  strewn within `reach` of its foot, flat or propped on each other. */
export function shapeSplinters(
    texture: PixelTexture,
    {
        seed,
        reach,
        count = 7,
        length: [shortest, longest] = [0.4, 0.8],
    }: SplinterOptions,
) {
    const random = createSeededRandom(seed ^ 0x5911);
    const builder = createMeshBuilder();
    for (let board = 0; board < count; board += 1) {
        const angle = random() * Math.PI * 2;
        const out = drawBetween(random, 0, reach);
        const x = Math.cos(angle) * out;
        const z = Math.sin(angle) * out;
        const yaw = random() * Math.PI;
        const length = drawBetween(random, shortest, longest);
        const lift = board % 3 === 0 ? drawBetween(random, 0.08, 0.22) : 0;
        addBeam(builder, texture, {
            from: [
                x - (Math.cos(yaw) * length) / 2,
                0.03,
                z - (Math.sin(yaw) * length) / 2,
            ],
            to: [
                x + (Math.cos(yaw) * length) / 2,
                0.03 + lift,
                z + (Math.sin(yaw) * length) / 2,
            ],
            width: 0.12,
            height: 0.04,
        });
    }
    return builder.build();
}

/** What `Splinters` takes: the texture its boards take. */
export interface SplintersProps extends SplinterOptions {
    texture: PixelTexture;
}

/** A broken thing's boards strewn round its foot. */
export function Splinters({
    texture,
    seed,
    reach,
    count,
    length,
}: SplintersProps) {
    const parts = useMemo(
        () => shapeSplinters(texture, { seed, reach, count, length }),
        [texture, seed, reach, count, length],
    );
    return parts.map(({ texture: board, geometry }) => (
        <KitMesh key={board.name} texture={board} geometry={geometry} />
    ));
}

/** What `BreakableParts` takes. */
export interface BreakablePartsProps {
    entity: Entity;
    parts: readonly Part[];
    /** What it leaves once broken. */
    broken: () => readonly Part[];
}

/** A prop that shakes at each blow and lies as its splinters once its
 *  `StruckTrait` says it broke; its collider stays, as every struck
 *  prop's does. */
export function BreakableParts({ entity, parts, broken }: BreakablePartsProps) {
    const struck = useTrait(entity, StruckTrait);
    const isBroken = struck?.isBroken ?? false;
    //  Its boards cast live, as they lie only until they settle.
    const isStill = use(KitStillContext) && !isBroken;
    //  Settled, its boards are the flat mark the rules laid.
    const isGone = struck?.isSettled ?? false;
    const shown = useMemo(
        () => (isGone ? [] : isBroken ? broken() : parts),
        [isGone, isBroken, broken, parts],
    );
    return (
        <KitStillContext value={isStill}>
            <StruckShake entity={entity} leanRadians={0.06}>
                {shown.map(({ texture, geometry }) => (
                    <KitMesh
                        key={`${isBroken} ${texture.name}`}
                        texture={texture}
                        geometry={geometry}
                    />
                ))}
            </StruckShake>
        </KitStillContext>
    );
}
