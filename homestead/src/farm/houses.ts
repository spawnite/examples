import {
    createQuery,
    findEntity,
    defineTrait,
    InteractedEvent,
    readEvents,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import type { Position } from "@spawnite/engine";
import {
    advanceBuildStage,
    BuildStageTrait,
    refuseBuildStage,
    ResidenceTrait,
    RoofTexture,
    WallTexture,
    type WorkshopCost,
} from "../kits/diorama-village";
import type { CharacterPreset } from "../kits/diorama-village/characters";
import { villagePlaces } from "../maps/villagePlaces";
import type { HillHouse } from "./hill";
import { isMoveInMarkReached } from "./farmJob";
import { FarmItem } from "./items";
import { VillagerJob } from "./jobs";

//  The village's houses, the farm's rules and not the kit's. Animal
//  Crossing sells a plot for the next villager and Fantasy Life i builds
//  an empty house before an islander takes it; Stardew Valley's Robin
//  raises a building over days for wood, stone and gold. Each of the
//  village's four boarded houses is repaired here in stages under the
//  farmer's hammer, as the mill and the bakery rise, for coins, wood and
//  stone, and the villager who lives there moves in as the last stage
//  lands.

/** One of the village's houses, by the villager who moves in. */
export enum VillageHouse {
    Farmhand = "farmhand",
    Woodcutter = "woodcutter",
    Baker = "baker",
    CartDriver = "cart-driver",
}

/** A village house: who moves in and the job they take, if any yet, what
 *  its repair costs and in how many presses, where it stands and how it
 *  looks. */
export interface HouseRules {
    /** The villager's name. */
    villager: string;
    /** What stands beside the house, which names it until its villager
     *  moves in: "by the board". */
    landmark: string;
    /** The job the villager takes, or null for one who has none yet. */
    job: VillagerJob | null;
    cost: WorkshopCost;
    buildStages: number;
    /** The house's middle, on the ground. */
    position: Position;
    /** Metres along the front and from the front back. */
    width: number;
    depth: number;
    /** Its walls, its roof and its storeys, and the seed its look is
     *  drawn from: no two houses of the village alike. */
    wall: WallTexture;
    roof: RoofTexture;
    stories: 1 | 2;
    seed: number;
    /** The seed the villager's look is drawn from: its drawing and the
     *  colour of its top. */
    villagerSeed: number;
    /** The drawn character the villager wears, where it is not one of
     *  the kit's two villagers: the kit draws few, so a preset no other
     *  villager wears tells one apart.
     *  @defaultValue `"villager"` */
    villagerKind?: `${CharacterPreset}`;
}

/** Metres in front of a house's front its door's step stands. */
const doorStep = 0.9;

/** A village house's name before its villager is met, by its landmark:
 *  "Repair the house by the road". */
export const readHouseRepairTitle = ({
    landmark,
}: Pick<HouseRules, "landmark">) => `Repair the house ${landmark}`;

/** Where a house's door step stands, where its villager moves in and
 *  keeps home. */
export const placeHouseDoorStep = ({
    position: [x, y, z],
    depth,
}: Pick<HouseRules, "position" | "depth">): Position => [
    x,
    y,
    z + depth / 2 + doorStep,
];

//  A batch of the farm's bread sells for 160 coins and Hazel's full crate
//  for 480, so a house costs about one to three crates, each dearer than
//  the last as the guide leads from the fields to the cart. Wood comes
//  from the woodlot's six spots, 6 to 12 a round, and stone from the
//  farm's boulders, so the stone stays a few a stage. Three stages for
//  the first two and four for the larger last two, as the mill's and the
//  bakery's five raise a working building.
/** Each village house, in the order the guide suggests repairing them. */
export const houseRules: Record<VillageHouse, HouseRules> = {
    [VillageHouse.Farmhand]: {
        villager: "Rowan",
        landmark: "by the board",
        job: VillagerJob.Fields,
        cost: {
            coins: 150,
            items: { [FarmItem.Wood]: 6, [FarmItem.Stone]: 3 },
        },
        buildStages: 3,
        position: villagePlaces.houses[VillageHouse.Farmhand],
        width: 6,
        depth: 4.5,
        wall: WallTexture.TimberFrame,
        roof: RoofTexture.Thatch,
        stories: 1,
        seed: 65,
        //  The braid in its green dress.
        villagerSeed: 7,
    },
    [VillageHouse.Woodcutter]: {
        villager: "Alder",
        landmark: "by the woodlot",
        job: VillagerJob.Woodlot,
        cost: {
            coins: 200,
            items: { [FarmItem.Wood]: 4, [FarmItem.Stone]: 4 },
        },
        buildStages: 3,
        position: villagePlaces.houses[VillageHouse.Woodcutter],
        width: 5,
        depth: 4,
        wall: WallTexture.Planks,
        roof: RoofTexture.Thatch,
        stories: 1,
        seed: 67,
        //  The braid in its blue dress, beside Rowan's green.
        villagerSeed: 5,
    },
    [VillageHouse.Baker]: {
        villager: "Elsie",
        landmark: "by the well",
        job: VillagerJob.Bakery,
        cost: {
            coins: 300,
            items: { [FarmItem.Wood]: 10, [FarmItem.Stone]: 6 },
        },
        buildStages: 4,
        position: villagePlaces.houses[VillageHouse.Baker],
        width: 6,
        depth: 4.5,
        wall: WallTexture.Plaster,
        roof: RoofTexture.RoofTiles,
        stories: 1,
        seed: 63,
        villagerSeed: 11,
    },
    [VillageHouse.CartDriver]: {
        villager: "Tobin",
        landmark: "by the road",
        job: null,
        cost: {
            coins: 400,
            items: { [FarmItem.Wood]: 12, [FarmItem.Stone]: 8 },
        },
        buildStages: 4,
        position: villagePlaces.houses[VillageHouse.CartDriver],
        width: 5.5,
        depth: 4,
        wall: WallTexture.StoneWall,
        roof: RoofTexture.Slate,
        stories: 2,
        seed: 61,
        villagerSeed: 19,
    },
};

/** A house repaired in stages for a villager to move into: one of the
 *  village's or the harbour hill's. */
export type TownHouse = VillageHouse | HillHouse;

/** On a house repaired in stages: which. Its repair's stages are the
 *  kit's `BuildStageTrait` beside it. */
export const HouseRepairTrait = defineTrait("houseRepair", {
    house: (): TownHouse => VillageHouse.Farmhand,
});

/** The stages `house`'s repair stands raised by, 0 for any other entity. */
export const readHouseStage = (house: Entity | undefined) =>
    house?.get(BuildStageTrait)?.stage ?? 0;

/** Whether `house`'s repair stands finished. */
export function isHouseRepaired(house: Entity) {
    const build = house.get(BuildStageTrait);
    return (
        house.has(HouseRepairTrait) &&
        !!build &&
        build.stage >= build.buildStages
    );
}

/** What a house repaired in stages is drawn and raised from: its cost
 *  and stages, its place, and its look. */
export type HouseShape = Pick<
    HouseRules,
    | "cost"
    | "buildStages"
    | "position"
    | "width"
    | "depth"
    | "wall"
    | "roof"
    | "stories"
    | "seed"
>;

/** Raises each pressed house's repair a stage, where the presser carries
 *  that stage's share; a refused press pays nothing, and one short of the
 *  share, or pressed while the last swing still plays, is refused to the
 *  presser's page. */
export function takeHousePresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const presser = record.by;
        if (entity?.has(HouseRepairTrait) && presser)
            raiseRepairStage(step, entity, presser);
    }
}

/** Raises `house`'s repair a stage where `presser` carries that stage's
 *  share; a press short of it, or pressed mid-swing, is refused to the
 *  presser's page. */
export function raiseRepairStage(
    step: AuthoritativeStep,
    house: Entity,
    presser: Entity,
) {
    const { refusal } = advanceBuildStage(step, house, { actor: presser });
    if (refusal) refuseBuildStage(step, house, { presser, refusal });
}

const houses = createQuery(HouseRepairTrait, ResidenceTrait);

/** Whether `house`'s villager lives in it now. */
export const isHouseOccupied = (world: World, house: TownHouse) =>
    !!findEntity(
        world,
        houses,
        (home) =>
            home.get(HouseRepairTrait)?.house === house &&
            home.get(ResidenceTrait)?.occupied === true,
    );

/** Whether `home`'s resident moves in now: a village house's once its
 *  repair stands finished, and the cottage's at the reputation mark. */
export const canMoveIn = (world: World, home: Entity) =>
    home.has(HouseRepairTrait)
        ? isHouseRepaired(home)
        : isMoveInMarkReached(world);
