import type { Position } from "@spawnite/engine";
import {
    DebrisKind,
    GatherableKind,
    type DebrisYield,
    type GatherableDrop,
    type GatherableLookProps,
    type GatherableRules,
    type GatherableTreeProps,
    type YieldGatherableRules,
} from "../kits/diorama-village";
import { FarmItem } from "./items";

//  The farm's trees and boulders, its rules and not the kit's. Stardew
//  Valley's tree takes ten swings of the starting axe and its boulder
//  several of a pickaxe; Dinkum's tree a handful. A source here is a few
//  presses, as the farm's other work is one, and a round of the stand
//  pays about the bakery's 4 wood and 5 stone: three trees give 3 to 6
//  wood and two boulders 4 to 6 stone. Stardew regrows a felled tree over
//  in-game days and Hay Day a tree's fruit over hours; a session here is
//  minutes long, so a stump is a sapling in 90 s and a tree again in 90
//  more, and rubble a boulder in two minutes, between a few harvests.

//  Stardew Valley's felled tree sometimes drops its seed. A fell here
//  drops one half the time, so the woodlot (woodlot.ts) mostly replants
//  itself, and the stall sells the rest.
/** The chance a felled tree, a border oak or a woodlot one, drops a tree
 *  seed beside its wood. */
export const treeSeedDrop: GatherableDrop = {
    item: FarmItem.TreeSeed,
    chance: 0.5,
};

//  Homestead is played alone, so its trees hide nobody: a crown opens
//  round a chop behind it. The kit's pale notch read as a band wrapped
//  round the trunk, so a swing shows its shake and chips alone.
/** How every tree a player chops on Homestead looks: a stand's oak and a
 *  woodlot's. */
export const homesteadTreeLook: Required<GatherableTreeProps> = {
    seeThrough: true,
    notch: false,
};

/** What a swing takes from each kind, what its last gives, and its
 *  seconds back. */
export const farmGatherables: Record<GatherableKind, YieldGatherableRules> = {
    [GatherableKind.Tree]: {
        hits: 4,
        gives: { item: FarmItem.Wood, min: 1, max: 2 },
        depletedSeconds: 90,
        regrowSeconds: 90,
        drop: treeSeedDrop,
    },
    [GatherableKind.Boulder]: {
        hits: 3,
        gives: { item: FarmItem.Stone, min: 2, max: 3 },
        depletedSeconds: 60,
        regrowSeconds: 60,
    },
};

//  Stardew Valley's copper node gives one to three ore and Forager's ore
//  rock one to three. A seam here is a boulder's few presses more, a
//  scarcer good back a minute later than a boulder: a round of the
//  mine's three seams gives 6 to 9 ore, and the forge's three tools take
//  32.
/** What a swing takes from a seam of the mine's ore, what its last gives,
 *  and its seconds back. Ore goes to the smith's forge alone. */
export const seamRules: YieldGatherableRules = {
    hits: 4,
    gives: { item: FarmItem.CopperOre, min: 2, max: 3 },
    depletedSeconds: 90,
    regrowSeconds: 90,
};

//  Stardew's stone gives one or two stones, and its stump wood. A piece
//  of debris clears once and never comes back.
/** What clearing each kind of the meadow's debris gives. */
export const debrisYields: Partial<Record<DebrisKind, DebrisYield>> = {
    [DebrisKind.Rock]: { item: FarmItem.Stone, min: 1, max: 2 },
    [DebrisKind.Stump]: { item: FarmItem.Wood, min: 1, max: 2 },
};

/** One tree or boulder of a stand: its look, as the kit's gatherable
 *  draws it, such as a boulder of ore, a seam, or a piece set into a
 *  cave's wall, its foot and its seed. */
export type GatherableSpot = GatherableLookProps & GatherableSpotPlace;

/** Where a stand's spot stands, and what it swings by. */
interface GatherableSpotPlace {
    position: Position;
    seed: number;
    /** The name the save keeps it by in place of its place, so a seam a
     *  later layout moves keeps its swings and regrowth: a mine mouth's
     *  and each node's of the mine's inside.
     *  @defaultValue its place */
    id?: string;
    /** Its own swings, yield and seconds, over its kind's.
     *  @defaultValue a seam's, or its kind's */
    rules?: GatherableRules;
    /** The good its prompt pictures, for a source whose reward is rolled.
     *  @defaultValue its yield's item */
    promptItem?: FarmItem;
}

/** The good `spot`'s prompt pictures: its own, or its yield's, or none
 *  for a rolled source that names none. */
export function readSpotPromptItem(spot: GatherableSpot) {
    const rules = readSpotRules(spot);
    return spot.promptItem ?? (rules.rolled ? null : rules.gives.item);
}

/** The rules of an oak that pays a sure 2 wood, the farm's otherwise:
 *  the glade's, so the two oaks it asks for always pay the bench's sword,
 *  and the village's, so its three pay the farmhand house's 6. */
export const sureOakRules: YieldGatherableRules = {
    ...farmGatherables[GatherableKind.Tree],
    gives: { item: FarmItem.Wood, min: 2, max: 2 },
};

/** The rules `spot` swings by: its own, a seam's, or its kind's. */
export const readSpotRules = (spot: GatherableSpot) =>
    spot.rules ?? (spot.seam ? seamRules : farmGatherables[spot.kind]);

/** The stand in its clearing of forest floor at the map's north-east
 *  corner, north-east of the farmhouse: three oaks and two
 *  boulders in one row, apart enough that one prompt shows at a time.
 *  From the camera, which looks north, a crown hides only what stands
 *  north of it, so the row hides none of its own, and the farm lies
 *  before the camera rather than the border forest. */
export const gatherableSpots: readonly GatherableSpot[] = [
    { kind: GatherableKind.Tree, position: [8, 1, -14.8], seed: 41 },
    { kind: GatherableKind.Boulder, position: [9.9, 1, -14], seed: 53 },
    { kind: GatherableKind.Tree, position: [11.8, 1, -14.8], seed: 43 },
    { kind: GatherableKind.Boulder, position: [13.7, 1, -14], seed: 59 },
    { kind: GatherableKind.Tree, position: [15.6, 1, -14.8], seed: 47 },
];
