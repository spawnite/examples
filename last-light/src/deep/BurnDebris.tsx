import { useFrame, useThree } from "@react-three/fiber";
import { memo, useRef, useState } from "react";
import { Color } from "three";
import {
    CullFadeMode,
    InstancedModel,
    useInspect,
    type InstancePlacement,
} from "@spawnite/engine";
import { deadWoodTint } from "./burn";
import {
    Debris,
    measureTileDistance,
    type DebrisPiece,
    type GroundHeightReader,
    type TileBounds,
} from "./burnScatter";

//  The Deep's burnt debris as the page draws it: charred limbs and forked
//  branches from the dead wood's own models, and sooted stones from the
//  small rocks, a draw a kind. A player walks through them, so none
//  collides, and a path's clearing parts them as it parts the grass. None
//  can hide a player: a limb lies along the ground, on a bank too, so each
//  set is decoration and shrinks away past `debrisReach` as low clutter
//  does, where a limb is a few pixels. None casts the sun's shadow, so the
//  draws stay in the floor's budget: the char pool beside each limb seats
//  it, and a branch and a stone lie too low for a shadow to read.

/** Each kind's model, as the stand's dead wood and floor stones draw it. */
const debrisModels: Readonly<Record<Debris, string>> = {
    [Debris.Limb]: "assets/forest/log-fallen.glb",
    //  The deadfall's far model: a branch on the floor is a few hundred
    //  pixels at most, and the near one's 3,168 triangles cost 238,000 in
    //  band 2's view (counted 2026-11-12).
    [Debris.Branch]: "assets/forest/deadfall-a-far.glb",
    [Debris.Stone]: "assets/forest/rocks-small.glb",
};

/** The stones' soot over their granite, as the burnt sheet's stones. */
const stoneTint = new Color(0.34, 0.32, 0.3);

/** Metres from the camera within which the debris draws, and over which
 *  it shrinks into its foot before it: a 1.2 m limb is about 10 px long
 *  at 1080p at 70 m (estimate). */
const debrisReach = 70;
const debrisShrink = 20;

/** Metres a piece sinks into the ash, so its foot never floats on a slope
 *  across its length. */
const sink = 0.04;

/** Each kind's length along its model's x at scale 1, from its own origin:
 *  the fallen log centred on it, the deadfall from its root end. A stone
 *  lies flat. */
const debrisSpans: Readonly<Record<Debris, readonly [number, number]>> = {
    [Debris.Limb]: [-1.4, 1.4],
    [Debris.Branch]: [0, 4.78],
    [Debris.Stone]: [0, 0],
};

/** How `piece` lies along the ground under it: the radians about its
 *  model's z that raise its +x end to the slope, and the ground's height
 *  at its lower end, where its lowest point stands, so neither end floats
 *  on a slope. */
export function readLengthTilt(
    piece: DebrisPiece,
    readHeight: GroundHeightReader,
) {
    const [from, to] = debrisSpans[piece.kind].map((end) => end * piece.scale);
    if (from === to) return { radians: 0, foot: readHeight(piece.x, piece.z) };
    //  Turning by the yaw about y takes the model's +x to (cos, 0, -sin).
    const along = (end: number): [number, number] => [
        piece.x + end * Math.cos(piece.yawRadians),
        piece.z - end * Math.sin(piece.yawRadians),
    ];
    const radians = Math.atan2(
        readHeight(...along(to)) - readHeight(...along(from)),
        to - from,
    );
    //  The copy tilts about its origin, so each end sits its length's rise
    //  above or below the ground there, as on a plane through it.
    const rise = Math.sin(radians);
    return {
        radians,
        foot: readHeight(piece.x, piece.z) + Math.min(from * rise, to * rise),
    };
}

/** `piece` as its kind's set draws it, laid along the ground
 *  `readHeight` reads. */
export function placeDebris(
    piece: DebrisPiece,
    readHeight: GroundHeightReader,
): InstancePlacement {
    const tilt = readLengthTilt(piece, readHeight);
    return {
        position: [piece.x, tilt.foot - sink, piece.z],
        rotation: [0, 0, tilt.radians],
        yawRadians: piece.yawRadians,
        scale: piece.scale,
        tint: piece.kind === Debris.Stone ? stoneTint : deadWoodTint,
    };
}

/** One tile's debris, placed and kept by kind, and its bounds. */
export interface DebrisTile extends TileBounds {
    key: string;
    byKind: Readonly<Record<Debris, InstancePlacement[]>>;
}

/** Metres from the camera to a tile's nearest point within which its sets
 *  mount, past the debris's reach so a piece is drawn before it grows in,
 *  and past which they come off again, farther so a camera on the line
 *  does not mount and drop a tile each step. */
const mountReach = debrisReach + 20;
const dropReach = debrisReach + 60;
/** Metres the camera moves before the tiles in reach are read again. */
const rereadAfter = 4;

/** What `<BurnDebris>` takes: the tiles laid so far. */
export interface BurnDebrisProps {
    tiles: readonly DebrisTile[];
}

//  ponytail: `<InstancedModel>` keeps no near-camera set, so the tiles
//  mount and drop by distance here, the same gap the pools' and glints'
//  near sets work around. An engine set that takes a
//  model and draws only what is near.
/** The Deep's debris, a set a kind for each laid tile near the camera, so
 *  a tile laid after the load mounts its own sets and redraws no other,
 *  and a tile far from the camera holds none. */
export function BurnDebris({ tiles }: BurnDebrisProps) {
    const camera = useThree((state) => state.camera);
    const [mounted, setMounted] = useState<ReadonlySet<string>>(
        () => new Set(),
    );
    const lastReadRef = useRef({ x: Infinity, z: Infinity, tiles });
    //  Tiles mounted in all, a drop and a return counted again: each
    //  mount builds its sets in the commit after it.
    const mountsRef = useRef(0);
    useInspect("burn debris", () => ({
        mounted: mounted.size,
        mounts: mountsRef.current,
    }));
    useFrame(() => {
        const at = camera.position;
        const read = lastReadRef.current;
        if (
            read.tiles === tiles &&
            Math.hypot(at.x - read.x, at.z - read.z) < rereadAfter
        )
            return;
        lastReadRef.current = { x: at.x, z: at.z, tiles };
        const next = new Set<string>();
        for (const tile of tiles) {
            const distance = measureTileDistance(tile, at);
            const isMounted = mounted.has(tile.key);
            if (distance < (isMounted ? dropReach : mountReach))
                next.add(tile.key);
        }
        const added = [...next].filter((key) => !mounted.has(key)).length;
        if (added === 0 && next.size === mounted.size) return;
        mountsRef.current += added;
        setMounted(next);
    });
    return (
        <>
            {tiles
                .filter((tile) => mounted.has(tile.key))
                .map((tile) => (
                    <DebrisSets key={tile.key} byKind={tile.byKind} />
                ))}
        </>
    );
}

/** One tile's debris, a draw a kind. */
const DebrisSets = memo(function DebrisSets({
    byKind,
}: Pick<DebrisTile, "byKind">) {
    return (
        <>
            {Object.values(Debris).map(
                (kind) =>
                    byKind[kind].length > 0 && (
                        <InstancedModel
                            key={kind}
                            model={debrisModels[kind]}
                            instances={byKind[kind]}
                            collider={false}
                            groundCover
                            decoration
                            cullDistance={debrisReach}
                            cullFadeWidth={debrisShrink}
                            cullFadeMode={CullFadeMode.Shrink}
                            castShadow={false}
                            static
                        />
                    ),
            )}
        </>
    );
});
