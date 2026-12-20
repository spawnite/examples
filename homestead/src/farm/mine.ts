import {
    ControlledTrait,
    defineTrait,
    readEvents,
    setTrait,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import { GatherableDepletedEvent } from "../kits/diorama-village";
import { mineSeams } from "../maps/minePlaces";
import { FarmMap, FarmMapTrait } from "./maps";
import { driftBridge, gallerySpots } from "../maps/mineInsidePlaces";
import {
    findNodeRoom,
    findNodeSpot,
    isSeamSpot,
    listStandingCells,
} from "./mineInside";
import { MineDoor, MineRoom } from "./mineRooms";
import { JobGivenEvent, VillagerJob, VillagerJobTrait } from "./jobs";
import { readPlaceKey } from "./villagePatches";
import { isMouthOpen } from "./mineDoors";

/** Each mouth seam's name by the place `minePlaces.ts` stands it at. */
const mouthSeamNames = new Map(
    mineSeams.flatMap(({ position: [x, , z], id }) =>
        id ? [[readPlaceKey(x, z), id] as const] : [],
    ),
);

//  ponytail: a mouth seam is told by its place in `minePlaces.ts` on the
//  mine, which names each, so a layout that moves one moves its row and
//  keeps its name; a trait on the seam would need the kit's `Gatherable`
//  to take one.
/** The name of the cave mouth's seam `gatherable` is, `west`, `main` or
 *  `ledge`, or null for any other gatherable, a copper seam inside or
 *  one on another map among them. */
export function readMouthSeamName(world: World, gatherable: Entity) {
    if (world.get(FarmMapTrait)?.map !== FarmMap.Mine) return null;
    const at = gatherable.get(TransformTrait)?.position;
    return (at && mouthSeamNames.get(readPlaceKey(at.x, at.z))) ?? null;
}

//  The mine's chapter reads each step from a milestone the save writes as
//  the player does the thing, never from a seam's state, which regrows.

/** On the world: whether the player has spent a cave mouth's seam, the
 *  mine's chapter's first pip. The player's, so the land save keeps it
 *  beside the maps. */
export const MineMilestoneTrait = defineTrait("mineMilestone", {
    isMouthSeamMined: false,
    /** The spot id of the first seam the player spent in each room of
     *  the inside, which each room's pip reads. */
    firstSeams: (): Partial<Record<MineRoom, string>> => ({}),
    /** Whether the player has stood on the drift's far shore, across its
     *  bridge, which the chapter's fourth pip reads. */
    isDriftCrossed: false,
    /** Whether the player has cut the gallery's vein out, which the
     *  chapter's sixth pip reads. */
    isVeinCut: false,
    /** Whether the player has hired Isla as the miner, which the
     *  chapter's fifth pip reads, kept once given. */
    isMinerHired: false,
});

/** Whether the player has spent a cave mouth's seam on `world`. */
export const isMouthSeamMined = (world: World) =>
    world.get(MineMilestoneTrait)?.isMouthSeamMined ?? false;

/** Whether the player has opened the workings and spent a seam there,
 *  the chapter's second pip: the main door's last stage and the first
 *  seam. */
export const isWorkingsMined = (world: World) =>
    isMouthOpen(world, MineDoor.Main) &&
    !!world.get(MineMilestoneTrait)?.firstSeams[MineRoom.Workings];

/** Whether the player has opened the drift and crossed its bridge, the
 *  chapter's fourth pip. */
export const isDriftCrossed = (world: World) =>
    isMouthOpen(world, MineDoor.West) &&
    !!world.get(MineMilestoneTrait)?.isDriftCrossed;

/** Whether the player has opened the gallery and cut its vein out, the
 *  chapter's sixth pip. */
export const isVeinCut = (world: World) =>
    isMouthOpen(world, MineDoor.Ledge) &&
    !!world.get(MineMilestoneTrait)?.isVeinCut;

/** Whether the player has hired Isla as the miner, the chapter's fifth
 *  pip. */
export const isMinerHired = (world: World) =>
    world.get(MineMilestoneTrait)?.isMinerHired ?? false;

/** Marks the fifth pip's milestone at the handshake that gives Isla her
 *  job. */
export function markMinerHired(step: AuthoritativeStep) {
    for (const { entity } of readEvents(step, JobGivenEvent)) {
        if (
            entity?.get(VillagerJobTrait)?.job !== VillagerJob.Mine ||
            isMinerHired(step.world)
        )
            continue;
        setTrait(step, step.world, MineMilestoneTrait, { isMinerHired: true });
    }
}

/** Marks the milestones at the player's last swing on a seam: the first
 *  cave mouth's seam, the first seam in each room of the inside, and the
 *  first vein cut out. A boulder's stone counts for none, and a
 *  villager's swing never counts as the player's. */
export function markMouthSeams(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(
        step,
        GatherableDepletedEvent,
    )) {
        if (!entity || !record.by?.has(ControlledTrait)) continue;
        const milestone = step.world.get(MineMilestoneTrait);
        if (!milestone) return;
        if (
            !milestone.isMouthSeamMined &&
            readMouthSeamName(step.world, entity) !== null
        )
            setTrait(step, step.world, MineMilestoneTrait, {
                isMouthSeamMined: true,
            });
        const spot = findNodeSpot(step.world, entity);
        if (spot === gallerySpots.vein.id && !milestone.isVeinCut)
            setTrait(step, step.world, MineMilestoneTrait, {
                isVeinCut: true,
            });
        const room = spot && findNodeRoom(spot);
        if (!spot || !room || milestone.firstSeams[room]) continue;
        if (!isSeamSpot(spot)) continue;
        setTrait(step, step.world, MineMilestoneTrait, {
            firstSeams: { ...milestone.firstSeams, [room]: spot },
        });
    }
}

/** Marks the fourth pip's milestone the first step the player's
 *  character stands on the drift's far shore, across its bridge. */
export function markDriftCrossed(step: AuthoritativeStep) {
    const milestone = step.world.get(MineMilestoneTrait);
    if (!milestone || milestone.isDriftCrossed) return;
    const isAcross = listStandingCells(step.world).some(
        ({ room, row }) => room === MineRoom.Drift && row <= driftBridge.farRow,
    );
    if (isAcross)
        setTrait(step, step.world, MineMilestoneTrait, {
            isDriftCrossed: true,
        });
}
