import {
    Button,
    ButtonVariant,
    Icon,
    Image,
    Row,
    Stack,
    takeInput,
    Text,
} from "@spawnite/engine";
import { characters } from "@spawnite/engine/characters";
import { m, useReducedMotionConfig, type Easing } from "motion/react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { noPicture, readCount } from "../farm/countLooks";
import { itemNames } from "../farm/items";
import { coinName } from "../farm/Pickups";
import { farmPromptClass } from "../farm/prompt";
import { cardButtonClass } from "../farm/WelcomeBack";
import { readSackImage } from "./sackImage";
import {
    TradeOutcome,
    type TradeGood,
    type TradeOffers,
    type TradeStock,
} from "./trade";
import { TradeGoodsRow } from "./TradeGoodsRow";

/** How long "Trade cancelled" stands before the sheet closes. */
const cancelledSeconds = 2;

/** When the first good hops into the pocket, once its flaps have opened. */
const firstHopSeconds = 0.44;

/** The gap between one good's hop and the next. */
const hopGapSeconds = 0.075;

/** The latest a hop starts after the first, so a trade of many goods
 *  lands at once past the fifth rather than trickling in. */
const hopSpreadSeconds = 0.32;

/** When the first coin drops onto the pile beside "You got". */
const firstDropSeconds = 0.52;

/** The gap between one coin's drop and the next. */
const dropGapSeconds = 0.065;

/** When the coins' amount pops in, as the last coin lands. */
const amountSeconds = 0.69;

/** When Done grows in under the plate, as the last good lands. */
const doneButtonSeconds = 1.1;

/** The coins a pile is drawn with, each placed by hand so the pile reads
 *  as tipped out rather than stacked. */
const pileCoinClasses = [
    "left-0 top-[3px]",
    "left-3 top-[5px]",
    "left-1.5 -top-[3px]",
] as const;

/** The two flaps over the pocket, each closed over its half and hinged at
 *  its outer edge. */
const flapClasses = ["left-0 origin-left", "right-0 origin-right"] as const;

/** A count's tab at a good's foot. */
const countTabClass =
    "absolute right-px bottom-0 rounded-[3px] px-1 font-extrabold leading-[1.1] text-[#fff4dc] shadow-[0_1px_0_#21140c]";

/** The bag's stitched pocket the goods that came in sit in. */
const pocketClass =
    "relative isolate overflow-hidden rounded-[10px_10px_6px_6px] border-2 border-[#938658] bg-[#535c38] px-2 pt-1 pb-1.5 shadow-[inset_0_0_0_3px_#41492e] before:pointer-events-none before:absolute before:inset-[3px] before:rounded-md before:border before:border-dashed before:border-[#c3bd8780] before:content-['']";

/** The two looks a good takes on a done trade: large in the pocket for
 *  what came in, small on the line under it for what went out. A good's
 *  width is its row's `--good` while the row scrolls, and `width`'s
 *  pixels otherwise. */
const goodLooks = {
    got: {
        width: 80,
        good: "h-20 w-[var(--good,5rem)]",
        count: "bg-[#2b3222] text-base",
        row: "pt-2.5 pb-1",
    },
    gave: {
        width: 40,
        good: "h-10 w-[var(--good,2.5rem)]",
        count: "bg-[#352318] text-xs",
        row: "min-w-0 py-0.5",
    },
} as const;

type Side = keyof typeof goodLooks;

/** What `TradeEnd` takes. */
export interface TradeEndProps {
    outcome: TradeOutcome;
    trade: TradeOffers;
    /** Called at Done's press, or once the cancelled notice has stood its
     *  seconds. */
    onClose: () => void;
}

/** The values a keyframed motion moves through, one list per property. */
type Frames = Partial<
    Record<"x" | "y" | "scale" | "scaleX" | "scaleY" | "rotate", number[]>
>;

/** When and how a keyframed motion runs: `times` places each frame. */
interface Beat {
    duration: number;
    delay?: number;
    times: number[];
    ease: Easing;
}

/** A motion through `frames` that holds its first frame until its delay
 *  has passed. Reduced motion lands it on its last frame at once. */
const keyframed = (frames: Frames, beat: Beat) => ({
    initial: Object.fromEntries(
        Object.entries(frames).map(([key, values]) => [key, values[0]]),
    ),
    animate: frames,
    transition: beat,
});

/** A pop from almost nothing past full size and back, after `delay`. */
const arriveAfter = (delay: number, duration: number) =>
    keyframed(
        { scale: [0.03, 1.02, 1] },
        { duration, delay, times: [0, 0.76, 1], ease: "easeOut" },
    );

/** A good's hop into the pocket: up from below its left, a squash as it
 *  lands, then still. */
const hopAfter = (delay: number) =>
    keyframed(
        {
            x: [-12, -3, 0, 0],
            y: [8, -8, 2, 0],
            scaleX: [0, 0.91, 1.035, 1],
            scaleY: [0, 0.91, 0.96, 1],
            rotate: [-8, -4, 0, 0],
        },
        {
            duration: 0.34,
            delay,
            times: [0, 0.49, 0.79, 1],
            ease: [0.2, 0.62, 0.32, 1],
        },
    );

/** A coin's drop onto the pile: from above, a squash, a small bounce. */
const dropAfter = (delay: number) =>
    keyframed(
        {
            x: [-7, 0, 0, 0],
            y: [-15, 1, -2, 0],
            scaleX: [0, 1.02, 1, 1],
            scaleY: [0, 0.93, 1, 1],
            rotate: [-24, 0, 0, 0],
        },
        { duration: 0.32, delay, times: [0, 0.67, 0.85, 1], ease: "easeOut" },
    );

/** A flap held shut a moment, then opened sideways to show the goods. */
const flapOpening = keyframed(
    { scaleX: [1, 1, 0.035, 0] },
    {
        duration: 0.44,
        times: [0, 0.22, 0.85, 1],
        ease: [0.48, 0.04, 0.25, 1],
    },
);

/** The coin's picture. */
const readCoinImage = () => readCount(coinName).image ?? noPicture;

/** What `TradeEndGood` takes. */
interface TradeEndGoodProps {
    good: TradeGood;
    side: Side;
}

/** One good on a done trade: its bare picture with its count's tab. */
function TradeEndGood({ good, side }: TradeEndGoodProps) {
    const { item, count } = good;
    const looks = goodLooks[side];
    return (
        <Row
            role="img"
            aria-label={`${itemNames[item].one}, ${count}`}
            className={`relative ${looks.good}`}
        >
            <Image
                src={readCount(item).image ?? noPicture}
                label=""
                className="size-full object-contain drop-shadow-[0_2px_0_#1a100826] [image-rendering:pixelated]"
            />
            <Text tabular className={`${countTabClass} ${looks.count}`}>
                {count}
            </Text>
        </Row>
    );
}

/** What `CoinPile` takes. */
interface CoinPileProps {
    coins: number;
}

/** What came in as coins, loose beside "You got": three coins tip onto a
 *  pile, then the amount pops in. */
function CoinPile({ coins }: CoinPileProps) {
    const coin = readCoinImage();
    return (
        <Row
            gap="xs"
            role="img"
            aria-label={`${coins} coins`}
            className="ml-auto shrink-0 pl-4"
        >
            <Row className="relative h-[31px] w-[39px] shrink-0">
                {pileCoinClasses.map((place, index) => (
                    <m.span
                        key={place}
                        {...dropAfter(
                            firstDropSeconds + index * dropGapSeconds,
                        )}
                        className={`absolute size-[26px] origin-[50%_87%] ${place}`}
                    >
                        <Image
                            src={coin}
                            label=""
                            className="size-full [image-rendering:pixelated]"
                        />
                    </m.span>
                ))}
            </Row>
            <m.span {...arriveAfter(amountSeconds, 0.21)}>
                <Text
                    tabular
                    className="text-[22px] leading-none font-extrabold text-[#ffe08a] [text-shadow:0_2px_0_#281a0d]"
                >
                    {coins}
                </Text>
            </m.span>
        </Row>
    );
}

/** Whether a side has anything on it. */
const hasStock = ({ goods, coins }: TradeStock) =>
    goods.length > 0 || coins > 0;

/** What `GotSide` takes. */
interface GotSideProps {
    stock: TradeStock;
}

/** What came in: the bag and "You got" with the coins loose beside them,
 *  then the goods in the bag's stitched pocket, whose flaps open and let
 *  them hop in one after another. */
function GotSide({ stock }: GotSideProps) {
    const { goods, coins } = stock;
    const sack = readSackImage();
    //  A gift, or an exchange of nothing, still says the trade went through.
    const title = hasStock(stock) ? "You got" : "Trade done";
    return (
        <Stack gap="none" align="stretch" role="group" aria-label={title}>
            <Row
                gap="sm"
                className={`min-h-[34px] ${goods.length > 0 ? "mb-2" : ""}`}
            >
                {sack && (
                    <Image
                        src={sack}
                        label=""
                        className="size-[34px] shrink-0 [image-rendering:pixelated]"
                    />
                )}
                <Text className="font-display text-2xl leading-none whitespace-nowrap text-[#fff1cf]">
                    {title}
                </Text>
                {coins > 0 && <CoinPile coins={coins} />}
            </Row>
            {goods.length > 0 && (
                <Stack gap="none" align="stretch" className={pocketClass}>
                    <TradeGoodsRow
                        goodWidth={goodLooks.got.width}
                        className={goodLooks.got.row}
                    >
                        {goods.map((good, index) => (
                            <m.div
                                key={good.item}
                                role="listitem"
                                {...hopAfter(
                                    firstHopSeconds +
                                        Math.min(
                                            index * hopGapSeconds,
                                            hopSpreadSeconds,
                                        ),
                                )}
                                className="shrink-0 origin-[50%_83%]"
                            >
                                <TradeEndGood good={good} side="got" />
                            </m.div>
                        ))}
                    </TradeGoodsRow>
                    {flapClasses.map((half) => (
                        <m.i
                            key={half}
                            aria-hidden
                            {...flapOpening}
                            className={`pointer-events-none absolute inset-y-0 z-2 w-[50.2%] border border-[#393d28] bg-[#636e47] shadow-[inset_0_-4px_#505a39] ${half}`}
                        />
                    ))}
                </Stack>
            )}
        </Stack>
    );
}

/** What `GaveLine` takes. */
interface GaveLineProps {
    stock: TradeStock;
}

/** What went out, as one small, quiet line under the pocket. */
function GaveLine({ stock }: GaveLineProps) {
    const { goods, coins } = stock;
    return (
        <Row
            gap="base"
            justify="center"
            role="group"
            aria-label="You gave"
            className="mt-2 border-t border-[#c99a4a]/30 pt-1 first:mt-0 first:border-t-0"
        >
            <Text className="shrink-0 text-[13px] whitespace-nowrap text-[#ebd6ae]">
                You gave
            </Text>
            {goods.length > 0 && (
                <TradeGoodsRow
                    goodWidth={goodLooks.gave.width}
                    className={goodLooks.gave.row}
                >
                    {goods.map((good) => (
                        <Row
                            key={good.item}
                            role="listitem"
                            className="shrink-0"
                        >
                            <TradeEndGood good={good} side="gave" />
                        </Row>
                    ))}
                </TradeGoodsRow>
            )}
            {coins > 0 && (
                <Row
                    gap="xs"
                    role="img"
                    aria-label={`${coins} coins`}
                    className="shrink-0"
                >
                    <Image
                        src={readCoinImage()}
                        label=""
                        className="size-6 [image-rendering:pixelated]"
                    />
                    <Text tabular className="text-sm font-bold text-[#ffe08a]">
                        {coins}
                    </Text>
                </Row>
            )}
        </Row>
    );
}

/** What the done plate shows: what the player got as the reward, then
 *  what they gave. What they gave is left out when it is nothing, and
 *  "You got" reads "Trade done" when nothing came in. */
function TradeDone({ trade }: Pick<TradeEndProps, "trade">) {
    const { theirs, yours } = trade;
    return (
        <Stack
            gap="none"
            align="stretch"
            className={`${farmPromptClass} bg-[#2a1a10]/95 px-3 pt-2.5 pb-1.5`}
        >
            <GotSide stock={theirs} />
            {hasStock(yours) && <GaveLine stock={yours} />}
        </Stack>
    );
}

/** What still reaches the town while a done plate holds the input. */
const walkInputs = [characters.inputs.move];

/** The trade's end in the sheet: what the player got and gave once it is
 *  done, or one line once the other player cancelled. A done trade stands
 *  until the player presses Done under it, so they read it at their own
 *  pace; the cancelled notice stands its seconds, so a tap meant for the
 *  world never hides it. */
export function TradeEnd({ outcome, trade, onClose }: TradeEndProps) {
    const close = useEffectEvent(onClose);
    const done = useRef<HTMLButtonElement>(null);
    const doneRow = useRef<HTMLDivElement>(null);
    const isReduced = useReducedMotionConfig() === true;
    //  Done is inert until it has grown in, so no Tab, South or click
    //  presses it early; then it takes the focus, so Enter, Space and
    //  South press it.
    const [isRevealed, setIsRevealed] = useState(false);
    useEffect(() => {
        if (isRevealed) done.current?.focus({ preventScroll: true });
    }, [isRevealed]);
    useEffect(() => {
        if (outcome === TradeOutcome.Done) {
            const reveal = setTimeout(
                () => setIsRevealed(true),
                isReduced ? 0 : doneButtonSeconds * 1_000,
            );
            //  ponytail: the engine gives the gamepad's South to a HUD
            //  button only by taking the input, which also takes the tap
            //  that walks, so a tap on the world waits for Done. The walk
            //  keys and stick stay, and Done alone closes the plate. A HUD
            //  focus scope that takes the pad's confirm and leaves the
            //  pointer to the world would lift it.
            const giveBack = takeInput({
                keepInputs: walkInputs,
                root: doneRow.current,
            });
            return () => {
                clearTimeout(reveal);
                giveBack();
            };
        }
        const timer = setTimeout(() => close(), cancelledSeconds * 1_000);
        return () => clearTimeout(timer);
    }, [outcome, isReduced]);
    if (outcome === TradeOutcome.Done) {
        return (
            <Stack gap="base" align="stretch">
                <m.div {...arriveAfter(0, 0.24)} className="origin-bottom">
                    <TradeDone trade={trade} />
                </m.div>
                <m.div
                    ref={doneRow}
                    inert={!isRevealed}
                    {...arriveAfter(doneButtonSeconds, 0.24)}
                    //  A held Enter from Ready repeats into nothing, so only
                    //  a fresh press closes the plate.
                    onKeyDownCapture={(event) => {
                        if (event.repeat && event.key === "Enter")
                            event.preventDefault();
                    }}
                    className="origin-top self-center"
                >
                    <Button
                        ref={done}
                        variant={ButtonVariant.Plain}
                        onPress={onClose}
                        className={`${cardButtonClass} min-w-32`}
                    >
                        Done
                    </Button>
                </m.div>
            </Stack>
        );
    }
    return (
        <m.div
            initial={{ scale: 0.6 }}
            animate={{ scale: 1 }}
            transition={{ type: "spring", duration: 0.3, bounce: 0.35 }}
            className="origin-bottom"
        >
            <Stack
                gap="sm"
                align="stretch"
                className={`${farmPromptClass} bg-[#2a1a10]/95 px-3 py-2.5`}
            >
                <Row gap="sm">
                    <Row
                        justify="center"
                        className="size-6 shrink-0 rounded-full bg-[#fff1cf]/15 text-[#fff1cf]"
                    >
                        <Icon
                            name="x"
                            className="size-4 text-inherit [filter:none]"
                        />
                    </Row>
                    <Text className="font-display text-lg text-[#ffe08a]">
                        Trade cancelled
                    </Text>
                </Row>
            </Stack>
        </m.div>
    );
}
