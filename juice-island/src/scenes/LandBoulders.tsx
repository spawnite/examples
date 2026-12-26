import {
    cylinder,
    Entity,
    type GroundSurface,
    GroundTrait,
    useLandscapeEntity,
    useTrait,
} from "@spawnite/engine";
import { useMemo } from "react";
import { landBoulderSink, listLandBoulders } from "../land/layout";
import models from "../models.json";
import { readFootHeight, readRockShape } from "../views/rocks";

//  Colliders under the expansion land's boulders, which the island draws
//  with no collider: a character stops at them as at the fences, and the
//  navmesh walls them off, so a route goes round. Each is as tall as the
//  rock it stands under, so nothing invisible stands over a low one.

/** A boulder's reach as a share of its metres across: the boulder models
 *  are domes about half a metre in radius. */
const reachShare = 0.5;

/** Each boulder's collider: its middle, its reach and its height over the
 *  ground under its middle. */
export function listLandColliders(ground: Pick<GroundSurface, "readHeightAt">) {
    return listLandBoulders().map(({ x, z, size }) => {
        const { model, heightShare } = readRockShape({ x, z, salt: 0 });
        const foot =
            readFootHeight(ground, { x, z, radius: size * 0.4 }) -
            landBoulderSink;
        const top = foot + models[model].bounds.max[1] * size * heightShare;
        const base = ground.readHeightAt({ x, z });
        return { x, z, base, radius: size * reachShare, height: top - base };
    });
}

export function LandBoulders() {
    const surface = useTrait(useLandscapeEntity(), GroundTrait)?.surface;
    const colliders = useMemo(
        () => (surface ? listLandColliders(surface) : []),
        [surface],
    );
    return colliders.map(({ x, z, base, radius, height }) => (
        <Entity
            //  By its place alone: the ground takes its level's shape as the
            //  scene mounts, and a key that held its height would stand each
            //  boulder twice, so every edit would start the match again.
            key={`${x},${z}`}
            position={[x, base + height / 2, z]}
            collider={{ shape: cylinder({ radius, height }) }}
        />
    ));
}
