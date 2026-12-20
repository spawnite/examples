import {
    Button,
    ButtonVariant,
    CancelCap,
    Counter,
    Icon,
    Modal,
    ModalVariant,
    Row,
    sendCommand,
    Stack,
    takeInput,
    Text,
    useTrait,
    useWorld,
} from "@spawnite/engine";
import { domAnimation, LazyMotion, m } from "motion/react";
import { useEffect } from "react";
import { closedRules, formatAwayTime, WelcomeBackTrait } from "./closedTime";
import { readCount } from "./countLooks";
import { farm } from "./farm.plugin";
import { itemNames, listItemCounts } from "./items";
import { VillagerJob } from "./jobs";
import { coinName } from "./Pickups";
import type { ItemCounts, NightRun } from "./tally";
import { readVillagerLook, VillagerFace } from "./VillagerFace";
import { villagerJobs } from "./villagerJobs";

//  AFK Arena and Hay Day greet a return with what piled up while the game
//  stood closed, and hold it until the player takes it. This card stands
//  over the map the load opened on, in the menu's cards' pane: the time
//  away, the coins every map's villagers paid, a row for each villager with
//  each good's picture and name, until "Keep farming", below the pane as
//  the menu's buttons stand, closes it. The world's panels draw nothing
//  under it.

/** The menu's cards' pane, as `FarmMenu` draws its How to play card, as wide
 *  as the card. The welcome card takes it too. */
export const cardPaneClass =
    "w-full rounded-md border-2 border-[#c99a4a] bg-[#2a1a10]/95 p-4 text-[#fff1cf] shadow-[0_3px_0_#1a0f08]";
/** The menu cards' main button. */
export const cardButtonClass =
    "min-h-[44px] rounded-md border-2 border-[#1a0f08] bg-[#ffe08a] px-(--farm-button-padding) text-base font-semibold text-[#2a1a10] shadow-[0_2px_0_#1a0f08]";
/** What `VillagerGoodsRow` takes. */
interface VillagerGoodsRowProps {
    job: VillagerJob;
    counts: ItemCounts;
    /** The coins the job's sales paid. */
    coins: number;
}

//  The night report's row draws each good as a bare small picture, which
//  its wide card and its nightly repeat let a player learn. A card met
//  after hours away names each good beside its picture, as Hay Day's and
//  AFK Arena's return cards do, so goods that look alike read apart.
/** One villager's row: their face, each good their job stacked or sold
 *  with its picture, name and count, and the coins its sales paid. */
function VillagerGoodsRow({ job, counts, coins }: VillagerGoodsRowProps) {
    const says =
        villagerJobs[job].outlet.crateRoom === null ? "sold" : "stacked";
    const { name } = readVillagerLook(job);
    return (
        <Row gap="base" align="center" className="w-full">
            <VillagerFace job={job} size={40} className="shrink-0" />
            {/*  Equal columns every row shares, so each good's picture
                 starts where the one above it does. Two from a pane 22rem
                 wide, where a good's picture, name and count fit a column's
                 line, and one on a phone's narrower pane. The coins come
                 first, as the card's own coin line stands above the goods,
                 and take a cell of the same columns, so a payout takes no
                 width from any row's goods. */}
            <Stack
                gap="none"
                align="stretch"
                className="grid min-w-0 flex-1 grid-cols-1 gap-x-3 gap-y-1 @min-[22rem]/card:grid-cols-2"
            >
                {coins > 0 && (
                    <Counter
                        {...readCount(coinName)}
                        label={`Coins ${name} earned`}
                        value={coins}
                        classNames={{
                            root: "gap-1.5",
                            icon: "size-7 shrink-0",
                            value: "text-left font-semibold text-[#ffe08a]",
                        }}
                    />
                )}
                {listItemCounts(counts).map(({ item, count }) => (
                    <Counter
                        key={item}
                        image={readCount(item).image}
                        label={`${name} ${says}`}
                        value={`${itemNames[item][count === 1 ? "one" : "many"]} ×${count}`}
                        classNames={{
                            root: "gap-1.5",
                            icon: "size-7 shrink-0",
                            value: "text-left",
                        }}
                    />
                ))}
            </Stack>
        </Row>
    );
}

/** What `VillagerGoodsRows` takes: the run whose goods the rows show. */
interface VillagerGoodsRowsProps {
    run: NightRun;
}

/** A row for each villager whose job stacked or sold goods in `run`, in
 *  the jobs' order. */
function VillagerGoodsRows({ run }: VillagerGoodsRowsProps) {
    return Object.values(VillagerJob).map((job) => {
        const counts = run.stacked[job];
        return (
            counts &&
            listItemCounts(counts).length > 0 && (
                <VillagerGoodsRow
                    key={job}
                    job={job}
                    counts={counts}
                    coins={run.earned[job] ?? 0}
                />
            )
        );
    });
}

/** The card of what every map's villagers did through the time the load
 *  paid, until its player closes it. The farmer waits under it. */
export function WelcomeBack() {
    const world = useWorld();
    const card = useTrait(world, WelcomeBackTrait);
    const isShown = !!card?.isShown;
    const close = () =>
        void sendCommand(world, farm.commands.endWelcomeBack, {});
    useEffect(() => (isShown ? takeInput() : undefined), [isShown]);
    const away = card ? formatAwayTime(card.closedSeconds) : "";
    const title = card ? `Away ${away}` : "";
    const cap = formatAwayTime(closedRules.mostSeconds);
    //  A time away the card says as the cap's own, such as a load seconds
    //  past the hour, needs no line that the cap cut it.
    const isCapLineShown = !!card?.isCapped && away !== cap;
    return (
        <Modal
            open={isShown}
            title={title}
            onClose={close}
            variant={ModalVariant.Bare}
            //  The cap stands beside the card's own close instead.
            cancelHint={false}
            //  ponytail: room for the 4 px ring of a focused "Keep farming",
            //  the last thing in the card, until a bare modal leaves it
            //  itself. Its scroll clips what passes its edge, and the margin
            //  takes the room back.
            className="-m-1 scroll-p-1 p-1"
        >
            {card && (
                <LazyMotion features={domAnimation}>
                    {/*  It grows from the screen's middle, where it stands,
                         as the crop sign's picker grows from its stake. */}
                    <m.div
                        initial={{ scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={{
                            type: "spring",
                            duration: 0.3,
                            bounce: 0.3,
                        }}
                        //  At the night report's width on a desktop, and the
                        //  screen's less its gutters on a phone.
                        className="relative flex w-[min(26rem,calc(100vw-2rem))] flex-col items-center gap-4"
                    >
                        <Stack
                            gap="lg"
                            align="stretch"
                            //  Solid, so no lit tag of the world behind it
                            //  ghosts through its rows of goods.
                            className={`@container/card ${cardPaneClass} bg-[#2a1a10]`}
                        >
                            {/*  The cancel key's cap at the title's end, left
                                 of the close, as a window carries it. */}
                            <Row gap="sm" align="start" className="pr-8">
                                <Text
                                    aria-hidden
                                    className="min-w-0 flex-1 font-display text-2xl wrap-anywhere text-[#ffe08a]"
                                >
                                    {title}
                                </Text>
                                {/*  The title's line height, so it stays level
                                     with the close when the title wraps. */}
                                <CancelCap className="h-8" />
                            </Row>
                            {card.coins > 0 && (
                                <Counter
                                    {...readCount(coinName)}
                                    label="Coins earned"
                                    value={`+${card.coins}`}
                                    size="xl"
                                    classNames={{
                                        value: "font-semibold text-[#ffe08a]",
                                    }}
                                />
                            )}
                            <VillagerGoodsRows run={card.run} />
                            {isCapLineShown && (
                                <Text
                                    size="sm"
                                    className="text-inherit opacity-80"
                                >
                                    {`Villagers work the first ${cap}.`}
                                </Text>
                            )}
                        </Stack>
                        <Button
                            variant={ButtonVariant.Plain}
                            onPress={close}
                            className={cardButtonClass}
                        >
                            Keep farming
                        </Button>
                        {/*  In the pane's corner, and after "Keep farming"
                             in the page's order, so the dialog's first focus
                             lands on the card's main button. */}
                        <Button
                            variant={ButtonVariant.Plain}
                            label="Close"
                            onPress={close}
                            className="absolute top-4 right-2 size-8 min-w-8 p-0 text-[#fff1cf]"
                        >
                            <Icon name="x" className="size-4" />
                        </Button>
                    </m.div>
                </LazyMotion>
            )}
        </Modal>
    );
}

/** Whether the welcome-back card stands, under which the world's panels
 *  draw nothing. */
export const useIsWelcomeBackShown = () =>
    !!useTrait(useWorld(), WelcomeBackTrait)?.isShown;
