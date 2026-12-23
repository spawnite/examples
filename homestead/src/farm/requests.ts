import { createQuery, readEach, type World } from "@spawnite/engine/core";
import {
    BuildStageTrait,
    RequestBoardTrait,
    WorkshopMachine,
    WorkshopTrait,
    type RequestSlot,
    type VillagerRequest,
} from "../kits/diorama-village";
import { SavedLandTrait } from "./keptLand";
import { FarmItem } from "./items";
import { FarmMap, FarmMapTrait, isMapOpen } from "./maps";
import { bakeryPosition, millPosition } from "../maps/farmPlaces";
import { villagePlaces } from "../maps/villagePlaces";
import { readBonusOrderCoins, specialRequestBonus } from "./orders";
import { readPlaceKey } from "./villagePatches";
import { bakery, mill, villageBakery } from "./workshops";

//  The farm's requests, its rules and not the kit's. A harvest is 24 of a
//  crop, so each asks what one or two harvests give. Hay Day pays an order
//  about a third over the goods' price and adds experience; each request
//  here pays about that over what the stall gives for its items, and a
//  request for flour or bread pays well over the stall's price for the
//  wheat it took, so the board pays for the chain. Reputation is one to
//  five a request, the larger for the longer chain.

/** Who asks: the stall's keeper, the miller and the baker. */
export enum RequestGiver {
    Marigold = "Marigold",
    Bram = "Bram",
    Wren = "Wren",
}

/** Who asks on the harbour's square: the stall's keeper, the innkeeper
 *  and the harbourmaster. */
export enum HarbourGiver {
    Perrin = "Perrin",
    Odell = "Odell",
    Merrow = "Merrow",
}

const harbourGivers: ReadonlySet<string> = new Set(Object.values(HarbourGiver));

/** What `defineSpecialRequest` takes: the request's name, who asks and
 *  the goods asked for. */
type SpecialRequestOptions = Pick<VillagerRequest, "name"> & {
    giver: HarbourGiver;
    items: Partial<Record<FarmItem, number>>;
};

/** A harbour special request: `items` from `giver`, paying the stall's
 *  price for them and the special request's bonus over it, and no
 *  reputation, which nothing at the harbour spends. */
const defineSpecialRequest = ({
    name,
    giver,
    items,
}: SpecialRequestOptions): VillagerRequest => ({
    name,
    giver,
    items,
    coins: readBonusOrderCoins(items, specialRequestBonus),
    reputation: 0,
});

//  The harbour asks for what the village makes, mostly its pastries, in
//  one or two of its baker's larder runs.
/** The special requests the harbour's board pins. */
export const harbourRequests: readonly VillagerRequest[] = [
    defineSpecialRequest({
        name: "market-puddings",
        giver: HarbourGiver.Perrin,
        items: { [FarmItem.BreadPudding]: 2 },
    }),
    defineSpecialRequest({
        name: "market-muffins",
        giver: HarbourGiver.Perrin,
        items: { [FarmItem.CornMuffin]: 4 },
    }),
    defineSpecialRequest({
        name: "inn-loaves",
        giver: HarbourGiver.Odell,
        items: { [FarmItem.Bread]: 6 },
    }),
    defineSpecialRequest({
        name: "inn-pies",
        giver: HarbourGiver.Odell,
        items: { [FarmItem.ApplePie]: 4 },
    }),
    defineSpecialRequest({
        name: "inn-cakes",
        giver: HarbourGiver.Odell,
        items: { [FarmItem.CarrotCake]: 3 },
    }),
    defineSpecialRequest({
        name: "crew-bread",
        giver: HarbourGiver.Merrow,
        items: { [FarmItem.Bread]: 8 },
    }),
    defineSpecialRequest({
        name: "crew-muffins",
        giver: HarbourGiver.Merrow,
        items: { [FarmItem.CornMuffin]: 6 },
    }),
];

/** Whether `request` is one of the harbour's special requests. */
export const isHarbourRequest = ({ giver }: Pick<VillagerRequest, "giver">) =>
    harbourGivers.has(giver);

/** Every request a villager may pin on a board: the farm's, for the wheat,
 *  flour and bread its own land makes, and the harbour's, which pin on
 *  the harbour's board alone. */
export const farmRequests: readonly VillagerRequest[] = [
    {
        name: "wheat-bundle",
        giver: RequestGiver.Marigold,
        items: { [FarmItem.Wheat]: 16 },
        coins: 44,
        reputation: 1,
    },
    //  The farm grows wheat alone, so the keeper asks for it in three
    //  sizes, and a new farm's board holds three cards before the mill
    //  stands.
    {
        name: "porridge-wheat",
        giver: RequestGiver.Marigold,
        items: { [FarmItem.Wheat]: 8 },
        coins: 22,
        reputation: 1,
    },
    {
        name: "seed-wheat",
        giver: RequestGiver.Marigold,
        items: { [FarmItem.Wheat]: 12 },
        coins: 33,
        reputation: 1,
    },
    {
        name: "grain-for-the-mill",
        giver: RequestGiver.Bram,
        items: { [FarmItem.Wheat]: 24 },
        coins: 64,
        reputation: 2,
    },
    {
        name: "flour-sacks",
        giver: RequestGiver.Bram,
        items: { [FarmItem.Flour]: 6 },
        coins: 50,
        reputation: 3,
    },
    {
        name: "flour-for-the-stall",
        giver: RequestGiver.Marigold,
        items: { [FarmItem.Flour]: 8 },
        coins: 65,
        reputation: 3,
    },
    {
        name: "flour-for-the-bakery",
        giver: RequestGiver.Wren,
        items: { [FarmItem.Flour]: 10 },
        coins: 80,
        reputation: 3,
    },
    {
        name: "loaves",
        giver: RequestGiver.Wren,
        items: { [FarmItem.Bread]: 3 },
        coins: 80,
        reputation: 5,
    },
    {
        name: "breakfast-loaves",
        giver: RequestGiver.Marigold,
        items: { [FarmItem.Bread]: 2 },
        coins: 54,
        reputation: 4,
    },
    {
        name: "feast-loaves",
        giver: RequestGiver.Bram,
        items: { [FarmItem.Bread]: 5 },
        coins: 134,
        reputation: 5,
    },
    ...harbourRequests,
];

/** Each request by its name, which the board's slots keep. */
export const farmRequestsByName = new Map(
    farmRequests.map((request) => [request.name, request]),
);

/** Seconds an emptied slot waits before a new request pins: a walk to a
 *  plot and back, where Hay Day's truck takes minutes. */
export const requestWaitSeconds = 45;

/** The requests a board holds at once. */
export const requestSlots = 3;

/** The pastries, which only the village bakery bakes. */
const villagePastries: readonly FarmItem[] = [
    FarmItem.ApplePie,
    FarmItem.BreadPudding,
    FarmItem.CarrotCake,
    FarmItem.CornMuffin,
];

/** The workshops a request needs standing: its villager's own, and each
 *  that makes an item it asks for, the whole chain for bread, and the
 *  village bakery for its pastries. */
const readRequiredWorkshops = ({ giver, items }: VillagerRequest) => {
    const needed = new Set<string>();
    if (giver === RequestGiver.Bram) needed.add(mill.name);
    if (giver === RequestGiver.Wren) needed.add(bakery.name);
    if (FarmItem.Flour in items) needed.add(mill.name);
    if (FarmItem.Bread in items) needed.add(mill.name).add(bakery.name);
    if (villagePastries.some((item) => item in items))
        needed.add(villageBakery.name);
    return needed;
};

/** Whether `request` asks on the board of the map the player stands on:
 *  the harbour's requests on the harbour, the rest off it. Only the
 *  standing map's board stands, so this is the board's own list. */
export const isRequestOnMap = (world: World, request: VillagerRequest) =>
    isHarbourRequest(request) ===
    (world.get(FarmMapTrait)?.map === FarmMap.Harbour);

/** The map whose board `request` pins on: the harbour's on the harbour,
 *  and the rest on the farm. */
export const readRequestMap = (request: Pick<VillagerRequest, "giver">) =>
    isHarbourRequest(request) ? FarmMap.Harbour : FarmMap.Farm;

/** Whether every workshop `request` needs stands built, so a board and the
 *  book ask only for what the player can make now. */
const isRequestMakeable = (world: World, request: VillagerRequest) =>
    [...readRequiredWorkshops(request)].every((recipe) =>
        isWorkshopStanding(world, recipe),
    );

/** Whether the board `request` pins on stands on a map the player has
 *  opened, and may ask for it now. */
export const isRequestOpen = (world: World, request: VillagerRequest) =>
    isMapOpen(world, readRequestMap(request)) &&
    isRequestMakeable(world, request);

/** Whether `request` may pin: it asks on the standing map's board, for
 *  what the player can make now. Read as a slot draws, a few times a
 *  minute. */
export const canPinRequest = (world: World, request: VillagerRequest) =>
    isRequestOnMap(world, request) && isRequestMakeable(world, request);

/** Whether the workshop `recipe` stands built: on the map that stands, or
 *  in the land of another map as the player left it. */
export function isWorkshopStanding(world: World, recipe: string) {
    for (const entity of world.query(WorkshopTrait))
        if (
            entity.get(WorkshopTrait)?.recipe === recipe &&
            !entity.has(WorkshopMachine.is.unbuilt)
        )
            return true;
    return isWorkshopKeptBuilt(world, recipe);
}

/** A workshop's map, and its place, which that map's kept land files it
 *  under. */
export interface WorkshopPlace {
    map: FarmMap;
    at: string;
}

/** Each workshop's map and place. */
export const workshopPlaces: Record<string, WorkshopPlace> = {
    [mill.name]: {
        map: FarmMap.Farm,
        at: readPlaceKey(millPosition[0], millPosition[2]),
    },
    [bakery.name]: {
        map: FarmMap.Farm,
        at: readPlaceKey(bakeryPosition[0], bakeryPosition[2]),
    },
    [villageBakery.name]: {
        map: FarmMap.Village,
        at: readPlaceKey(villagePlaces.bakery[0], villagePlaces.bakery[2]),
    },
};

/** Whether the land of another map, as the player left it, holds the
 *  workshop `recipe` built: a board on one map asks for what a workshop
 *  on another makes, as the harbour's for the village bakery's pastries
 *  and the farm's bread. */
function isWorkshopKeptBuilt(world: World, recipe: string) {
    const place = workshopPlaces[recipe];
    return (
        !!place &&
        !!world
            .get(SavedLandTrait)
            ?.maps[place.map]?.workshops.some(
                ({ at, state }) => at === place.at && state !== "unbuilt",
            )
    );
}

/** The stages the workshop `recipe`'s site stands raised by: its own
 *  where its map stands, else its map's kept land's, else none. */
export function readWorkshopStage(world: World, recipe: string) {
    for (const entity of world.query(WorkshopTrait))
        if (entity.get(WorkshopTrait)?.recipe === recipe)
            return entity.get(BuildStageTrait)?.stage ?? 0;
    const place = workshopPlaces[recipe];
    if (!place) return 0;
    return (
        world
            .get(SavedLandTrait)
            ?.maps[place.map]?.workshops.find(({ at }) => at === place.at)
            ?.stage ?? 0
    );
}

const boards = createQuery(RequestBoardTrait);

/** The board's reputation, the trust Hazel moves in at, where a map with
 *  a board stands. */
export const readReputation = (world: World) => {
    for (const board of world.query(RequestBoardTrait))
        return board.get(RequestBoardTrait)?.reputation ?? 0;
    return 0;
};

//  The read below's scratch, written in place by each read.
const pinned: Partial<Record<FarmItem, number>> = {};

/** Adds what each request pinned in `slots` asks of each item. */
function countPinnedItems(slots: readonly Pick<RequestSlot, "request">[]) {
    for (const slot of slots) {
        const request = farmRequestsByName.get(slot.request ?? "");
        if (!request) continue;
        for (const [item, count] of Object.entries(request.items) as [
            FarmItem,
            number,
        ][])
            pinned[item] = (pinned[item] ?? 0) + count;
    }
}

/** What the requests pinned in each of `slotLists`, a record's boards'
 *  slots, ask of each item, together, into the scratch `readPinnedItems`
 *  returns. */
export function readSlotsPinnedItems(
    slotLists: readonly (readonly Pick<RequestSlot, "request">[])[],
): Readonly<Partial<Record<FarmItem, number>>> {
    for (const item of Object.keys(pinned) as FarmItem[]) delete pinned[item];
    for (const slots of slotLists) countPinnedItems(slots);
    return pinned;
}

/** What the requests pinned on every board ask of each item, together.
 *  The board stands on the farm, so from another map it reads the board
 *  as the farm's land was left. The record is scratch, rewritten by the
 *  next read. */
export function readPinnedItems(
    world: World,
): Readonly<Partial<Record<FarmItem, number>>> {
    for (const item of Object.keys(pinned) as FarmItem[]) delete pinned[item];
    readEach(world, boards, ([board]) => countPinnedItems(board.slots));
    const standing = world.get(FarmMapTrait)?.map;
    const kept = world.get(SavedLandTrait)?.maps ?? {};
    for (const map of Object.values(FarmMap))
        if (map !== standing)
            for (const board of kept[map]?.boards ?? [])
                countPinnedItems(board.slots);
    return pinned;
}
