import {
    TransformTrait,
    type Entity,
    type Query,
    type World,
} from "@spawnite/engine/core";
import { countItem } from "@spawnite/engine/inventory";
import {
    DebrisKind,
    DebrisTrait,
    GatherableMachine,
    GatherableTrait,
    WorkshopMachine,
    countBatchUnits,
    findWorkshopGood,
    pickWorkshopGood,
} from "../../kits/diorama-village";
import { FarmCrop, farmCrops } from "../crops";
import { readPlotCrop } from "../fieldsJob";
import { JobCrateTrait, findJobCrate, VillagerJob } from "../jobs";
import { FarmItem } from "../items";
import { isThirsty, isTillable, PlotMachine } from "../plot";
import { villageBakery } from "../workshops";
import { forgeOffers } from "../craftStreet";
import { findCheapestForging } from "../forge";
import { findLarder, LarderKind, LarderTrait } from "../larder";
import { findEntityRoom } from "../mineInside";
import { type GuideNeed } from "./buildCosts";

/** Where the guide points now: the entity, and what the player lacks that
 *  it gives, or no need where it is the goal's own place. A resting
 *  waypoint is a place that holds nothing to do yet, such as a board whose
 *  slots all wait for their next request, which the marker shows still
 *  and faint. */
export interface GuideWaypoint {
    entity: Entity;
    need?: GuideNeed;
    isResting?: boolean;
    /** A tracked good's source that gives only later, such as a fed barn
     *  before dawn, which takes no press now: no marker and no dog
     *  lead to it, and the plate says what it waits on. */
    isWaiting?: boolean;
    /** The pastry of Elsie's that a waiting lead fetches an input for,
     *  so the guide can try the pastry's other inputs first. */
    pastry?: FarmItem;
}

/** The kind of the meadow's debris that gives each good. */
const debrisKinds = new Map<FarmItem, DebrisKind>([
    [FarmItem.Stone, DebrisKind.Rock],
    [FarmItem.Wood, DebrisKind.Stump],
]);

/** Whether `entity` gives `item` now: a rock or a stump standing in a
 *  patch, or a whole boulder or oak at the stand or the woodlot. */
export function isSourceOf(entity: Entity, item: FarmItem) {
    const debris = entity.get(DebrisTrait);
    if (debris) return !debris.cleared && debris.kind === debrisKinds.get(item);
    //  By what it gives: a mine's seam is a boulder that gives copper ore.
    const gatherable = entity.get(GatherableTrait);
    return (
        !!gatherable &&
        GatherableMachine.read(entity).value === "whole" &&
        gatherable.item === item
    );
}

/** What the mine's step leads to: a whole seam. */
export const mineGoods = [FarmItem.CopperOre] as const;

/** Whether `character`'s bag holds less copper ore than the cheapest tool
 *  not yet forged takes. */
export function isShortOfForgeCopper(world: World, character: Entity) {
    const tool = findCheapestForging(world);
    return (
        !!tool &&
        countItem(character, FarmItem.CopperOre) < forgeOffers[tool].copperOre
    );
}

const stoneOrWood = [FarmItem.Stone, FarmItem.Wood];
const stoneGoods = [FarmItem.Stone] as const;

/** The goods the gathering goal still lacks: the one the bag holds none
 *  of, or either while it holds neither. */
export function readGatherLack(character: Entity): readonly FarmItem[] {
    if (countItem(character, FarmItem.Wood) > 0) return stoneGoods;
    if (countItem(character, FarmItem.Stone) > 0) return oakGoods;
    return stoneOrWood;
}
/** What the glade's oaks give, which the felling goal leads to. */
export const oakGoods = [FarmItem.Wood] as const;

/** What a plot's work is weighed by: the crop sought, or any harvest for
 *  null, and the world whose plots' signs say what each sows next. */
export interface PlotWorkRead {
    crop: FarmCrop | null;
    world: World;
}

/** Each plot's work that gives a harvest, the soonest first: a crop to
 *  cut, one to water, soil to sow and ground to till. A plot growing a
 *  crop counts for that crop alone, and tilled soil or ground to till
 *  where its sign's next sowing plants it. */
export const plotWork: readonly ((
    plot: Entity,
    read: PlotWorkRead,
) => boolean)[] = [
    (plot, { crop }) => plot.has(PlotMachine.is.ripe) && isGrowing(plot, crop),
    (plot, { crop }) => isThirsty(plot) && isGrowing(plot, crop),
    (plot, { crop, world }) =>
        plot.has(PlotMachine.is.tilled) && isSowingCrop(plot, { crop, world }),
    (plot, read) => isTillable(plot) && isSowingCrop(plot, read),
];

/** Whether `plot`'s sign sows `crop` next, or any for null. */
const isSowingCrop = (plot: Entity, { crop, world }: PlotWorkRead) =>
    crop === null || crop === readPlotCrop(world, plot);

/** Whether `plot`'s crop in the ground is `crop`, or any for null. */
export const isGrowing = (plot: Entity, crop: FarmCrop | null) =>
    crop === null || PlotMachine.read(plot).context.crop === crop;

/** The crop each crop item comes from. */
export const cropsByItem = new Map<GuideNeed, FarmCrop>(
    Object.values(FarmCrop).map((crop) => [farmCrops[crop].item, crop]),
);

//  Stardew Valley's chests and Hay Day's barn hold what was made until
//  the player takes it, and a press here takes a villager's crate whole.
/** The goods a villager's crate holding them is the first source of,
 *  ahead of the work that makes them. */
export const crateLedGoods: ReadonlySet<GuideNeed> = new Set([FarmItem.Wheat]);

/** Whether the village bakery's `oven` gives `pastry` now, as a press there would: a batch
 *  of it under way or ready, or, idle, the batch the oven picks from
 *  `character`'s bag being a batch of it. */
export function isOvenGiving(oven: Entity, { character, pastry }: OvenRead) {
    const { value, context } = WorkshopMachine.read(oven);
    if (value === "working" || value === "ready")
        return isBatchOf({ state: value, good: context.good }, pastry);
    const picked = pickWorkshopGood(character, villageBakery);
    return (
        value === "idle" &&
        picked.output.item === pastry &&
        countBatchUnits(character, picked) > 0
    );
}

/** A workshop's batch as the oven and its kept record both hold it: its
 *  state, and the good it makes, empty for its recipe's own. */
interface OvenBatch {
    state: string;
    good: string;
}

/** Whether `batch` is the village bakery's oven making or holding
 *  `pastry`, which gives it ahead of the larder's lack. One rule for the
 *  standing oven and the kept one. */
export const isBatchOf = ({ state, good }: OvenBatch, pastry: FarmItem) =>
    (state === "working" || state === "ready") &&
    findWorkshopGood(villageBakery, good).output.item === pastry;

/** What `isOvenGiving` reads: the bag and the pastry sought. */
interface OvenRead {
    character: Entity;
    pastry: FarmItem;
}

/** The entity of `query` nearest `character` that `isTaken` takes, inside
 *  the mine one in the room the player stands in, or none. */
export function findNearestOf(
    world: World,
    character: Entity,
    query: Query,
    isTaken: (entity: Entity) => boolean,
) {
    const from = character.get(TransformTrait)?.position;
    const room = findEntityRoom(world, character);
    let nearest: Entity | undefined;
    let nearestDistance = Infinity;
    for (const entity of world.query(query)) {
        const at = entity.get(TransformTrait)?.position;
        if (!from || !at || !isTaken(entity)) continue;
        if (room && findEntityRoom(world, entity) !== room) continue;
        const distance = at.distanceToSquared(from);
        if (distance >= nearestDistance) continue;
        nearest = entity;
        nearestDistance = distance;
    }
    return nearest;
}

/** A tracked good's source, and whether it gives only later, such as a
 *  fed barn before dawn or an oak growing back, which takes no press now. */
export interface TrackedSource {
    entity: Entity;
    isWaiting: boolean;
    /** The input's own lead, where the source waits on an input its
     *  larder lacks, such as the wheat a pudding's milk waits on. */
    input?: GuideWaypoint;
}

/** What `findNearestGiving` takes: the query of a good's sources, which of
 *  them give the good at all, and which give it now. */
interface GivingOptions {
    query: Query;
    isOf: (entity: Entity) => boolean;
    isGiving: (entity: Entity) => boolean;
}

/** The nearest of a good's sources that gives it now, else the nearest
 *  that gives it later, waiting. */
export function findNearestGiving(
    world: World,
    character: Entity,
    { query, isOf, isGiving }: GivingOptions,
): TrackedSource | undefined {
    const giving = findNearestOf(
        world,
        character,
        query,
        (entity) => isOf(entity) && isGiving(entity),
    );
    if (giving) return { entity: giving, isWaiting: false };
    const later = findNearestOf(world, character, query, isOf);
    return later && { entity: later, isWaiting: true };
}

/** The village bakery's pastries, its own first. */
export const villagePastries = [villageBakery, ...villageBakery.alsoMakes];

/** The first input of `pastry` that Elsie's larder and the farmhand's
 *  crate, which she bakes from, hold less of than one batch unit takes,
 *  or none where she can bake one. */
export function findPastryInputLack(world: World, pastry: FarmItem) {
    return findPastryInputLacks(world, pastry)[0];
}

/** Every input of `pastry` that Elsie's larder and the farmhand's crate
 *  hold less of than one batch unit takes. */
export function findPastryInputLacks(world: World, pastry: FarmItem) {
    const larder = findLarder(world, LarderKind.Bakery)?.get(LarderTrait);
    const fields = findJobCrate(world, VillagerJob.Fields)?.get(JobCrateTrait);
    return readPastryInputLacks(pastry, [larder?.goods, fields?.goods]);
}

/** Goods by item, as a larder, a crate or their kept records hold them. */
type GoodCounts = Partial<Record<FarmItem, number>>;

/** Every input of `pastry` that `stocks` together hold less of than one
 *  batch unit takes, in the recipe's order. */
export function readPastryInputLacks(
    pastry: FarmItem,
    stocks: readonly (GoodCounts | undefined)[],
): FarmItem[] {
    const recipe = villagePastries.find(({ output }) => output.item === pastry);
    return (recipe?.inputs ?? [])
        .filter(
            ({ item, count }) =>
                stocks.reduce((sum, goods) => sum + (goods?.[item] ?? 0), 0) <
                count,
        )
        .map(({ item }) => item);
}
