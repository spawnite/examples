import type { Position } from "@spawnite/engine";
import { addItem, countItemSpace } from "@spawnite/engine/inventory";
import {
    addOrSetTrait,
    defineEvent,
    defineTrait,
    emitEvent,
    findWalletHolder,
    InteractedEvent,
    readEvents,
    readGameSecondsAfter,
    readSecondsUntil,
    spendCoins,
    WhenAbsent,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
import {
    FieldAct,
    GatherableKind,
    measureFieldAct,
    TreeGrowth,
    type GatherableState,
    type PlantedTreeRules,
} from "../kits/diorama-village";
import { villagePlaces } from "../maps/villagePlaces";
import { farmGatherables, treeSeedDrop } from "./gathering";
import { FarmItem } from "./items";
import { playFieldAct, refusePress } from "./plot";

//  The woodlot's rules, the farm's and not the kit's. Stardew Valley's
//  felled tree sometimes drops its seed and its saplings grow over days;
//  Animal Crossing sells a sapling and grows it over five days, a stage a
//  day; Hay Day's trees stand on fixed spots. A session here is minutes
//  long, so a seed is a tree in three minutes, as a border oak regrows in
//  three. A woodlot tree takes the border oak's swings and gives its wood,
//  so six spots pay 6 to 12 wood a round, about 4.5 more on average than
//  the border's three oaks: one more of the bakery's 4 wood. A fell drops
//  a seed half the time, so a round of the lot and the border pays back
//  about four of its six seeds, and the stall sells the rest.

/** The coins the stall's seed bin takes for one tree seed: a few carrots'
 *  worth, so a player with no tree is never stuck. */
export const treeSeedPrice = 8;

/** A woodlot tree: the border oak's swings, wood and drop, its stump's
 *  seconds before the spot stands empty, and its seconds per stage. */
export const woodlotTree: PlantedTreeRules = {
    hits: farmGatherables[GatherableKind.Tree].hits,
    gives: farmGatherables[GatherableKind.Tree].gives,
    drop: treeSeedDrop,
    depletedSeconds: 20,
    plant: {
        item: FarmItem.TreeSeed,
        growSeconds: {
            [TreeGrowth.Sprout]: 45,
            [TreeGrowth.Sapling]: 60,
            [TreeGrowth.Young]: 75,
        },
    },
};

/** Seconds until a woodlot spot in `state`, its stage grown
 *  `waitedSeconds`, stands a whole tree by its own timers: 0 for one
 *  whole, null for a spot with no tree growing. */
export function measureTreeLeftSeconds(
    state: GatherableState,
    waitedSeconds: number | null,
) {
    if (state === "whole") return 0;
    const stages = Object.values(TreeGrowth);
    const index = stages.findIndex((stage) => stage === state);
    if (index < 0) return null;
    let left = 0;
    stages.slice(index).forEach((stage, at) => {
        const seconds = woodlotTree.plant.growSeconds[stage];
        left +=
            at === 0 ? Math.max(0, seconds - (waitedSeconds ?? 0)) : seconds;
    });
    return left;
}

/** The woodlot's middle: on the village at the west forest's edge, its
 *  gate east onto the lane's west end. */
export const woodlotPosition: Position = villagePlaces.woodlot;

/** One spot of the woodlot: its place from the lot's middle and its
 *  seed, which varies its tree. */
export interface WoodlotSpot {
    x: number;
    z: number;
    seed: number;
}

//  Hay Day's and Stardew Valley's orchards stand in rows: here three
//  columns of two, the columns 3 m apart and the rows 2.6 m, so the
//  farmer walks the aisles between columns. A grown south row still
//  stands between the camera and a farmer at the north row.
/** The woodlot's spots, from its middle. */
export const woodlotSpots: readonly WoodlotSpot[] = [
    { x: -3, z: -1.3, seed: 61 },
    { x: -3, z: 1.3, seed: 67 },
    { x: 0, z: -1.3, seed: 71 },
    { x: 0, z: 1.3, seed: 73 },
    { x: 3, z: -1.3, seed: 79 },
    { x: 3, z: 1.3, seed: 83 },
];

/** On the stall's seed bin: a press there buys one tree seed. */
export const SeedBinTrait = defineTrait("seedBin", {});

/** A tree seed a press bought at a seed bin, and who bought it. */
export const SeedBoughtEvent = defineEvent(
    "seedBought",
    () => ({ by: null as Entity | null, coins: 0 }),
    { entities: { by: WhenAbsent.Null } },
);

//  Stardew Valley holds a bought item over the farmer's head for a
//  moment; here the seed shows in the hand that took it from the bin.
/** Seconds a bought seed shows in the farmer's hand, from the hand's
 *  reach into the bin, before it flies into the farmer. */
export const seedHoldSeconds = 1;

/** On a character: the game seconds until which its last bought seed
 *  shows in its hand, its hand-over's reach and the hold after it. */
export const HeldSeedTrait = defineTrait("heldSeed", { untilAtSeconds: 0 });

/** Sells one tree seed at each pressed seed bin for its price, where the
 *  presser's wallet covers it, the bag has room and the hand holds no
 *  seed it bought a moment ago; a press short of any buys nothing, and
 *  one short of the price is refused. */
export function takeSeedBinPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const buyer = record.by;
        if (!entity?.has(SeedBinTrait) || !buyer) continue;
        if (
            countItemSpace(buyer, FarmItem.TreeSeed) < 1 ||
            readSecondsUntil(
                step,
                buyer.get(HeldSeedTrait)?.untilAtSeconds ?? 0,
            ) > 0
        )
            continue;
        const holder = findWalletHolder(step.world, buyer);
        if (!spendCoins(step, holder, treeSeedPrice)) {
            refusePress(step, entity, buyer, treeSeedPrice);
            continue;
        }
        addItem(step, buyer, { item: FarmItem.TreeSeed, count: 1 });
        playFieldAct(step, buyer, entity, FieldAct.HandOver);
        const heldSeconds =
            measureFieldAct(FieldAct.HandOver).contactSeconds + seedHoldSeconds;
        addOrSetTrait(step, buyer, HeldSeedTrait, {
            untilAtSeconds: readGameSecondsAfter(step, heldSeconds),
        });
        emitEvent(
            step,
            SeedBoughtEvent,
            { by: buyer, coins: treeSeedPrice },
            { entity },
        );
    }
}
