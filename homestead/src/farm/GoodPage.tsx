import {
    Button,
    ButtonVariant,
    Heading,
    Icon,
    Image,
    Row,
    Stack,
    Text,
    useWorldRead,
} from "@spawnite/engine";
import { ArrowLeft } from "lucide-react";
import { TrackButton, TrackPin, trackWords } from "./TrackButton";
import { m } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { WorkshopRecipe } from "../kits/diorama-village";
import {
    BookPlace,
    findGoodLock,
    findSaleLock,
    isGoodOpen,
    readGoodUses,
    readGoodWays,
    readLaterPrice,
    saleLockLines,
    workshopBookPlaces,
    type GoodLock,
    type GoodSource,
    type GoodWay,
    type RequestUse,
} from "./book";
import { BillCost } from "./BillCost";
import { bookListClass, BookRow } from "./BookRow";
import { BookTab, goBack, openBookTab } from "./bookStore";
import { readWorkshopBuildingId } from "./buildings";
import { cropsOnMap } from "./crops";
import { noPicture, readCount } from "./countLooks";
import { readStallPrice } from "./plot";
import { MineDoor } from "./mineRooms";
import { forgeOffers } from "./craftStreet";
import { forgePictures } from "./ForgePanel";
import { goalPictures } from "./goalPictures";
import { GoodButton } from "./GoodButton";
import { readCostLeft } from "./guide/buildCosts";
import {
    FarmItem,
    ItemGroup,
    itemGroupItems,
    itemGroupNames,
    itemNames,
} from "./items";
import { FarmMap, findMapBefore, isMapOpen, mapNames } from "./maps";
import { coinName } from "./Pickups";
import {
    farmRequestsByName,
    isRequestOpen,
    readWorkshopStage,
} from "./requests";
import { farmWorkshops } from "./workshops";
import { isMouthOpen } from "./mineDoors";
import { isFoundryOpen } from "./foundry";

/** Each place's picture and name on a way's line. */
const placeLooks: Record<BookPlace, { image: string; name: string }> = {
    [BookPlace.Plot]: { image: goalPictures.plot, name: "Plots" },
    [BookPlace.Orchard]: { image: goalPictures.orchard, name: "Orchard" },
    [BookPlace.Barn]: { image: goalPictures.barn, name: "Barn" },
    [BookPlace.Mill]: { image: goalPictures.mill, name: "Mill" },
    [BookPlace.Bakery]: { image: goalPictures.bakery, name: "Bakery" },
    [BookPlace.VillageBakery]: {
        image: goalPictures.bakery,
        name: "Village bakery",
    },
    [BookPlace.Oaks]: { image: goalPictures.tree, name: "Oaks" },
    [BookPlace.Boulders]: { image: goalPictures.pickaxe, name: "Boulders" },
    [BookPlace.Seams]: { image: goalPictures.ore, name: "Copper seams" },
    [BookPlace.Workings]: {
        image: goalPictures.ore,
        name: "The workings' seams",
    },
    [BookPlace.Drift]: { image: goalPictures.ore, name: "The drift's seams" },
    [BookPlace.Grotto]: {
        image: goalPictures.pickaxe,
        name: "The drift's grotto",
    },
    [BookPlace.Crystals]: {
        image: goalPictures.ore,
        name: "The gallery's crystals",
    },
    [BookPlace.Vein]: { image: goalPictures.ore, name: "The gallery's vein" },
    [BookPlace.Geodes]: { image: goalPictures.pickaxe, name: "Geodes" },
    [BookPlace.Caches]: { image: goalPictures.pickaxe, name: "Hidden caches" },
    [BookPlace.Stumps]: { image: goalPictures.axe, name: "Meadow stumps" },
    [BookPlace.Rocks]: { image: goalPictures.pickaxe, name: "Meadow rocks" },
    [BookPlace.Woodlot]: { image: goalPictures.tree, name: "Woodlot" },
    [BookPlace.SeedBin]: { image: goalPictures.stall, name: "Seed bin" },
};

/** The maps whose plots grow anything. */
const plotMaps = Object.values(FarmMap).filter(
    (map) => cropsOnMap[map].length > 0,
);

/** What a way's card calls its place: "Any plot" where every map's
 *  plots grow the good, else the map's plots, and a place on several
 *  maps, or one that gives otherwise on another, with its maps, "Oaks,
 *  farm and harbour". */
function readPlaceName({ place, sources, isSplit }: GoodWay) {
    const maps = new Set(sources.map(({ map }) => map));
    if (place !== BookPlace.Plot) {
        const { name } = placeLooks[place];
        return maps.size > 1 || isSplit
            ? `${name}, ${[...maps].map((map) => mapNames[map]).join(" and ")}`
            : name;
    }
    if (plotMaps.every((map) => maps.has(map))) return "Any plot";
    const [first] = maps;
    const name = first ? mapNames[first] : "";
    return `${name.charAt(0).toUpperCase()}${name.slice(1)} plots`;
}

/** How long a run of `source` takes, or how it comes, as a card reads it:
 *  seconds up to two minutes, then minutes, the barn's next dawn, once for
 *  the meadow's debris, and "1 in 2" for a drop by chance. */
function formatRunTime({ seconds, isOnce, chance }: GoodSource) {
    const time = isOnce
        ? "once"
        : seconds === null
          ? "at dawn"
          : seconds < 120
            ? `${seconds} s`
            : `${Math.round(seconds / 60)} min`;
    return chance === undefined
        ? time
        : `${time}, 1 in ${Math.round(1 / chance)}`;
}

const pictureClass = "[image-rendering:pixelated]";

/** The classes on a press that reads as a link in the book. */
const linkClass =
    "underline decoration-dotted underline-offset-4 hover:text-[#ffe08a] focus-visible:text-[#ffe08a]";

/** What `GoodCount` takes: the good, and how many. */
interface GoodCountProps {
    item: FarmItem;
    count: number;
}

/** A good a step takes: its picture, its name, which opens its page, and
 *  how many. */
function GoodCount({ item, count }: GoodCountProps) {
    const { image } = readCount(item);
    return (
        <Row gap="xs">
            <GoodButton
                item={item}
                className={`min-h-[44px] justify-start ${linkClass}`}
            >
                <Row gap="xs">
                    {image && (
                        <Image
                            src={image}
                            label=""
                            className={`size-6 shrink-0 ${pictureClass}`}
                        />
                    )}
                    <Text size="sm" className="font-bold text-inherit">
                        {itemNames[item].one}
                    </Text>
                </Row>
            </GoodButton>
            <Text size="sm" tabular className="font-bold text-[#ffe08a]">
                ×{count}
            </Text>
        </Row>
    );
}

/** The building each place stands for in the Buildings tab, where it is
 *  one. */
const placeBuildings: Partial<Record<BookPlace, string>> = {
    [BookPlace.Barn]: "barn",
    [BookPlace.Orchard]: "orchard",
    [BookPlace.Woodlot]: "plot:woodlot",
};
for (const [name, place] of Object.entries(workshopBookPlaces))
    placeBuildings[place] = readWorkshopBuildingId(name);

/** What `PlaceName` takes: the way whose place it names. */
interface PlaceNameProps {
    way: GoodWay;
}

//  Factoriopedia's machine on a recipe opens the machine's own entry, so
//  a building's name opens its entry on the Buildings tab, with its bill.
/** A way's place, its picture and its name, a press opening its entry
 *  on the Buildings tab where it is a building. */
function PlaceName({ way }: PlaceNameProps) {
    const name = readPlaceName(way);
    const face = (
        <Row gap="sm">
            <Image
                src={placeLooks[way.place].image}
                label=""
                className="size-6 shrink-0"
            />
            <Text size="sm" className="text-inherit">
                {name}
            </Text>
        </Row>
    );
    const building = placeBuildings[way.place];
    if (!building) return face;
    return (
        <Button
            variant={ButtonVariant.Plain}
            label={`${name}, building`}
            onPress={() => openBookTab(BookTab.Buildings, building)}
            className={`min-h-[44px] justify-start ${linkClass}`}
        >
            {face}
        </Button>
    );
}

/** What `WayRow` takes: one way the page's good comes. */
interface WayRowProps {
    way: GoodWay;
    good: FarmItem;
}

//  Factoriopedia's entry shows one step, each input a link, so a chain of
//  any depth reads by following the inputs.
/** One way a good comes, on one line: what a run takes, each opening its
 *  page, the place, and how long a run takes at the right, or its coins
 *  where the good is bought. */
function WayRow({ way, good }: WayRowProps) {
    const [source] = way.sources;
    //  A way in a room of the mine whose door stands shut says so, where
    //  the good comes another way already; a locked good's lock line says
    //  it once for the page.
    const shutDoor = useWorldRead((world) =>
        isGoodOpen(world, good) &&
        way.sources.every(
            ({ door }) => door !== undefined && !isMouthOpen(world, door),
        )
            ? (source?.door ?? null)
            : null,
    );
    const coin = readCount(coinName).image;
    const output = source?.output.count ?? 1;
    const gives =
        source?.upTo !== undefined && source.upTo > output
            ? `${output}–${source.upTo}`
            : output > 1
              ? `${output}`
              : null;
    return (
        <BookRow role="group" aria-label={readPlaceName(way)}>
            <Row gap="sm" className="min-w-0 flex-wrap">
                {source?.inputs.map(({ item, count }) => (
                    <GoodCount key={item} item={item} count={count} />
                ))}
                {source && source.inputs.length > 0 && (
                    <Text aria-hidden className="text-[#ffe08a]">
                        →
                    </Text>
                )}
                <PlaceName way={way} />
                {gives && (
                    <Text
                        size="sm"
                        tabular
                        className="font-bold text-[#ffe08a]"
                    >
                        ×{gives}
                    </Text>
                )}
            </Row>
            {/*  On the place's own line where the row wraps on a phone. */}
            <Row gap="xs" className="min-h-[44px] shrink-0 self-end">
                {source?.coins !== undefined ? (
                    <>
                        {coin && (
                            <Image
                                src={coin}
                                label="Coins"
                                className={`size-5 ${pictureClass}`}
                            />
                        )}
                        <Text size="sm" tabular className="text-[#ffe08a]">
                            {source.coins}
                        </Text>
                    </>
                ) : shutDoor ? (
                    <LockTitle>Open {mouthNames[shutDoor]}</LockTitle>
                ) : (
                    source && (
                        <Text
                            size="sm"
                            tabular
                            className="text-inherit opacity-80"
                        >
                            {formatRunTime(source)}
                        </Text>
                    )
                )}
            </Row>
        </BookRow>
    );
}

/** What `WorkshopLock` takes: the workshop not built. */
interface WorkshopLockProps {
    workshop: WorkshopRecipe;
}

/** A workshop a locked good waits on, on one line: its build at the
 *  left, and what its site still takes at the right. */
function WorkshopLock({ workshop }: WorkshopLockProps) {
    const stage = useWorldRead((world) =>
        readWorkshopStage(world, workshop.name),
    );
    const place = workshopBookPlaces[workshop.name];
    const name = place ? placeLooks[place].name : workshop.name;
    //  The bill is what every stage left takes together, so the line
    //  names them, and a site's plate, which shows one stage's share,
    //  reads as part of the same price.
    const stages = workshop.buildStages ?? 1;
    const left = stages - stage;
    const leftWords =
        stages === 1
            ? ""
            : left === stages
              ? ` in ${stages} stages`
              : `, ${left} ${left === 1 ? "stage" : "stages"} left`;
    return (
        <BookRow>
            <LockTitle>{`Build the ${name.toLowerCase()}${leftWords}`}</LockTitle>
            <BillCost bill={readCostLeft(workshop, stage)} />
        </BookRow>
    );
}

/** A lock line's words after the lock. */
function LockTitle({ children }: { children: ReactNode }) {
    return (
        <Row gap="sm" className="min-w-0">
            <Icon name="lock" className="size-4 shrink-0 text-[#ffe08a]" />
            <Text size="sm" className="text-inherit">
                {children}
            </Text>
        </Row>
    );
}

/** What `LockRow` takes: what the good waits on. */
interface LockRowProps {
    lock: GoodLock;
}

/** What a locked good waits on first, on one line: the workshop to
 *  build with its bill, or the map whose chapter opens the shut road. */
function LockRow({ lock }: LockRowProps) {
    const workshop =
        lock.workshop !== undefined &&
        farmWorkshops.find(({ name }) => name === lock.workshop);
    if (workshop) return <WorkshopLock workshop={workshop} />;
    if (lock.door)
        return (
            <BookRow justify="start">
                <LockTitle>Open {mouthNames[lock.door]}</LockTitle>
            </BookRow>
        );
    return lock.map ? <MapLock map={lock.map} /> : null;
}

/** Each mine mouth as a locked good names it. */
const mouthNames: Record<MineDoor, string> = {
    [MineDoor.West]: "the mine's west mouth",
    [MineDoor.Main]: "the mine's main mouth",
    [MineDoor.Ledge]: "the mine's ledge mouth",
};

/** What `MapLock` takes: the map whose road is shut. */
interface MapLockProps {
    map: FarmMap;
}

/** A shut map's lock line: the map whose chapter opens its road, or, for
 *  the mine's inside once the mine is open, its entrance. */
function MapLock({ map }: MapLockProps) {
    const words = useWorldRead((world) => {
        if (map === FarmMap.MineInside && isMapOpen(world, FarmMap.Mine))
            return "Open a mine entrance";
        const before = findMapBefore(map);
        return before ? `After the ${mapNames[before]}` : null;
    });
    if (!words) return null;
    return (
        <BookRow justify="start">
            <LockTitle>{words}</LockTitle>
        </BookRow>
    );
}

/** What `UseChip` takes: its picture and its words. */
interface UseChipProps {
    image?: string;
    label: string;
}

/** One thing a good goes into, on a chip. */
function UseChip({ image, label }: UseChipProps) {
    return (
        <Row gap="xs" className="min-h-[44px] rounded-md bg-black/25 px-2 py-1">
            {image && (
                <Image
                    src={image}
                    label=""
                    className={`size-6 shrink-0 ${pictureClass}`}
                />
            )}
            <Text size="sm" className="text-inherit">
                {label}
            </Text>
        </Row>
    );
}

/** What `UsesRow` takes: the page's good. */
export interface UsesRowProps {
    good: FarmItem;
}

/** What the good is made into on the maps the player has opened, as
 *  chips: other goods, each opening its page, the smith's tools, and the
 *  ships. */
export function UsesRow({ good }: UsesRowProps) {
    const openMaps = useWorldRead((world) =>
        Object.values(FarmMap).filter((map) => isMapOpen(world, map)),
    );
    const uses = readGoodUses(good, {
        isFoundryOpen: useWorldRead(isFoundryOpen),
        productionMaps: openMaps,
    });
    const { goods } = uses;
    //  The smith's forge and the ships both stand at the harbour.
    const isHarbourOpen = openMaps.includes(FarmMap.Harbour);
    const tools = isHarbourOpen ? uses.tools : [];
    const isShipped = isHarbourOpen && uses.isShipped;
    if (goods.length === 0 && tools.length === 0 && !isShipped) return null;
    return (
        <BookRow justify="start" className="flex-wrap">
            {goods.map((item) => (
                <GoodButton key={item} item={item} className="min-h-[44px]">
                    <UseChip
                        image={readCount(item).image}
                        label={itemNames[item].one}
                    />
                </GoodButton>
            ))}
            {tools.map((tool) => (
                <UseChip
                    key={tool}
                    image={forgePictures[tool]}
                    label={forgeOffers[tool].name}
                />
            ))}
            {isShipped && <UseChip image={goalPictures.ship} label="Ships" />}
        </BookRow>
    );
}

/** What `OrderRow` takes: the request. */
interface OrderRowProps {
    request: RequestUse;
}

/** One order that asks for the good: who wants how many of each good at
 *  the left, with the map they ask on where it is not the farm, the
 *  amounts in the accent apart from the name, and its pay at the right. */
function OrderRow({ request }: OrderRowProps) {
    const { giver, items, coins, map } = request;
    //  The farm's board is the one a new player knows, so it goes unnamed.
    const asker =
        map === FarmMap.Farm ? giver : `${giver} at the ${mapNames[map]}`;
    const coin = readCount(coinName).image;
    return (
        <Row
            gap="sm"
            justify="between"
            role="group"
            aria-label={`${giver}'s order`}
            className="min-w-0"
        >
            <Row gap="sm" className="min-w-0 flex-wrap">
                <Text className="text-inherit">{asker} wants</Text>
                {items.map(({ item, count }) => (
                    <Row key={item} gap="xs">
                        <Image
                            src={readCount(item).image ?? noPicture}
                            label={itemNames[item].many}
                            className={`size-5 ${pictureClass}`}
                        />
                        <Text tabular className="font-bold text-[#ffe08a]">
                            {count}
                        </Text>
                    </Row>
                ))}
            </Row>
            <Row gap="xs" className="shrink-0">
                {coin && (
                    <Image
                        src={coin}
                        label="Coins"
                        className={`size-5 ${pictureClass}`}
                    />
                )}
                <Text tabular className="font-bold text-[#ffe08a]">
                    {coins}
                </Text>
            </Row>
        </Row>
    );
}

/** What `OrdersRow` takes: the page's good. */
export interface OrdersRowProps {
    good: FarmItem;
}

//  Stardew Valley's and Hay Day's item cards give the one thing worth
//  knowing about selling a good, so the page shows the best paying order
//  alone and keeps the rest a press away.
/** The best paying order on an open map's board that asks for the good,
 *  then a press that opens the rest under it, best first. */
export function OrdersRow({ good }: OrdersRowProps) {
    const { requests } = readGoodUses(good, {
        isFoundryOpen: useWorldRead(isFoundryOpen),
    });
    const open = useWorldRead((world) =>
        requests.flatMap(({ name }) => {
            const request = farmRequestsByName.get(name);
            return request && isRequestOpen(world, request) ? [name] : [];
        }),
    );
    const [best, ...rest] = requests.filter(({ name }) => open.includes(name));
    const [isOpen, setIsOpen] = useState(false);
    const moreRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (isOpen) moreRef.current?.focus();
    }, [isOpen]);
    if (!best) return null;
    return (
        <Stack gap="none" align="stretch" className="pt-[18px] pb-[11px]">
            <OrderRow request={best} />
            {rest.length > 0 &&
                (isOpen ? (
                    <m.div
                        //  The press's button goes as the rest show, so
                        //  the keyboard lands on them, as the engine's
                        //  Button holds no expanded state to keep it.
                        ref={moreRef}
                        role="group"
                        aria-label="More orders"
                        tabIndex={-1}
                        initial={{ height: 0 }}
                        animate={{ height: "auto" }}
                        transition={{
                            type: "spring",
                            stiffness: 420,
                            damping: 32,
                        }}
                        className="flex flex-col gap-[11px] overflow-hidden pt-[11px] outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-[#ffe08a]"
                    >
                        {rest.map((request) => (
                            <OrderRow key={request.name} request={request} />
                        ))}
                    </m.div>
                ) : (
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={() => setIsOpen(true)}
                        className="mt-1 min-h-0 self-start p-0 text-sm text-[#ffe08a] pointer-coarse:min-h-[44px]"
                    >
                        {`${rest.length} more ${rest.length === 1 ? "order" : "orders"}`}
                    </Button>
                ))}
        </Stack>
    );
}

/** What `GoodPrice` and `GoodWays` take: the page's good. */
export interface GoodFactsProps {
    good: FarmItem;
}

/** What the stall pays for one of the good, with a lock where the sale
 *  waits, or that the stall buys none. */
export function GoodPrice({ good }: GoodFactsProps) {
    const price = useWorldRead((world) => readStallPrice(world, good));
    const saleLock = useWorldRead((world) => findSaleLock(world, good));
    //  A sale that waits shows its price with the lock, as a locked good
    //  shows its row.
    const shownPrice = price ?? (saleLock ? readLaterPrice(good) : undefined);
    const coin = readCount(coinName).image;
    if (shownPrice === undefined)
        return (
            <Text size="sm" className="text-inherit opacity-80">
                {`The stall doesn't buy ${itemNames[good].many.toLowerCase()}`}
            </Text>
        );
    return (
        <Row gap="xs">
            {coin && (
                <Image
                    src={coin}
                    label="Coins"
                    className={`size-6 ${pictureClass}`}
                />
            )}
            <Text tabular className="text-lg font-bold text-[#ffe08a]">
                {shownPrice}
            </Text>
            {saleLock && (
                <Icon
                    name="lock"
                    label="Locked"
                    className="size-4 shrink-0 text-[#ffe08a]"
                />
            )}
        </Row>
    );
}

/** Each way the good comes, what a locked good waits on, and the one
 *  thing a sale that waits waits on. */
export function GoodWays({ good }: GoodFactsProps) {
    const lock = useWorldRead((read) => findGoodLock(read, good));
    const saleLock = useWorldRead((world) => findSaleLock(world, good));
    return (
        <>
            {readGoodWays(good).map((way) => (
                //  By the row's name: a split place has a row for each map.
                <WayRow key={readPlaceName(way)} good={good} way={way} />
            ))}
            {lock && <LockRow lock={lock} />}
            {saleLock && (
                <BookRow justify="start">
                    <LockTitle>{saleLockLines[saleLock]}</LockTitle>
                </BookRow>
            )}
        </>
    );
}

/** What `GoodPage` takes: the good. */
export interface GoodPageProps {
    good: FarmItem;
}

//  Factoriopedia's entry names an item, then how it is made and what it
//  goes into, each a link, and a back arrow walks the links back.
/** A good's page in the book, as one open list: its name, price and
 *  group, each way it comes, what a locked good waits on, what it is
 *  made into, and the best paying order. */
export function GoodPage({ good }: GoodPageProps) {
    const { image } = readCount(good);
    const name = itemNames[good];
    const group = Object.values(ItemGroup).find((each) =>
        itemGroupItems[each].includes(good),
    );
    return (
        <Stack gap="none" align="stretch" className={`w-full ${bookListClass}`}>
            <Row gap="sm" className="flex-wrap pb-[11px]">
                <Button
                    variant={ButtonVariant.Plain}
                    label="Back"
                    onPress={goBack}
                    className="size-[44px] shrink-0 p-0"
                >
                    <Icon
                        name={ArrowLeft}
                        className="size-[20px] text-inherit"
                    />
                </Button>
                {image && (
                    <Image
                        src={image}
                        label=""
                        className={`size-[40px] ${pictureClass}`}
                    />
                )}
                <Heading
                    level={3}
                    className="text-xl font-bold tracking-normal text-inherit"
                >
                    {name.one}
                </Heading>
                <GoodPrice good={good} />
                {group && (
                    <Text
                        size="sm"
                        className="rounded-md bg-black/25 px-2 py-0.5 text-inherit opacity-80"
                    >
                        {itemGroupNames[group]}
                    </Text>
                )}
            </Row>
            <GoodWays good={good} />
            <TrackButton
                item={good}
                className="my-1 self-start gap-2 px-0 font-bold"
            >
                <TrackPin item={good} />
                {trackWords}
            </TrackButton>
            <UsesRow good={good} />
            <OrdersRow good={good} />
        </Stack>
    );
}
