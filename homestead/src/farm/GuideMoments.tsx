import {
    Hud,
    InputPrompt,
    InputType,
    Panel,
    PanelVariant,
    readBoundKeys,
    Slot,
    Text,
    usePreferredInput,
    useWallet,
    useWorld,
    useWorldRead,
    Views,
    type PageActionHandle,
} from "@spawnite/engine";
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { sendCommand, type Entity, type World } from "@spawnite/engine/core";
import { countItem, useItemCount } from "@spawnite/engine/inventory";
import {
    GatherableTrait,
    GoalMarker,
    GoalPlate,
    HudMarker,
    paintTextureImage,
    Saying,
    type GoalPiece,
} from "../kits/diorama-village";
import { barnRules } from "./barn";
import { noPicture, placePiece, readCount, readPiece } from "./countLooks";
import { cropChoices, farmCrops } from "./crops";
import { goalPictures } from "./goalPictures";
import { GoalLead } from "./GoalLead";
import { GoalColumnPanel } from "./GoalColumnPanel";
import { useIsUnderPlate } from "./plateBox";
import { GuideDog } from "./guideDog";
import {
    findPlayersCharacter,
    isPressedNow,
    readRoadOffset,
    readFoot,
} from "./guide";
import { coinsNeed, type GuideNeed } from "./guide/buildCosts";
import {
    MilestoneStar,
    MissionIcon,
    readMomentTone,
    signMarker,
} from "./guideTones";
import { bagButtonRef, useIsBagOpen } from "./BagPanel";
import { bookButtonRef } from "./BookButton";
import {
    BookTab,
    openGoodPage,
    openRoute,
    routeLabel,
    useBook,
} from "./bookStore";
import { farm } from "./farm.plugin";
import { readMomentWords } from "./momentWords";
import { homeRules, HomeSignTrait } from "./home";
import { findQuay, findShipOrder, QuayTrait, readShipCoins } from "./quay";
import { isShipCardShown } from "./HarbourQuay";
import { coinName } from "./Pickups";
import { patchPrices, PatchSignTrait, PlotTrait } from "./plot";
import { FarmMap, FarmMapTrait, RoadTrait } from "./maps";
import { SleepDoorTrait } from "./sleep";
import { treeSeedPrice } from "./woodlot";
import { FarmItem, isFarmItem } from "./items";
import {
    findMomentSpeaker,
    findSpecialRequest,
    findTonightsDoor,
    isBedtimeNow,
    GuideMoment,
    isMomentClosable,
    readMomentCrop,
    readMomentPrice,
    type MarkingMoment,
} from "./moments";
import { wateringCan } from "./painters";
import {
    bottomRightOrder,
    farmKeyCapClass,
    farmPromptClass,
    isMarkerOverCharacter,
} from "./prompt";
import { cropCards } from "./CropSign";
import { farmRequestsByName } from "./requests";
import { pastryItems } from "./bakeryJob";

//  A moment draws as the chain's goal does, in its place while it holds
//  the marker: the marker over the thing to use, its card in the corner,
//  and a villager's line where a picture cannot say it. The moment's
//  rules are in moments.ts; this file only draws them.

const canImage = paintTextureImage(wateringCan) ?? noPicture;

/** The first special request's card: each good it asks for, held over
 *  asked, then the coins it pays. */
function useSpecialRequestPieces(): GoalPiece[][] {
    const world = useWorld();
    const read = useWorldRead(() => {
        const request = findSpecialRequest(world);
        const character = findPlayersCharacter(world);
        if (!request || !character) return null;
        return {
            name: request.name,
            held: Object.keys(request.items).map((item) =>
                countItem(character, item),
            ),
        };
    });
    const request = farmRequestsByName.get(read?.name ?? "");
    if (!read || !request) return [];
    return [
        (Object.entries(request.items) as [FarmItem, number][]).map(
            ([item, count], index) =>
                readPiece(item, read.held[index] ?? 0, count),
        ),
        [readPiece(coinName, request.coins)],
    ];
}

/** What the first ship's card on the plate counts: nothing while the
 *  ship's own card shows over the berth, since that card counts each
 *  crate and the pay; away from it, the order, and each crate still
 *  short as the ship's card counts it, loaded over asked. */
export function readShipCrates(world: World) {
    const ship = findQuay(world)?.get(QuayTrait)?.ship;
    const order = ship && findShipOrder(ship.order);
    if (!ship || !order || isShipCardShown(world)) return null;
    const crates: [FarmItem, number, number][] = [];
    //  Typed by the order's own record, whose keys are farm items.
    for (const [item, need] of Object.entries(order.items) as [
        FarmItem,
        number,
    ][]) {
        const loaded = ship.loaded[item] ?? 0;
        if (loaded < need) crates.push([item, loaded, need]);
    }
    return { name: order.name, crates };
}

/** The first ship's card: each crate still short, loaded over asked,
 *  then the coins the full ship pays, or nothing beside the ship's own
 *  card. */
function useShipPieces(): GoalPiece[][] {
    const world = useWorld();
    const read = useWorldRead(() => readShipCrates(world));
    const order = findShipOrder(read?.name ?? "");
    if (!read || !order) return [];
    return [
        read.crates.map(([item, loaded, need]) =>
            readPiece(item, loaded, need),
        ),
        [readPiece(coinName, readShipCoins(order))],
    ];
}

/** The card in the corner for `moment`: what it takes, and what it
 *  gives. */
function useMomentChain(moment: GuideMoment): GoalPiece[][] {
    const world = useWorld();
    const crop = farmCrops[useWorldRead(() => readMomentCrop(world))].item;
    const counts = {
        crop: useItemCount(crop),
        seed: useItemCount(FarmItem.TreeSeed),
        wood: useItemCount(FarmItem.Wood),
        apple: useItemCount(FarmItem.Apple),
        wheat: useItemCount(FarmItem.Wheat),
        egg: useItemCount(FarmItem.Egg),
        milk: useItemCount(FarmItem.Milk),
        flour: useItemCount(FarmItem.Flour),
        bread: useItemCount(FarmItem.Bread),
    };
    const special = useSpecialRequestPieces();
    const ship = useShipPieces();
    const coins = useWallet().coins;
    const isOnVillage = useWorldRead(
        () => world.get(FarmMapTrait)?.map === FarmMap.Village,
    );
    const price = useWorldRead(() => readMomentPrice(world, moment));
    //  Tonight's bed's price on the village: the inn's, or none once the
    //  player's house stands whole.
    const bedPrice = useWorldRead(
        () => findTonightsDoor(world)?.get(SleepDoorTrait)?.price ?? 0,
    );
    const isBedtime = useWorldRead(() => isBedtimeNow(world));
    //  Tonight's bed: the coins held over its price, if any, then the bed.
    const bed = [
        ...(bedPrice > 0 ? [[readPiece(coinName, coins, bedPrice)]] : []),
        [placePiece(goalPictures.bed, "Bed")],
    ];
    const plot = placePiece(goalPictures.plot, "Plot");
    switch (moment) {
        case GuideMoment.AnotherCrop:
            return [[plot], [readPiece(crop, counts.crop)]];
        //  The coins held over the meadow's price, then the plot.
        case GuideMoment.NewPlot:
            return [[readPiece(coinName, coins, patchPrices.meadow)], [plot]];
        //  The coins held over the village's next plot's price, then it.
        case GuideMoment.VillagePlot:
            return [[readPiece(coinName, coins, price ?? 0)], [plot]];
        //  The coins held over the woodlot's price while it stands shut,
        //  else over a seed's price while the bag holds none.
        case GuideMoment.Woodlot:
            if (price !== undefined)
                return [
                    [readPiece(coinName, coins, price)],
                    [placePiece(goalPictures.tree, "Woodlot")],
                    [readPiece(FarmItem.Wood, counts.wood)],
                ];
            return [
                ...(counts.seed > 0
                    ? []
                    : [[readPiece(coinName, coins, treeSeedPrice)]]),
                [readPiece(FarmItem.TreeSeed, counts.seed)],
                [placePiece(goalPictures.tree, "Tree")],
                [readPiece(FarmItem.Wood, counts.wood)],
            ];
        case GuideMoment.Barn:
            return [
                [readPiece(FarmItem.Wheat, counts.wheat, barnRules.feedWheat)],
                [placePiece(goalPictures.barn, "Barn")],
                [
                    readPiece(FarmItem.Egg, counts.egg),
                    readPiece(FarmItem.Milk, counts.milk),
                ],
            ];
        //  The site's coins, then the bakery and what it bakes.
        case GuideMoment.VillageBakery:
            return [
                [readPiece(coinName, coins)],
                [placePiece(goalPictures.bakery, "Bakery")],
                pastryItems.map((item) => readPiece(item)),
            ];
        //  The farm's bread, the cart, then the larder it fills.
        case GuideMoment.Cart:
            return [
                [readPiece(FarmItem.Bread)],
                [placePiece(goalPictures.cart, "Cart")],
                [placePiece(goalPictures.bakery, "Larder")],
            ];
        //  What the larder takes from the bag, then the pastries.
        case GuideMoment.Larder:
            return [
                [
                    readPiece(FarmItem.Bread, counts.bread),
                    readPiece(FarmItem.Flour, counts.flour),
                    readPiece(FarmItem.Egg, counts.egg),
                    readPiece(FarmItem.Milk, counts.milk),
                    readPiece(FarmItem.Apple, counts.apple),
                ],
                [placePiece(goalPictures.bakery, "Bakery")],
                pastryItems.map((item) => readPiece(item)),
            ];
        //  A seam, then the ore a tool takes.
        case GuideMoment.Sleep:
            return [[placePiece(goalPictures.bed, "Bed")]];
        //  On the village, tonight's bed with its price; off it, the free
        //  bed alone.
        case GuideMoment.Inn:
            return isOnVillage ? bed : [[placePiece(goalPictures.bed, "Bed")]];
        //  From bedtime on the village, tonight's bed, as the marker leads;
        //  else the coins held over its price, then what each repair stage
        //  takes, then the house.
        case GuideMoment.Home: {
            const house = [placePiece(goalPictures.cottage, "Home")];
            if (isOnVillage && isBedtime) return bed;
            if (!isOnVillage) return [house];
            return [[readPiece(coinName, coins, homeRules.price)], house];
        }
        //  The chain's own steps lead to the hill now, so these lessons
        //  never mark.
        case GuideMoment.Hill:
        case GuideMoment.HillHouse:
            return [];
        //  The goods the first special request asks, held over asked,
        //  then the coins it pays.
        case GuideMoment.SpecialRequest:
            return special;
        //  Away from the berth, what the first ship still asks, loaded
        //  over asked, then what the full ship pays.
        case GuideMoment.Ship:
            return ship;
        //  The book, whose press opens on bread, then bread's price.
        case GuideMoment.Book:
            return [
                [
                    {
                        ...placePiece(goalPictures.book, "Book"),
                        onPress: () => openGoodPage(FarmItem.Bread),
                    },
                ],
                [readPiece(FarmItem.Bread)],
            ];
        case GuideMoment.Rain:
        case GuideMoment.Neighbour:
        case GuideMoment.Plate:
        case GuideMoment.Bag:
        case GuideMoment.Customers:
        case GuideMoment.Arrival:
        case GuideMoment.Snow:
        case GuideMoment.Store:
        case GuideMoment.Shops:
        case GuideMoment.Smith:
        case GuideMoment.Title:
        case GuideMoment.Run:
        case GuideMoment.FirstWood:
        case GuideMoment.ThoughtWake:
        case GuideMoment.ThoughtNearAxe:
        case GuideMoment.ThoughtFellOaks:
        case GuideMoment.ThoughtCraftWeapon:
        case GuideMoment.ThoughtTrainPost:
        case GuideMoment.ThoughtDodgeDummy:
        case GuideMoment.ThoughtTravelFarm:
        case GuideMoment.Dodge:
        case GuideMoment.Skills:
            return [];
    }
}

/** The one icon a moment's plate draws from its chain: where it is done,
 *  the next to last group that holds no number when a gift follows it, the
 *  lone one otherwise, such as the bed, or the chain's first piece where
 *  every group counts, such as wheat against its need. */
export function readMomentIcon(chain: GoalPiece[][]) {
    const places = chain.filter(
        ([first]) =>
            first !== undefined &&
            first.have === undefined &&
            first.need === undefined,
    );
    const where = places.length > 1 ? places.at(-2) : places[0];
    return where?.[0] ?? chain[0]?.[0];
}

/** What `readMarkerLook` reads: the moment, the crop it asks for, and
 *  whether its target is a woodlot spot or a patch's sign. */
interface MarkerLookOptions {
    moment: GuideMoment;
    crop: FarmItem;
    isSpot: boolean;
    isSign: boolean;
}

/** The marker over a patch's sign, where its press is. */
const signLook = {
    image: goalPictures.plot,
    label: "Plot",
    height: signMarker.height,
    size: signMarker.size,
};

/** The marker over a door to sleep at. */
const bedMarker = {
    image: goalPictures.bed,
    label: "Bed",
    height: 2.8,
    size: 1.6,
};

/** What the house's lesson's marker draws over `target`, where it is no
 *  house: the road, the sign, the bed, or the wood or stone it lacks, as
 *  the chain's marker draws each; or none for the house itself. */
function readHomeMarkerLook(target: Entity, need: GuideNeed | undefined) {
    if (target.has(RoadTrait))
        return {
            image: goalPictures.road,
            label: "Road",
            height: 2.2,
            size: 2.4,
        };
    if (target.has(HomeSignTrait))
        return {
            image: goalPictures.cottage,
            label: "Home",
            ...signMarker,
        };
    if (target.has(SleepDoorTrait)) return bedMarker;
    if (need && need !== coinsNeed && isFarmItem(need))
        return { ...readCount(need), height: 1.3, size: 1.6 };
    return null;
}

/** What the marker draws over `moment`'s target, and its shape: metres
 *  over the target's foot and across its ring. */
function readMarkerLook({ moment, crop, isSpot, isSign }: MarkerLookOptions): {
    image: string | undefined;
    label: string;
    height: number;
    size: number;
} {
    switch (moment) {
        case GuideMoment.AnotherCrop:
            return { ...readCount(crop), height: 2, size: 10 };
        case GuideMoment.NewPlot:
        case GuideMoment.VillagePlot:
            return signLook;
        case GuideMoment.Woodlot:
            if (isSign) return signLook;
            return isSpot
                ? {
                      image: goalPictures.tree,
                      label: "Tree",
                      height: 1.6,
                      size: 1.6,
                  }
                : { ...readCount(FarmItem.TreeSeed), height: 1.8, size: 1.6 };
        case GuideMoment.Barn:
            return { ...readCount(FarmItem.Egg), height: 1.8, size: 1.8 };
        //  Over the site's ridge, as the chain's marker stands over a
        //  house's.
        case GuideMoment.VillageBakery:
            return {
                image: goalPictures.bakery,
                label: "Bakery",
                height: 5.4,
                size: 2.4,
            };
        case GuideMoment.Larder:
            return { ...readCount(FarmItem.Flour), height: 2.4, size: 1.6 };
        //  Over Tobin's head, or over the post's roof once he is hired.
        case GuideMoment.Cart:
            return {
                image: goalPictures.cart,
                label: "Cart",
                height: 3.4,
                size: 1.8,
            };
        //  Over the board, as the chain's marker stands over the farm's.
        case GuideMoment.SpecialRequest:
            return { ...readCount(coinName), height: 4.6, size: 2.2 };
        //  Over the pier's head, beside the ship's order.
        case GuideMoment.Ship:
            return {
                image: goalPictures.ship,
                label: "Ship",
                height: 2.6,
                size: 2,
            };
        case GuideMoment.Sleep:
        case GuideMoment.Inn:
            return bedMarker;
        //  Over its sign, then over its roof, as wide as its front. The
        //  hill's two lessons never mark now.
        case GuideMoment.Hill:
        case GuideMoment.HillHouse:
        case GuideMoment.Home:
            return {
                image: goalPictures.cottage,
                label: "Home",
                height: 4.6,
                size: 3,
            };
        //  The cues but the house's have no marker; the rain and the
        //  board's line only speak.
        case GuideMoment.Rain:
        case GuideMoment.Neighbour:
        case GuideMoment.Plate:
        case GuideMoment.Book:
        case GuideMoment.Bag:
        case GuideMoment.Customers:
        case GuideMoment.Arrival:
        case GuideMoment.Snow:
        case GuideMoment.Store:
        case GuideMoment.Shops:
        case GuideMoment.Smith:
        case GuideMoment.Title:
        case GuideMoment.Run:
        case GuideMoment.FirstWood:
        case GuideMoment.ThoughtWake:
        case GuideMoment.ThoughtNearAxe:
        case GuideMoment.ThoughtFellOaks:
        case GuideMoment.ThoughtCraftWeapon:
        case GuideMoment.ThoughtTrainPost:
        case GuideMoment.ThoughtDodgeDummy:
        case GuideMoment.ThoughtTravelFarm:
        case GuideMoment.Dodge:
        case GuideMoment.Skills:
            return {
                image: canImage,
                label: "Watering can",
                height: 2.6,
                size: 1.8,
            };
    }
}

/** A moment's line, three to five words, who says it, and how far over
 *  their foot it stands, or null for a moment that says nothing. */
function readLine(moment: GuideMoment, crop: FarmItem) {
    switch (moment) {
        case GuideMoment.AnotherCrop:
            return {
                text: `${readCount(crop).label}? Choose them at the stake.`,
                height: 2.2,
            };
        case GuideMoment.Rain:
            return {
                text: "Rain waters the plots!",
                height: 2.2,
            };
        case GuideMoment.Neighbour:
            return {
                text: "Fill these, a neighbour comes!",
                height: 2.4,
            };
        default:
            return null;
    }
}

/** What `MomentLine` takes: the moment whose line a villager says now,
 *  or null for none. */
interface MomentLineProps {
    moment: GuideMoment | null;
}

/** The line `moment`'s villager says, over them, which speaks over the
 *  chain's own. */
export function MomentLine({ moment }: MomentLineProps) {
    const world = useWorld();
    const crop = farmCrops[useWorldRead(() => readMomentCrop(world))].item;
    const line = moment && readLine(moment, crop);
    const at = useWorldRead(() =>
        moment && line ? readFoot(findMomentSpeaker(world, moment)) : null,
    );
    if (!line || !at) return null;
    return (
        <Views>
            <Saying text={line.text} position={at} height={line.height} />
        </Views>
    );
}

/** Whether `moment` leads to what it fetches before its own place, whose
 *  marker draws the road, the sign, the bed or the good it stands over:
 *  the house's build, paid in stages, and the ship's goods. */
const isFetchingMoment = (moment: GuideMoment) =>
    moment === GuideMoment.Home || moment === GuideMoment.Ship;

/** What `moment`'s marker draws over `target` while it leads to what it
 *  fetches, or null where it draws its own look. */
export const readFetchedLook = (
    moment: GuideMoment,
    target: Entity,
    need: GuideNeed | undefined,
) => (isFetchingMoment(moment) ? readHomeMarkerLook(target, need) : null);

/** The marker's shape over a source of coins, as the chain's marker
 *  stands over the same places: a plot's wide ring, or the stall's. */
const coinSourceShapes = {
    plot: { height: 2, size: 10 },
    stall: { height: 3.2, size: 2 },
};

/** What `MomentMarker` and `MomentTarget` take: the moment that holds
 *  the marker, with what it stands over. */
interface MomentMarkerProps {
    marking: MarkingMoment;
}

/** The marker over the moment's thing, and the dog that leads to it. */
function MomentTarget({ marking }: MomentMarkerProps) {
    const { moment } = marking;
    const world = useWorld();
    const crop = farmCrops[useWorldRead(() => readMomentCrop(world))].item;
    const target = useWorldRead(() => {
        const { target: entity, need } = marking;
        return {
            at: readFoot(entity),
            isSpot: !!entity?.has(GatherableTrait),
            isSign: !!entity?.has(PatchSignTrait),
            isCoins: need === coinsNeed,
            isResting: !!marking.isResting,
            isPlot: !!entity?.has(PlotTrait),
            homeLook: entity ? readFetchedLook(moment, entity, need) : null,
            roadOffset: readRoadOffset(world, entity),
            //  Its own prompt names the thing, so the picture steps back
            //  and the ring stays, with no lead and no dog beside the
            //  player.
            isPressed: isPressedNow(world, entity),
        };
    });
    //  At a source of the coins a price lacks, the marker shows the coins,
    //  at a plot's or the stall's size.
    const { image, label, height, size } = target.isCoins
        ? {
              ...readCount(coinName),
              ...coinSourceShapes[target.isPlot ? "plot" : "stall"],
          }
        : (target.homeLook ??
          readMarkerLook({
              moment,
              crop,
              isSpot: target.isSpot,
              isSign: target.isSign,
          }));
    const tone = readMomentTone(moment);
    const { colour } = tone;
    const isUnderPlate = useIsUnderPlate(target.at, height);
    if (!target.at) return null;
    return (
        <>
            <GoalMarker
                position={target.at}
                image={image}
                label={label}
                height={height}
                size={size}
                colour={colour}
                resting={target.isResting}
                hidden={target.isPressed || isUnderPlate}
                className={
                    target.roadOffset &&
                    isMarkerOverCharacter(target.roadOffset, height)
                        ? "hidden"
                        : `${farmPromptClass} ${tone.cardClass} flex-row items-center gap-1 px-1 py-1`
                }
            >
                {tone.isStarred && !target.isResting && <MilestoneStar />}
            </GoalMarker>
            {!target.isResting && !target.isPressed && (
                <GoalLead target={target.at} near={size / 2 + 2} />
            )}
            {/*  A moment's lesson is the villager's or the plate's to say. */}
            {!target.isPressed && <GuideDog target={target.at} line={null} />}
        </>
    );
}

/** The keyboard key a cue shows under the corner: the action that opens
 *  the screen, and the screen's name. */
interface CueKeyHint {
    action: PageActionHandle;
    label: string;
}

/** A corner button a cue points at, and the key it shows, where it shows
 *  one. */
interface CueButton {
    ref: RefObject<Element | null>;
    keyHint?: CueKeyHint;
}

//  The book's cue shows no key: the ringed book button is the way in,
//  and "J Book" under the corner reads as a second label for it. The
//  bag's Tab shows, since no other screen names it.
/** The corner's buttons a cue points at, and the key each shows. */
const cueButtons: Partial<Record<GuideMoment, CueButton>> = {
    [GuideMoment.Book]: { ref: bookButtonRef },
    [GuideMoment.Bag]: {
        ref: bagButtonRef,
        keyHint: { action: farm.actions.toggleBag, label: "Bag" },
    },
};

/** The cap of `action`'s first key, such as `J` for `KeyJ`. */
export const readKeyCap = (action: PageActionHandle) =>
    (readBoundKeys(action)[0] ?? "").replace(/^(Key|Digit)/, "");

/** Ends `moment`'s cue once the screen it points at opens. The book's
 *  Goods list opens on bread, by its button or its key alike, as the
 *  cue's words promise. */
export function useEndOnOpen(moment: GuideMoment) {
    const world = useWorld();
    const isBookOpen = useBook((state) => state.isOpen);
    const bookTab = useBook((state) => state.tab);
    const isBagOpen = useIsBagOpen();
    //  The plate's press opens the road ahead, in the book.
    const isOpened =
        (moment === GuideMoment.Book && isBookOpen) ||
        (moment === GuideMoment.Plate &&
            isBookOpen &&
            bookTab === BookTab.Route) ||
        (moment === GuideMoment.Bag && isBagOpen);
    //  An opening while the cue shows ends it, never a screen already open
    //  as the cue comes: the book left open on the route from the plate's
    //  cue waits for the book's cue to be opened again.
    const lastRef = useRef({ moment, isOpened });
    useEffect(() => {
        const last = lastRef.current;
        lastRef.current = { moment, isOpened };
        if (last.moment !== moment || !isOpened || last.isOpened) return;
        //  The Goods list opens on bread instead; the route, or a good's
        //  own page, stays where it was asked to open.
        const { tab, good } = useBook.getState();
        if (moment === GuideMoment.Book && tab === BookTab.Goods && !good)
            openGoodPage(FarmItem.Bread);
        void sendCommand(world, farm.commands.endCue, { moment });
    }, [isOpened, moment, world]);
}

/** What `MomentPlate` takes: the moment on the plate. */
interface MomentPlateProps {
    moment: GuideMoment;
}

/** The moment on the goal plate, as its title and the picture of where
 *  it is done, which a press opens the route from; a cue's close; the ring on a
 *  corner button a cue points at, with its key under the corner; and
 *  the ring on the picker's card for the crop to sow while the player
 *  stands at a plot's sign. */
export function MomentPlate({ moment }: MomentPlateProps) {
    const world = useWorld();
    const chain = useMomentChain(moment);
    const crop = useWorldRead(() => readMomentCrop(world));
    const tone = readMomentTone(moment);
    const icon = readMomentIcon(chain);
    const { title } = readMomentWords(moment, farmCrops[crop].item);
    //  A window over the corner hides the ring, which draws over every
    //  panel.
    const isBookOpen = useBook((state) => state.isOpen);
    const isBagOpen = useIsBagOpen();
    const button = isBookOpen || isBagOpen ? undefined : cueButtons[moment];
    useEndOnOpen(moment);
    const isClosable = useWorldRead(() => isMomentClosable(world, moment));
    const isPad = usePreferredInput() === InputType.Gamepad;
    return (
        <Hud>
            {/*  The chain's plate's width rules, as its card takes them. */}
            <GoalColumnPanel
                className={`${tone.cardClass} flex-row items-start gap-1`}
                onClose={
                    isClosable
                        ? () =>
                              void sendCommand(world, farm.commands.endCue, {
                                  moment,
                              })
                        : undefined
                }
            >
                <GoalPlate
                    title={title}
                    badge={
                        <>
                            {tone.isStarred && <MilestoneStar />}
                            <MissionIcon piece={icon} />
                        </>
                    }
                    //  As the chain's plate does, a press opens the far goal.
                    onPress={openRoute}
                    pressLabel={routeLabel}
                />
            </GoalColumnPanel>
            {button && <HudMarker target={button.ref} />}
            {/*  Over the buttons it rings, as their key or the pad's
                 button; a phone taps the ringed button. */}
            {button?.keyHint && (
                <KeyHint
                    cap={
                        isPad ? (
                            <InputPrompt input={button.keyHint.action} />
                        ) : (
                            readKeyCap(button.keyHint.action)
                        )
                    }
                    label={button.keyHint.label}
                    className={
                        isPad ? "" : "max-sm:hidden pointer-coarse:hidden"
                    }
                />
            )}
            {moment === GuideMoment.AnotherCrop && (
                <HudMarker target={cropCards[cropChoices[crop]]} />
            )}
        </Hud>
    );
}

/** What `KeyHint` takes: the key's cap, or none for a touch screen's
 *  words alone, what it does, and classes merged over the plate's. */
interface KeyHintProps {
    cap?: ReactNode;
    label: string;
    className?: string;
}

/** A key's cap and what it does, on the farm's plate at the bottom right
 *  over the buttons. */
function KeyHint({ cap, label, className = "" }: KeyHintProps) {
    return (
        <Panel
            slot={Slot.BottomRight}
            order={bottomRightOrder.keyHint}
            variant={PanelVariant.Bare}
            className={`${farmPromptClass} w-max flex-row items-center gap-2 px-2 py-1 ${className}`}
        >
            {typeof cap === "string" ? (
                <Text as="kbd" size="sm" className={farmKeyCapClass}>
                    {cap}
                </Text>
            ) : (
                cap
            )}
            <Text className="text-inherit">{label}</Text>
        </Panel>
    );
}

/** A moment that holds the guide's marker: the marker over its thing. */
export function MomentMarker({ marking }: MomentMarkerProps) {
    return (
        <Views>
            <MomentTarget marking={marking} />
        </Views>
    );
}
