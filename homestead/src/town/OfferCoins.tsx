import {
    Button,
    ButtonVariant,
    Icon,
    Image,
    NumberField,
    Row,
    Stack,
} from "@spawnite/engine";
import { AnimatePresence, m } from "motion/react";
import { noPicture, readCount } from "../farm/countLooks";
import { coinName } from "../farm/Pickups";
import { TradeCoins } from "./TradeCoins";
import { growInPlace, hiddenWhen } from "./TradeSlot";

/** The amounts a chip adds, smallest first. */
const chipAmounts = [5, 20, 50, 1000] as const;

/** The one amount beside All while the bag holds less than every chip. */
const smallBagAmounts = [1] as const;

/** The amounts shown for a bag of `held` coins: each one it can pay for. */
function readChipAmounts(held: number): readonly number[] {
    if (held <= 0) return [];
    return held < chipAmounts[0]
        ? smallBagAmounts
        : chipAmounts.filter((amount) => amount <= held);
}

/** A press area reaching 44 px tall on a phone, past a smaller drawn
 *  shape, into room around the row. */
const coarseReachClass =
    "relative pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:top-1/2 pointer-coarse:after:h-[44px] pointer-coarse:after:-translate-y-1/2 pointer-coarse:after:content-['']";

/** A chip's wood: the coin keys' look, sized for its amount, its box
 *  in px so only its words grow with the text. */
const chipClass = `${coarseReachClass} h-auto min-h-[32px] min-w-[44px] justify-center rounded-md border-2 border-[#c99a4a] bg-[#3a2415] px-[6px] py-0 font-bold text-[#ffe08a] tabular-nums shadow-[0_2px_0_#1a0f08] disabled:border-[#5a3a1c] disabled:shadow-none`;

/** The amount, the clear mark and the chips on one line need about this
 *  much width at the default text size. Below it, as with larger text on
 *  a phone, the chips take a line of their own, and wrap where even that
 *  line is too short. It reads the container, not the amount, so no
 *  chip moves as the amount gains digits or the clear mark comes and
 *  goes. */
const oneLineClass =
    "@[19rem]:flex-row @[19rem]:items-center @[19rem]:justify-between";

/** The same with every chip shown, whose row is wider. A phone held
 *  upright falls short of it, so there the chips take their own line. */
const fullLineClass =
    "@[24rem]:flex-row @[24rem]:items-center @[24rem]:justify-between";

/** The amount as the field the player types it into: the count's gold
 *  number, as wide as its digits, its wood edge showing at a hover and
 *  while it is typed in. At 16 px on a phone, since a phone's browser
 *  zooms the page to a smaller field it focuses. Ready, it reads as the
 *  plain count, not dimmed. */
const amountFieldClass =
    "h-8 w-auto min-w-[3ch] [field-sizing:content] rounded-md border-2 border-transparent bg-transparent px-[4px] text-left text-sm font-bold text-[#ffe08a] hover:border-[#c99a4a]/60 focus:border-[#c99a4a] focus:bg-[#3a2415] disabled:cursor-default disabled:opacity-100 disabled:hover:border-transparent pointer-coarse:text-base";

/** On a phone, the clear mark's press area reaches 10 px past it each
 *  way: with the row's own gap of 4 px, this keeps it off the field. */
const clearRoomClass = "pointer-coarse:ml-[6px]";

/** On a phone, room between the two lines for the clear mark's press area
 *  over the chips', each 44 px tall. */
const coarseGapClass = "pointer-coarse:gap-[16px]";

/** The same between two lines of chips, where larger text wraps them. */
const coarseWrapClass = "pointer-coarse:gap-y-[12px]";

//  Plain names, no styles of their own: a sheet that lays the amount and
//  the chips out itself reaches each by its name, as the trade window
//  does on a short screen.
/** The two boxes round the amount and the chips. */
const coinsBoxClass = "coins-box";
/** The amount and its clear mark. */
const coinsAmountClass = "coins-amount";
/** The chips. */
const coinsChipsClass = "coins-chips";

/** What `OfferCoins` takes. */
export interface OfferCoinsProps {
    /** The coins the player offers. */
    coins: number;
    /** The coins the bag has left to offer. */
    left: number;
    /** While the player is ready: the chips and the clear mark hide. */
    isLocked: boolean;
    /** Called with the coins the player now offers. */
    onCoinsChange: (coins: number) => void;
    /** Called with whether the field holds typing it has yet to set, so
     *  the caller's main button sets the amount before it acts on it.
     *  Left out, the coins are a plain count with no field. */
    onTypingChange?: (isTyping: boolean) => void;
}

/** The player's offered coins, a mark beside them that clears them, and a
 *  chip for each amount to add, then All for every coin left. Where the
 *  caller follows the typing, a tap on the coins lets the player type them,
 *  and a pad, which types nothing, reaches the chips alone.
 *  What the bag holds, the offer included, sets which chips show, so none
 *  comes or goes as the player adds coins. A chip past what is left dims. */
export function OfferCoins({
    coins,
    left,
    isLocked,
    onCoinsChange,
    onTypingChange,
}: OfferCoinsProps) {
    const amounts = readChipAmounts(coins + left);
    const lineClass =
        amounts.length === chipAmounts.length ? fullLineClass : oneLineClass;
    return (
        <Stack align="stretch" className={`@container ${coinsBoxClass}`}>
            <Stack
                gap="sm"
                align="stretch"
                className={`${coarseGapClass} ${lineClass} ${coinsBoxClass}`}
            >
                <Row gap="xs" className={coinsAmountClass}>
                    {onTypingChange ? (
                        <Row gap="xs" className="shrink-0">
                            <Image
                                src={readCount(coinName).image ?? noPicture}
                                label=""
                                className="size-6 [image-rendering:pixelated]"
                            />
                            <NumberField
                                label="Coins to offer"
                                value={coins}
                                onChange={onCoinsChange}
                                onInput={() => onTypingChange(true)}
                                onBlur={() => onTypingChange(false)}
                                onKeyDown={({ key, nativeEvent }) => {
                                    if (
                                        key === "Enter" &&
                                        !nativeEvent.isComposing
                                    )
                                        onTypingChange(false);
                                }}
                                disabled={isLocked}
                                inputMode="numeric"
                                size={Math.max(3, String(coins).length)}
                                className={amountFieldClass}
                            />
                        </Row>
                    ) : (
                        <TradeCoins
                            coins={coins}
                            label="your offer"
                            className=""
                        />
                    )}
                    <AnimatePresence initial={false}>
                        {coins > 0 && (
                            <m.div
                                key="clear"
                                {...growInPlace}
                                className={`origin-left ${onTypingChange ? clearRoomClass : ""} ${hiddenWhen(isLocked)}`}
                            >
                                <Button
                                    variant={ButtonVariant.Plain}
                                    label="Clear coins"
                                    disabled={isLocked}
                                    onPress={() => onCoinsChange(0)}
                                    className={`${coarseReachClass} size-[24px] min-h-0 min-w-0 justify-center rounded-full bg-[#fff1cf]/10 p-0 text-[#fff1cf]/75 pointer-coarse:after:inset-x-[-10px]`}
                                >
                                    <Icon
                                        name="x"
                                        className="size-[12px] text-inherit [filter:none]"
                                    />
                                </Button>
                            </m.div>
                        )}
                    </AnimatePresence>
                </Row>
                {amounts.length > 0 && (
                    <Row
                        gap="xs"
                        justify="end"
                        className={`${coarseWrapClass} ${coinsChipsClass} flex-wrap ${hiddenWhen(isLocked)}`}
                    >
                        {amounts.map((amount) => (
                            <Button
                                key={amount}
                                variant={ButtonVariant.Plain}
                                label={`Add ${amount} ${amount === 1 ? "coin" : "coins"}`}
                                disabled={isLocked || left < amount}
                                onPress={() => onCoinsChange(coins + amount)}
                                className={chipClass}
                            >
                                +{amount}
                            </Button>
                        ))}
                        <Button
                            variant={ButtonVariant.Plain}
                            label="Add all coins"
                            disabled={isLocked || left <= 0}
                            onPress={() => onCoinsChange(coins + left)}
                            className={chipClass}
                        >
                            All
                        </Button>
                    </Row>
                )}
            </Stack>
        </Stack>
    );
}
