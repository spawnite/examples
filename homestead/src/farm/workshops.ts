import { createQuery, findEntity, type World } from "@spawnite/engine/core";
import {
    WorkshopMachine,
    WorkshopTrait,
    type WorkshopGood,
    type WorkshopRecipe,
} from "../kits/diorama-village";
import { FarmItem } from "./items";

//  The farm's two workshops, its rules and not the kit's. The first
//  harvest's sale covers the mill's coins, and the stand's oaks and
//  boulders and the meadow's loose rocks and stumps give the wood and
//  the stone. The bakery's coins take another harvest. Hay Day's bakery
//  costs coins alone and Stardew's mill 150 wood, 50 stone, 4 cloth and
//  2,500 gold. Hay Day bakes bread in about five minutes and Stardew
//  mills overnight; a session here is minutes long, so a batch is
//  seconds. Each rises in five deliveries under the farmer's hammer:
//  its sill, its posts, its frame and roof beams, its walls, then the
//  building whole.

/** The deliveries that raise the mill or the bakery. */
const buildStages = 5;

/** The mill: two sheaves grind into a sack of flour, up to a harvest's
 *  35 less one a batch, in 20 s. */
export const mill = {
    name: "mill",
    cost: {
        coins: 60,
        items: { [FarmItem.Wood]: 2, [FarmItem.Stone]: 3 },
    },
    input: { item: FarmItem.Wheat, count: 2 },
    output: { item: FarmItem.Flour, count: 1 },
    most: 17,
    seconds: 20,
    buildStages,
} satisfies WorkshopRecipe;

/** The bakery: two sacks of flour bake into a loaf, up to eight a batch,
 *  a mill batch's 17 sacks less one, in 30 s. */
export const bakery = {
    name: "bakery",
    cost: {
        coins: 80,
        items: { [FarmItem.Wood]: 4, [FarmItem.Stone]: 5 },
    },
    input: { item: FarmItem.Flour, count: 2 },
    output: { item: FarmItem.Bread, count: 1 },
    most: 8,
    seconds: 30,
    buildStages,
} satisfies WorkshopRecipe;

/** So many of one of the farm's items. */
export interface FarmItemCount {
    item: FarmItem;
    count: number;
}

/** A pastry the village bakery bakes: a workshop good of the farm's
 *  items, so a misspelt item is a type error rather than a good no bag
 *  ever holds. */
export type Pastry = Omit<WorkshopGood, "input" | "inputs" | "output"> & {
    input?: never;
    inputs: readonly FarmItemCount[];
    output: FarmItemCount;
};

//  The village bakery's pastries, each from the village's produce and the
//  farm's flour or bread, so every crop, the barn and the orchard has a
//  use. Hay Day's bakery and its cake oven
//  are two buildings and Stardew's kitchen takes no batches; here one
//  bakery bakes all four, six to a batch so a full one keeps the baker's
//  wage of one in six, in the farm bakery's 30 s. No pastry's inputs lie
//  within another's, so the kit bakes the one whose inputs the bag holds.

/** A loaf, a pail of milk and an egg bake into a bread pudding. */
export const breadPudding = {
    name: "bread-pudding",
    inputs: [
        { item: FarmItem.Bread, count: 1 },
        { item: FarmItem.Milk, count: 1 },
        { item: FarmItem.Egg, count: 1 },
    ],
    output: { item: FarmItem.BreadPudding, count: 1 },
    most: 6,
    seconds: 30,
} satisfies Pastry;

/** A sack of flour, two ears of corn and a pail of milk bake into a corn
 *  muffin. */
export const cornMuffin = {
    name: "corn-muffin",
    inputs: [
        { item: FarmItem.Flour, count: 1 },
        { item: FarmItem.Corn, count: 2 },
        { item: FarmItem.Milk, count: 1 },
    ],
    output: { item: FarmItem.CornMuffin, count: 1 },
    most: 6,
    seconds: 30,
} satisfies Pastry;

/** A sack of flour, two carrots and an egg bake into a carrot cake. */
export const carrotCake = {
    name: "carrot-cake",
    inputs: [
        { item: FarmItem.Flour, count: 1 },
        { item: FarmItem.Carrot, count: 2 },
        { item: FarmItem.Egg, count: 1 },
    ],
    output: { item: FarmItem.CarrotCake, count: 1 },
    most: 6,
    seconds: 30,
} satisfies Pastry;

/** The village bakery, on its site east of the square: apple pies, its
 *  own good, a sack of flour and two apples each, or the three other pastries, the dearest first where the bag
 *  holds several. It costs four fifths of the baker's house, in the farm
 *  bakery's five deliveries. */
export const villageBakery = {
    name: "village-bakery",
    cost: {
        coins: 240,
        items: { [FarmItem.Wood]: 8, [FarmItem.Stone]: 6 },
    },
    inputs: [
        { item: FarmItem.Flour, count: 1 },
        { item: FarmItem.Apple, count: 2 },
    ],
    output: { item: FarmItem.ApplePie, count: 1 },
    most: 6,
    seconds: 30,
    buildStages,
    alsoMakes: [breadPudding, cornMuffin, carrotCake],
} satisfies WorkshopRecipe & Pastry;

/** Every workshop the farm builds, on either map. */
export const farmWorkshops: readonly WorkshopRecipe[] = [
    mill,
    bakery,
    villageBakery,
];

/** What a page calls the workshop whose recipe is named `name`: the
 *  village's bakery is the bakery where it stands, as the farm's is. */
export const readWorkshopTitle = (name: string) =>
    name === villageBakery.name ? bakery.name : name;

const workshops = createQuery(WorkshopTrait);

/** The workshop named `name`, or undefined where none stands. */
export const findWorkshop = (world: World, name: string) =>
    findEntity(
        world,
        workshops,
        (entity) => entity.get(WorkshopTrait)?.recipe === name,
    );

/** Whether the workshop named `name` stands built. */
export function isWorkshopBuilt(world: World, name: string) {
    const workshop = findWorkshop(world, name);
    return !!workshop && !workshop.has(WorkshopMachine.is.unbuilt);
}
