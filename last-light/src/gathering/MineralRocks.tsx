import { memo, useMemo, useRef } from "react";
import { Quaternion } from "three";
import {
    InstancedModel,
    useWorldRead,
    type InstancePlacement,
    type World,
} from "@spawnite/engine";
import {
    oreRockBrokenKind,
    oreRockBrokenModel,
    oreRockKind,
    oreRockModel,
} from "../content/ore-rock";
import {
    sulfurRockBrokenKind,
    sulfurRockBrokenModel,
    sulfurRockKind,
    sulfurRockModel,
} from "../content/sulfur-rock";
import { rockRubbleModel } from "../content/rock-rubble";
import { pieceReach } from "../landmarks/yardReach";
import { nodeHealth } from "./kinds";
import { readRockPose, type MineralRock, type RockPlace } from "./rockPoses";
import { readMinedRocks } from "./nodes";
//  The rocks' models, registered with each family's material.
import "../models";

//  The ore and sulfur rocks as a page draws them: each site's rock in the
//  stage the room holds it, from the node's health where the room sent its
//  entity and from the ledger of spent rocks past it, so a page that never
//  saw a strike or a dawn draws the rock as it stands. Every rock of one
//  model and role in one instanced draw from the load, culled from the
//  camera, so a walk never changes the sun's static set; only a strike or
//  a dawn draws a batch again. A rock part mined past the room's interest
//  radius, where the page holds no entity for it, draws whole until the
//  page comes near: the page draws no player there for it to hide.

/** A site a rock stands at: its id and its poses. */
export interface RockSite {
    id: string;
    rock: MineralRock;
    /** Whether a home's land keeps it whole, as cover, whatever its node
     *  holds. */
    isCover?: boolean;
}

/** Metres from the camera within which a spent rock's rubble draws: 0.12 m
 *  over the ground, a few pixels at 1080p there. An estimate. */
export const rubbleReach = 100;

/** Each batch the rocks draw in: a standing rock's with the props it
 *  spreads, and the one rubble every spent rock leaves, ore or sulfur. */
const batches = [
    { model: oreRockModel, kind: oreRockKind },
    { model: oreRockBrokenModel, kind: oreRockBrokenKind },
    { model: sulfurRockModel, kind: sulfurRockKind },
    { model: sulfurRockBrokenModel, kind: sulfurRockBrokenKind },
    { model: rockRubbleModel },
] as const;

type Batch = (typeof batches)[number];

const noRocks: InstancePlacement[] = [];

/** Every rock of `sites` in its stage: the health of each whose node the
 *  page holds in `healths`, and for the rest spent where the ledger lists
 *  it, else whole; whole where it stands as cover.
 *  ponytail: a rock part-mined past the room's interest radius draws
 *  whole until the page comes within it, since the ledger lists spent
 *  rocks alone; listing half and last rocks there would lift it. */
export function MineralRocks({
    sites,
    healths,
}: {
    sites: readonly RockSite[];
    healths: ReadonlyMap<string, number>;
}) {
    const mined = useWorldRead(listMinedRocks);
    const placed = useMemo(() => {
        const spent = new Set(mined);
        const lists = new Map<string, InstancePlacement[]>(
            batches.map(({ model }) => [model, []]),
        );
        for (const site of sites) {
            const health = site.isCover
                ? nodeHealth
                : (healths.get(site.id) ??
                  (spent.has(site.id) ? 0 : nodeHealth));
            if (health === 0) {
                lists
                    .get(rockRubbleModel)
                    ?.push(readRockCopy(site.rock.rubble));
                continue;
            }
            const pose = readRockPose(site.rock, health);
            lists.get(pose.model)?.push(readRockCopy(pose));
        }
        return lists;
    }, [sites, healths, mined]);
    const kept = useKeptLists(placed);
    return (
        <>
            {batches.map((batch) => (
                <RockBatch
                    key={batch.model}
                    batch={batch}
                    instances={kept.get(batch.model) ?? noRocks}
                />
            ))}
        </>
    );
}

/** The spent rocks' sites, sorted: a copy, so the read answers no record
 *  the world keeps, and an order a swap in the ledger leaves alone. */
function listMinedRocks(world: World): string[] {
    return [...readMinedRocks(world)].sort();
}

/** One batch's copies in one instanced draw, drawn again only as its
 *  places change. A standing rock hides a crouching character and gives
 *  its resource away, so it draws to the reach a yard's pieces that hide
 *  one draw to (`pieceReach`); its rubble hides nobody. Its solid is its
 *  node's own, which the room stands in the same pose. */
const RockBatch = memo(function RockBatch({
    batch,
    instances,
}: {
    batch: Batch;
    instances: InstancePlacement[];
}) {
    if ("kind" in batch)
        return (
            <InstancedModel
                {...batch.kind}
                instances={instances}
                collider={false}
                cullDistance={pieceReach}
            />
        );
    return (
        <InstancedModel
            model={batch.model}
            instances={instances}
            collider={false}
            cullDistance={rubbleReach}
            decoration
        />
    );
});

/** Each batch's list in `placed`, or the one last handed back for it
 *  where every copy is the same, so a render with the same rocks draws no
 *  batch again. */
function useKeptLists(placed: ReadonlyMap<string, InstancePlacement[]>) {
    const keptRef = useRef(new Map<string, InstancePlacement[]>());
    for (const [key, list] of placed) {
        const last = keptRef.current.get(key);
        if (!last || !isSameCopies(last, list)) keptRef.current.set(key, list);
    }
    return keptRef.current;
}

/** Each pose's copy, made once: a rock whose stage stands hands its
 *  batch the same copy, which the next list compares by identity. */
const rockCopies = new WeakMap<RockPlace, InstancePlacement>();

function readRockCopy(pose: RockPlace) {
    let copy = rockCopies.get(pose);
    if (!copy) {
        copy = {
            position: [...pose.position],
            rotation: new Quaternion(...pose.rotation),
            scale: [...pose.scale],
        };
        rockCopies.set(pose, copy);
    }
    return copy;
}

function isSameCopies(a: InstancePlacement[], b: InstancePlacement[]) {
    if (a.length !== b.length) return false;
    for (let index = 0; index < a.length; index++) {
        if (a[index] === b[index]) continue;
        const [x, y, z] = a[index].position;
        const [u, v, w] = b[index].position;
        if (x !== u || y !== v || z !== w) return false;
        if (a[index].scale?.toString() !== b[index].scale?.toString())
            return false;
        const p = a[index].rotation as Quaternion;
        const q = b[index].rotation as Quaternion;
        if (!p.equals(q)) return false;
    }
    return true;
}
