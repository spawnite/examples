import {
    Button,
    ButtonVariant,
    Counter,
    engineActions,
    Image,
    Modal,
    ModalVariant,
    Row,
    sendCommand,
    Stack,
    Text,
    useAction,
    useTrait,
    useWorld,
} from "@spawnite/engine";
import { createQuery, readEach, type World } from "@spawnite/engine/core";
import {
    GatherableKind,
    SleepPhase,
    sleeps,
    SleepTrait,
    WorkshopMachine,
    WorkshopTrait,
} from "../kits/diorama-village";
import { readCount } from "./countLooks";
import { drawPicture, goalPictures } from "./goalPictures";
import { compareItems, itemNames, listItemCounts } from "./items";
import { coinName, reputationName } from "./Pickups";
import { jobHours } from "./days";
import { formatHour } from "./HarbourQuay";
import { blockLines } from "./JobPrompt";
import { JobHeldTrait, JobTrait, VillagerJob } from "./jobs";
import { NightSky } from "./NightSky";
import {
    countUp,
    NightReportTrait,
    shareCoins,
    type DayTally,
    type ItemCounts,
    type NightRun,
} from "./tally";
import { readVillagerLook, VillagerFace } from "./VillagerFace";
import { findStandingVillager, villagerJobs } from "./villagerJobs";
import { farmWorkshops, readWorkshopTitle } from "./workshops";
import {
    FarmCalendarTrait,
    FarmWeather,
    readSeason,
    weatherRules,
} from "./weather";
import { cardButtonClass } from "./WelcomeBack";

//  Stardew Valley's shipping screen and Hay Day's and Township's daily
//  summaries each lead with the money, then what earned it; an idle
//  game's "while you were away" card adds who did the work. This card
//  takes that order: the coins the farm made as one number, a bar split
//  by what earned them with a chip for each share, a row for each
//  villager who worked, then one quiet row of what the night ran but
//  sold nothing of, over the new day and its weather.

/** The card's pictures where no item's fits, in the goal card's flat
 *  outline. */
const nightPictures = {
    /** A card pinned to the board, for the requests filled. */
    request: drawPicture(
        `<rect x="7" y="6" width="18" height="22" rx="1"/><circle cx="16" cy="6" r="2.5" fill="#e2574c"/><path d="M11 14 H21 M11 19 H21 M11 24 H17" fill="none"/>`,
    ),
    /** An oak, for a tree grown back. */
    tree: drawPicture(
        `<path d="M14 29 V19 H18 V29 Z" fill="#8a5a32"/><circle cx="16" cy="12" r="9" fill="#6aa84f"/>`,
    ),
    /** A boulder, for one grown back. */
    boulder: drawPicture(
        `<path d="M4 26 L8 15 L15 10 L23 12 L28 20 L27 26 Z" fill="#a8a29a"/>`,
    ),
};

/** Each weather's picture: the sun, a rain cloud or a snow cloud. */
const weatherPictures: Record<FarmWeather, string> = {
    [FarmWeather.Clear]: drawPicture(
        `<circle cx="16" cy="16" r="6" fill="#ffd36a"/><path d="M16 3 V7 M16 25 V29 M3 16 H7 M25 16 H29 M7 7 L10 10 M22 22 L25 25 M7 25 L10 22 M22 10 L25 7" fill="none" stroke="#ffd36a" stroke-width="2.5"/>`,
    ),
    [FarmWeather.Rain]: drawPicture(
        `<path d="M8 19 A5 5 0 0 1 9 9 A7 7 0 0 1 22 8 A5 5 0 0 1 25 19 Z" fill="#c8d3e0"/><path d="M11 23 L9 28 M17 23 L15 28 M23 23 L21 28" fill="none" stroke="#5a8bd8"/>`,
    ),
    [FarmWeather.Snow]: drawPicture(
        `<path d="M8 19 A5 5 0 0 1 9 9 A7 7 0 0 1 22 8 A5 5 0 0 1 25 19 Z" fill="#c8d3e0"/><g fill="#fff1cf" stroke="none"><circle cx="10" cy="25" r="2"/><circle cx="16" cy="28" r="2"/><circle cx="22" cy="25" r="2"/></g>`,
    ),
};

const regrownPictures: Record<
    GatherableKind,
    { image: string; label: string }
> = {
    [GatherableKind.Tree]: {
        image: nightPictures.tree,
        label: "Oaks grown back",
    },
    [GatherableKind.Boulder]: {
        image: nightPictures.boulder,
        label: "Boulders grown back",
    },
};

/** What the night ran of each kind of goods, and what a reader hears
 *  after each good's name. */
const nightGoodsKinds = [
    ["ripened", "ripe"],
    ["fruit", "on the trees"],
    ["laid", "at the barn"],
    ["made", "made"],
    ["carted", "carted to the larder"],
] as const satisfies readonly (readonly [keyof NightRun, string])[];

/** Every good the night ran, whatever brought it, in the order every
 *  list of stock takes; a good brought two ways shows each, in the
 *  order of `nightGoodsKinds`. */
const listNightGoods = (run: NightRun) =>
    nightGoodsKinds
        .flatMap(([kind, says]) =>
            listItemCounts(run[kind]).map((good) => ({ ...good, says })),
        )
        .sort((a, b) => compareItems(a.item, b.item));

/** Whether any of `counts` is above none. */
const isNonempty = (counts: object) =>
    Object.values(counts).some((count) => count > 0);

//  Stardew's report is a framed page of its own rather than a prompt's
//  plate, so the card takes the world map's wooden frame: a dark outline,
//  a wood band with a straw rim and a darker lower lip, and a brass stud
//  at each corner, round a solid dark page with the prompts' straw edge.
/** The wooden frame round the night report's page. */
const reportFrameClass =
    "relative w-full rounded-lg border-2 border-[#1a0f08] bg-[#8a5a2b] p-2 shadow-[inset_0_0_0_2px_#c99a4a,inset_0_-3px_0_2px_#6b4220,0_4px_0_#1a0f08]";
//  On a screen as short and wide as a phone held sideways, the report's
//  money and its villagers stand side by side, so the card fits with no
//  scroll; a narrow screen keeps the one column whatever its height.
//  Tailwind finds a class only written out whole, so each one is.
/** The two columns under the header on a short screen; elsewhere they
 *  leave no box, so each part stands in the page's one column. */
const reportColumnsClass =
    "contents [@media(max-height:480px)_and_(min-width:600px)]:flex [@media(max-height:480px)_and_(min-width:600px)]:gap-4";
const reportColumnClass =
    "contents [@media(max-height:480px)_and_(min-width:600px)]:flex [@media(max-height:480px)_and_(min-width:600px)]:min-w-0 [@media(max-height:480px)_and_(min-width:600px)]:flex-1 [@media(max-height:480px)_and_(min-width:600px)]:gap-2";
/** The page inside the frame. */
const reportPageClass =
    "rounded-md border-2 border-[#c99a4a] bg-[#2a1a10] text-[#fff1cf] shadow-[inset_0_2px_0_#00000066]";
/** A brass stud in the frame's wood band: a gold pixel square in a dark
 *  rim. */
const studPicture = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" shape-rendering="crispEdges"><rect width="8" height="8" fill="#1a0f08"/><rect x="1" y="1" width="6" height="6" fill="#ffe08a"/></svg>',
)}`;
/** A stud's size and place, by one of `frameStuds`. */
const studClass = "absolute size-2";
/** Where each stud stands, in the middle of the band at its corner. */
const frameStuds = [
    "top-0.5 left-0.5",
    "top-0.5 right-0.5",
    "bottom-0.5 left-0.5",
    "right-0.5 bottom-0.5",
] as const;

/** The gold every coin on the card is set in, as the corner's coins. */
const coinClass = "text-[#ffe08a]";

//  Bright enough on the dark plate, and apart from each other at a
//  glance; a morning of more shares than colours repeats them, which the
//  chips under the bar still tell apart.
/** The bar's colours, one for each share in turn. */
const shareColors = [
    "#ffd36a",
    "#8fc46a",
    "#6fb0e0",
    "#e2847c",
    "#b59ad8",
    "#f0a048",
    "#5cc2a8",
    "#e8d8b0",
] as const;

/** One share of the morning's coins: what earned it, its picture, and the
 *  colour it takes in the bar. */
interface CoinShare {
    key: string;
    coins: number;
    color: string;
    picture: { image: string | undefined; label: string };
}

/** What each villager's job did since the last wake: the night's
 *  skipped hours and what it stacked or sold while the player played, as
 *  one run. */
export function readWorked(day: DayTally, night: NightRun): NightRun {
    const stacked = { ...night.stacked };
    const earned = { ...night.earned };
    for (const job of Object.values(VillagerJob)) {
        const goods = day.jobGoods[job];
        if (goods && isNonempty(goods)) {
            const counts = { ...stacked[job] };
            for (const { item, count } of listItemCounts(goods))
                countUp(counts, item, count);
            stacked[job] = counts;
        }
        const coins = day.jobCoins[job] ?? 0;
        if (coins > 0) countUp(earned, job, coins);
    }
    return { ...night, stacked, earned };
}

/** The morning's coins, the largest good's first: each good's, whoever
 *  sold it, the day's and the night's, then the requests', then the rest
 *  of the ship's, which its full-ship bonus is, so the shares add up to
 *  the number the card leads with. Who sold what is the villagers' rows'
 *  to say. */
export function listCoinShares(day: DayTally, night: NightRun): CoinShare[] {
    const goodsCoins = { ...day.goodsCoins };
    let rest = day.saleCoins + day.shipCoins;
    //  A night's sale keeps its coins by the job, so they are shared out
    //  over the goods it sold, as a ship's load is; coins with no good
    //  worth a share fall to the rest.
    for (const job of Object.values(VillagerJob)) {
        const coins = night.earned[job] ?? 0;
        if (coins <= 0) continue;
        const sold = night.stacked[job] ?? {};
        const goods = listItemCounts(sold);
        const shares =
            goods.length === 1 && goods[0]
                ? { [goods[0].item]: coins }
                : shareCoins(sold, coins);
        rest += coins;
        for (const { item, count } of listItemCounts(shares)) {
            countUp(goodsCoins, item, count);
            rest -= count;
        }
    }
    const shares: Omit<CoinShare, "color">[] = listItemCounts(goodsCoins)
        .sort((a, b) => b.count - a.count)
        .map(({ item, count }) => ({
            key: item,
            coins: count,
            picture: {
                image: readCount(item).image,
                label: `Coins from ${itemNames[item].many}`,
            },
        }));
    if (day.fillCoins > 0)
        shares.push({
            key: "requests",
            coins: day.fillCoins,
            picture: {
                image: nightPictures.request,
                label: "Coins from requests",
            },
        });
    for (const visits of Object.values(day.bakery)) rest += visits?.coins ?? 0;
    for (const coins of Object.values(day.goodsCoins)) rest -= coins;
    //  ponytail: a tally saved before it kept each good's coins counts
    //  them all here, as coins earned; the next day's is whole. One loaded
    //  mid-day and sold from after calls it the bonus.
    if (rest > 0)
        shares.push({
            key: "rest",
            coins: rest,
            picture:
                day.shipCoins > 0 && isNonempty(day.goodsCoins)
                    ? { image: goalPictures.ship, label: "Ship's bonus" }
                    : { ...readCount(coinName), label: "Coins earned" },
        });
    return shares.map((share, index) => ({
        ...share,
        color: shareColors[index % shareColors.length] ?? shareColors[0],
    }));
}

// ponytail: the engine's Bar fills one value; a bar split into shares,
// as a creator's results or a budget screen would want, is no engine
// piece yet, so this one is drawn from rows.
/** The bar the morning's coins split into, each share as wide as its
 *  coins; one picture to a reader, who hears each share's chip. */
function CoinBar({ shares }: { shares: CoinShare[] }) {
    return (
        <Row
            role="img"
            aria-label="Coins by what earned them"
            gap="none"
            align="stretch"
            className="h-3 w-full gap-0.5 overflow-hidden rounded-full bg-[#1a0f08]"
        >
            {shares.map(({ key, coins, color }) => (
                <Row
                    key={key}
                    //  Its own colour and nothing in it, which a Row hides unless told.
                    className="min-w-1 empty:flex"
                    style={{
                        flexGrow: coins,
                        flexBasis: 0,
                        backgroundColor: color,
                    }}
                >
                    {null}
                </Row>
            ))}
        </Row>
    );
}

/** A coin number: the coin's picture, then the number in gold, so no
 *  reader takes it for a count. */
function Coins({
    label,
    value,
    size = "base",
}: {
    label: string;
    value: number | string;
    size?: "sm" | "base";
}) {
    return (
        <Counter
            {...readCount(coinName)}
            label={label}
            value={value}
            size={size}
            classNames={{
                root: "gap-1",
                icon: size === "base" ? "sm:size-6" : undefined,
                value: `font-semibold ${coinClass} ${size === "base" ? "sm:text-lg" : ""}`,
            }}
        />
    );
}

/** What earned a share, then its coins, over its colour in the bar. A
 *  reader hears the picture's label, then the number. */
function ShareCoins({
    color,
    image,
    label,
    value,
}: {
    color?: string;
    image: string | undefined;
    label: string;
    value: number | string;
}) {
    return (
        //  The colour under it ties the chip to its share of the bar.
        <Row
            gap="xs"
            align="center"
            className="border-b-[3px] border-transparent pb-0.5"
            style={{ borderColor: color }}
        >
            {image ? (
                <Image src={image} label={label} className="size-6 sm:size-8" />
            ) : (
                <Text size="sm" className="text-inherit">
                    {label}
                </Text>
            )}
            <Coins label="" value={value} />
        </Row>
    );
}

/** A count's look: a "×" before it and a lighter weight than a coin's
 *  gold, so 60 corn never reads as 60 coins. */
const countClassNames = {
    root: "gap-1",
    value: "text-sm opacity-85",
};

/** What `ItemCounters` takes. */
export interface ItemCountersProps {
    counts: ItemCounts;
    /** What a reader hears after each item's name, such as "sold". */
    says: string;
    /** @defaultValue `"base"` */
    size?: "sm" | "base";
}

/** One counter for each item `counts` holds. */
export function ItemCounters({
    counts,
    says,
    size = "base",
}: ItemCountersProps) {
    return listItemCounts(counts).map(({ item, count }) => (
        <Counter
            key={item}
            image={readCount(item).image}
            label={`${itemNames[item].many} ${says}`}
            value={`×${count}`}
            size={size}
            classNames={countClassNames}
        />
    ));
}

/** Whether `run` ran nothing worth a row. */
export const isNightRunEmpty = (run: NightRun) =>
    !isNonempty(run.ripened) &&
    !isNonempty(run.made) &&
    !isNonempty(run.regrown) &&
    !isNonempty(run.laid) &&
    !isNonempty(run.fruit) &&
    !isNonempty(run.carted) &&
    !Object.values(run.stacked).some((counts) => isNonempty(counts));

/** What `VillagerRow` takes. */
interface VillagerRowProps {
    job: VillagerJob;
    counts: ItemCounts;
    /** The coins the job's sales paid. */
    coins: number;
}

//  Graveyard Keeper's and Stardew Valley's helpers leave their work
//  unsigned; here each villager's goods carry the villager's face, so the
//  player sees who made what.
/** One villager's row: their face, the goods their job stacked or sold,
 *  and the coins its sales paid. */
function VillagerRow({ job, counts, coins }: VillagerRowProps) {
    const says =
        villagerJobs[job].outlet.crateRoom === null ? "sold" : "stacked";
    const { name } = readVillagerLook(job);
    return (
        <Row gap="base" align="center" className="w-full">
            <VillagerFace job={job} size={40} className="shrink-0" />
            {/*  Shrinks and wraps on a narrow card, so the coins keep
                 their own place at the end. */}
            <Row gap="base" align="center" className="min-w-0 flex-wrap">
                <ItemCounters counts={counts} says={`${name} ${says}`} />
            </Row>
            {coins > 0 && (
                <Row className="ml-auto">
                    <Coins label={`Coins ${name} earned`} value={coins} />
                </Row>
            )}
        </Row>
    );
}

/** A row for each villager whose job stacked or sold goods in `run`, in
 *  the jobs' order, with the coins its sales paid. */
export function VillagerRows({ run }: { run: NightRun }) {
    return Object.values(VillagerJob).map((job) => {
        const counts = run.stacked[job];
        return (
            counts &&
            isNonempty(counts) && (
                <VillagerRow
                    key={job}
                    job={job}
                    counts={counts}
                    coins={run.earned[job] ?? 0}
                />
            )
        );
    });
}

/** What `findBatchWaiting` reads: each workshop with its record. */
const heldWorkshops = createQuery(WorkshopTrait, JobHeldTrait);

/** The workshops where a batch of Hazel's stands for her to take out,
 *  ready or still at work, in the farm's order. */
function listBatchesWaiting(world: World) {
    const found = new Set<string>();
    readEach(world, heldWorkshops, ([record, held], workshop) => {
        if (held.job !== VillagerJob.Farm || record.units <= 0) return;
        if (workshop.has(WorkshopMachine.is.idle)) return;
        found.add(readWorkshopTitle(record.recipe));
    });
    return farmWorkshops
        .map(({ name }) => name)
        .filter((name) => found.has(name));
}

//  Stardew Valley's report leaves an idle helper out; here Hazel shows
//  even with nothing stacked, so an empty bread crate at the wake reads
//  as her hours or her wait, not as bread gone missing.
/** Hazel's row when she holds her job and the night stacked nothing of
 *  hers: what she waits on, in her prompt's words, else her hours, and
 *  where a batch of hers waits. */
function HazelRestRow({ night }: { night: NightRun }) {
    const world = useWorld();
    const job = VillagerJob.Farm;
    if (isNonempty(night.stacked[job] ?? {})) return null;
    const held = findStandingVillager(world, job)?.get(JobTrait);
    if (!held) return null;
    const why = held.blocked
        ? `${blockLines[held.blocked]}.`
        : `Works ${formatHour(jobHours.start)} to ${formatHour(jobHours.end)}.`;
    const workshops = listBatchesWaiting(world);
    const where = workshops.map((workshop) => `the ${workshop}`).join(" and ");
    const waiting =
        workshops.length > 1
            ? ` Her batches wait in ${where}.`
            : workshops.length === 1
              ? ` Her batch waits in ${where}.`
              : "";
    const { name } = readVillagerLook(job);
    return (
        <Row gap="base" align="center" className="w-full">
            <VillagerFace job={job} size={40} className="shrink-0" />
            <Text size="sm" className="min-w-0 text-inherit">
                {`${name}: ${why}${waiting}`}
            </Text>
        </Row>
    );
}

/** What a run of the farm's timers ran but sold nothing of, one counter
 *  for each count: the crops ripe, the goods made, the barn's eggs and
 *  milk, the orchard's fruit, the bread Tobin's cart carried to the
 *  larder, and the trees and boulders grown back. */
export function NightGoodsCounters({
    run,
    size = "base",
}: {
    run: NightRun;
    size?: "sm" | "base";
}) {
    return (
        <>
            {listNightGoods(run).map(({ item, count, says }) => (
                <Counter
                    key={`${item} ${says}`}
                    image={readCount(item).image}
                    label={`${itemNames[item].many} ${says}`}
                    value={`×${count}`}
                    size={size}
                    classNames={countClassNames}
                />
            ))}
            {Object.values(GatherableKind).map((kind) => {
                const count = run.regrown[kind] ?? 0;
                return (
                    count > 0 && (
                        <Counter
                            key={kind}
                            {...regrownPictures[kind]}
                            value={`×${count}`}
                            size={size}
                            classNames={countClassNames}
                        />
                    )
                );
            })}
        </>
    );
}

/** The night's report over the morning's dark, in the order the money
 *  leads: the day and its weather beside the coins the farm made, the bar
 *  of what earned them with a chip for each good, the requests' coins and
 *  reputation and the ship's bonus, a row for each villager who worked,
 *  and one quiet row of what the night ran but sold nothing of. It stands in the
 *  engine's modal over the farm's night sky, which covers the HUD. The wake button,
 *  a click beside the card, the interact key or the report's seconds wake
 *  the farmer. */
export function NightReport() {
    const world = useWorld();
    const report = useTrait(world, NightReportTrait);
    const calendar = useTrait(world, FarmCalendarTrait);
    const isReport = useTrait(world, SleepTrait)?.phase === SleepPhase.Report;
    const wake = () => {
        void sendCommand(world, sleeps.commands.dismissReport, {});
    };
    useAction(engineActions.interact, { enabled: isReport, onPress: wake });
    if (!report || !calendar) return null;
    const { day, night } = report;
    const worked = readWorked(day, night);
    const shares = listCoinShares(day, night);
    const total = shares.reduce((sum, { coins }) => sum + coins, 0);
    const weather = calendar.spell?.weather ?? FarmWeather.Clear;
    const season = readSeason(calendar.day);
    const date = `${season[0]?.toUpperCase()}${season.slice(1)} ${
        (calendar.day % weatherRules.seasonDays) + 1
    }`;
    //  The bag's goods are already in the player's hands, so the quiet row
    //  keeps to what the night ran and what Tobin's cart brought the
    //  larder, through the day or the night.
    const carted = { ...night.carted };
    for (const { item, count } of listItemCounts(day.carted))
        countUp(carted, item, count);
    const quiet = { ...night, carted };
    const isQuietEmpty =
        listNightGoods(quiet).length === 0 && !isNonempty(night.regrown);
    return (
        <>
            <NightSky isShown={isReport} />
            <Modal
                open={isReport}
                title={date}
                onClose={wake}
                variant={ModalVariant.Bare}
                //  The farm's camera never takes the cursor, so the pad's
                //  interact button stays the game's and wakes, as the key does.
                freeCursor={false}
                //  No backdrop of its own: the night sky covers the HUD, and a
                //  dim would darken it. The dialog takes the width, which the
                //  browser caps to the screen less its gutters on a phone, and
                //  the pane and the card fill it.
                //  A short screen gets the width for two columns and less
                //  space round the card.
                dialogClassName="w-[35rem] backdrop:bg-transparent [@media(max-height:480px)_and_(min-width:600px)]:w-[44rem] [@media(max-height:480px)_and_(min-width:600px)]:gap-2"
                className="w-full"
                //  The Back hint in the card's cream, where the menu's dark ink
                //  would sink into the night.
                classNames={{ hint: "text-[#fff1cf]" }}
                actions={
                    <Button
                        variant={ButtonVariant.Plain}
                        onPress={wake}
                        className={cardButtonClass}
                    >
                        Wake up
                    </Button>
                }
            >
                <Stack gap="none" align="stretch" className={reportFrameClass}>
                    {frameStuds.map((corner) => (
                        <Image
                            key={corner}
                            src={studPicture}
                            label=""
                            className={`${studClass} ${corner}`}
                        />
                    ))}
                    <Stack
                        gap="base"
                        align="stretch"
                        //  Solid, so no marker or prompt under it shows through.
                        className={`${reportPageClass} w-full px-4 py-3 text-left sm:gap-4 sm:px-6 sm:py-5 [@media(max-height:480px)_and_(min-width:600px)]:gap-2 [@media(max-height:480px)_and_(min-width:600px)]:px-4 [@media(max-height:480px)_and_(min-width:600px)]:py-2`}
                    >
                        <Row
                            gap="base"
                            align="center"
                            className="justify-between"
                        >
                            <Row gap="sm" align="center">
                                <Image
                                    src={weatherPictures[weather]}
                                    label={weather}
                                    className="size-7 sm:size-9 [@media(max-height:480px)_and_(min-width:600px)]:size-7"
                                />
                                <Text
                                    size="base"
                                    className="text-inherit sm:text-lg [@media(max-height:480px)_and_(min-width:600px)]:text-base"
                                >
                                    {date}
                                </Text>
                            </Row>
                            <Stack gap="xs" align="end">
                                {total > 0 && (
                                    <Counter
                                        {...readCount(coinName)}
                                        label="Coins earned"
                                        value={total}
                                        size="xl"
                                        classNames={{
                                            icon: "sm:size-10 [@media(max-height:480px)_and_(min-width:600px)]:size-8",
                                            value: `font-semibold ${coinClass} sm:text-3xl [@media(max-height:480px)_and_(min-width:600px)]:text-2xl`,
                                        }}
                                    />
                                )}
                                {report.bedCoins > 0 && (
                                    <Row gap="xs" align="center">
                                        <Image
                                            src={goalPictures.bed}
                                            label="Coins for the night"
                                            className="size-5"
                                        />
                                        <Counter
                                            {...readCount(coinName)}
                                            label=""
                                            value={`-${report.bedCoins}`}
                                            size="sm"
                                            classNames={{
                                                root: "gap-1",
                                                value: "text-[#ff9e8a]",
                                            }}
                                        />
                                    </Row>
                                )}
                            </Stack>
                        </Row>
                        <Row align="start" className={reportColumnsClass}>
                            <Stack
                                align="stretch"
                                className={reportColumnClass}
                            >
                                {shares.length > 0 && (
                                    <CoinBar shares={shares} />
                                )}
                                {(shares.length > 0 || day.reputation > 0) && (
                                    <Row
                                        gap="lg"
                                        align="center"
                                        className="flex-wrap"
                                    >
                                        {shares.map(
                                            ({
                                                key,
                                                coins,
                                                color,
                                                picture,
                                            }) => (
                                                <ShareCoins
                                                    key={key}
                                                    color={color}
                                                    image={picture.image}
                                                    label={picture.label}
                                                    value={coins}
                                                />
                                            ),
                                        )}
                                        {day.reputation > 0 && (
                                            <Counter
                                                {...readCount(reputationName)}
                                                value={`+${day.reputation}`}
                                                size="base"
                                                classNames={{
                                                    icon: "sm:size-6",
                                                    value: "sm:text-lg",
                                                }}
                                            />
                                        )}
                                    </Row>
                                )}
                            </Stack>
                            <Stack
                                align="stretch"
                                className={reportColumnClass}
                            >
                                <VillagerRows run={worked} />
                                <HazelRestRow night={night} />
                                {!isQuietEmpty && (
                                    <Row
                                        gap="base"
                                        align="center"
                                        className="flex-wrap border-t border-[#c99a4a]/40 pt-2 opacity-85"
                                    >
                                        <NightGoodsCounters
                                            run={quiet}
                                            size="sm"
                                        />
                                    </Row>
                                )}
                            </Stack>
                        </Row>
                    </Stack>
                </Stack>
            </Modal>
        </>
    );
}
