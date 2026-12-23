import {
    Button,
    ButtonVariant,
    Icon,
    Row,
    Stack,
    Text,
} from "@spawnite/engine";
import { m } from "motion/react";
import { useState } from "react";
import { cardButtonClass } from "../farm/WelcomeBack";
import { skipButtonClass } from "../farm/WelcomeCard";
import { plateButtonClass, SheetPanel, SheetPlate } from "./FootSheet";
import { TradeCoins } from "./TradeCoins";
import { TradeEnd } from "./TradeEnd";
import {
    isOfferLocked,
    TradeSide,
    TradeOutcome,
    type TradeOffers,
    type TradeStock,
} from "./trade";
import { GoodsStrip, PackRows, readEmptySlots, rowRuleClass } from "./PackRows";
import { TradeSlot } from "./TradeSlot";

//  A stacked sheet: the other player's offer, yours, then your bag, at the
//  foot of the screen so the town and both characters stay in view above
//  it, and in the middle of a screen too short for that, as `SheetPanel`
//  says, with the two offers side by side. Each offer is headed by the
//  name alone, with its status beside it. Your offer and your bag are the
//  pack rows the door to town shares.

/** What `TradeWindow` takes: everything it shows, and a call for each
 *  change the player asks for. The room owns the trade; the window only
 *  draws it. */
export interface TradeWindowProps {
    /** The other player's display name. */
    partnerName: string;
    trade: TradeOffers;
    /** What the player's town bag holds, the offered goods and coins
     *  included. */
    bag: TradeStock;
    /** Called with the player's whole new offer at each move. */
    onOfferChange: (offer: TradeStock) => void;
    /** Called by the main button, which marks the player ready or not.
     *  While the player types an amount, it sets that instead. */
    onReadyChange: (isReady: boolean) => void;
    onCancel: () => void;
    /** How the trade ended, once it has: the sheet shows it, then calls
     *  `onClose`. */
    outcome?: TradeOutcome;
    onClose: () => void;
}

//  On a screen as short as a phone held sideways, stacked offers fill the
//  sheet and push the coins and the bag under its buttons. There the two
//  offers stand side by side, as a trade window does in most online
//  role-playing games, and the bag runs under both, so all of it shows at
//  once. The height is the one at which the sheet moves to the middle.
//  Only where the sheet is 20rem wide inside, in the text's own size, so at
//  large text the player's offer keeps room for its coins; narrower, the
//  offers stack and scroll.
/** The offers side by side on a short screen, the other player's as wide
 *  as three of its slots and the edge of a fourth, and the player's taking
 *  the rest, so the coin chips keep one line on a small phone. A longer
 *  offer scrolls in its strip, its fourth slot showing there is more, as
 *  the bag's does, and a long name is cut short. Three slots of 2.75rem,
 *  three gaps of 0.375rem, the strip's 0.25rem padding before the first
 *  and 1.125rem of the fourth make 10.75rem. Elsewhere the rows stack as the plate's own
 *  do. */
const sidesClass =
    "[@media(max-height:540px)]:@min-[20rem]/trade:grid [@media(max-height:540px)]:@min-[20rem]/trade:grid-cols-[10.75rem_minmax(0,1fr)] [@media(max-height:540px)]:@min-[20rem]/trade:gap-x-2 [@media(max-height:540px)]:@min-[20rem]/trade:gap-y-1.5 [@media(max-height:540px)]:@min-[20rem]/trade:[&>:last-child]:col-span-2";

/** The player's offer: under a rule while stacked, beside one when the
 *  offers stand side by side. There its coins stand on its name's line,
 *  and the chips under the goods, so the offer is as short as the other
 *  player's beside it allows. The coins and the chips are `OfferCoins`'
 *  rows by their names, `coins-amount` and `coins-chips`, out of the
 *  boxes it holds them in. Where five chips stand, +5 hides so the rest
 *  keep one line, as it matters least to a player holding a thousand. */
const yourOfferClass = `${rowRuleClass} pt-2 [@media(max-height:540px)]:@min-[20rem]/trade:grid [@media(max-height:540px)]:@min-[20rem]/trade:grid-cols-[minmax(0,1fr)_auto] [@media(max-height:540px)]:@min-[20rem]/trade:items-center [@media(max-height:540px)]:@min-[20rem]/trade:gap-x-2 [@media(max-height:540px)]:@min-[20rem]/trade:gap-y-1.5 [@media(max-height:540px)]:@min-[20rem]/trade:border-t-0 [@media(max-height:540px)]:@min-[20rem]/trade:border-l [@media(max-height:540px)]:@min-[20rem]/trade:pt-0 [@media(max-height:540px)]:@min-[20rem]/trade:pl-2 [@media(max-height:540px)]:@min-[20rem]/trade:[&>*:not(:first-child)]:col-span-2 [@media(max-height:540px)]:@min-[20rem]/trade:[&_.coins-box]:contents [@media(max-height:540px)]:@min-[20rem]/trade:[&_.coins-amount]:col-start-2 [@media(max-height:540px)]:@min-[20rem]/trade:[&_.coins-amount]:row-start-1 [@media(max-height:540px)]:@min-[20rem]/trade:[&_.coins-chips]:col-span-2 [@media(max-height:540px)]:@min-[20rem]/trade:[&_.coins-chips>:nth-last-child(5)]:hidden`;

/** The main button's least width, capped by the screen's so it stands
 *  beside Cancel on a phone at large text. */
const readyWidthClass = "min-w-[min(128px,40vw,100%)]";

/** The goods' least room as the pickers', and a line more for the status
 *  that wraps under the other player's name on a narrow sheet. */
const offersRoomClass = "min-h-[calc(4rem+var(--farm-small-button)+8px)]";

/** What `TradeStatus` takes. */
interface TradeStatusProps {
    isReady: boolean;
}

/** Ready or not, beside a name. It grows in again at each change, so a
 *  ready cleared by a changed offer is seen. */
function TradeStatus({ isReady }: TradeStatusProps) {
    return (
        <m.span
            key={String(isReady)}
            initial={{ scale: 0.4 }}
            animate={{ scale: 1 }}
            transition={{ type: "spring", duration: 0.3, bounce: 0.45 }}
            className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 text-[0.6875rem] leading-4 font-semibold ${
                isReady
                    ? "bg-[#b9f08a] text-[#1f3a10]"
                    : "bg-[#fff1cf]/10 text-[#fff1cf]/75"
            }`}
        >
            {isReady && (
                <Icon
                    name="check"
                    className="size-2.5 text-inherit [filter:none]"
                />
            )}
            {isReady ? "Ready" : "Not ready"}
        </m.span>
    );
}

/** What `OfferName` takes. */
interface OfferNameProps {
    name: string;
    isReady: boolean;
}

/** An offer's heading: the name, and its status right beside it, or
 *  under it where the two do not fit, so a short name is never cut. */
function OfferName({ name, isReady }: OfferNameProps) {
    return (
        <Row gap="sm" className="min-w-0 flex-wrap">
            <Text className="max-w-full shrink-0 truncate font-display text-lg text-[#ffe08a]">
                {name}
            </Text>
            <TradeStatus isReady={isReady} />
        </Row>
    );
}

/** The trade between the player and one other player in the town: both
 *  offers, the bag, and Cancel and Ready under the sheet. */
export function TradeWindow({
    partnerName,
    trade,
    bag,
    onOfferChange,
    onReadyChange,
    onCancel,
    outcome,
    onClose,
}: TradeWindowProps) {
    const { yours, theirs } = trade;
    const isLocked = isOfferLocked(trade, TradeSide.Yours);
    //  While the player types an amount, the main button sets it rather
    //  than readies, so a Ready only ever names coins the player has seen
    //  set: the bag can cap them, and the room can refuse them.
    const [isTyping, setIsTyping] = useState(false);
    const isSetting = isTyping && !isLocked;
    const pressMain = () => {
        if (!isSetting) {
            onReadyChange(!trade.isYourReady);
            return;
        }
        setIsTyping(false);
        //  Leaving the field sets what it holds.
        if (document.activeElement instanceof HTMLElement)
            document.activeElement.blur();
    };
    return (
        <SheetPanel
            title={`Trade with ${partnerName}`}
            //  A done trade's plate is as wide as what came and went, up to
            //  the screen less its margins, so one good each way is a
            //  narrow card and a long row scrolls.
            className={
                outcome === TradeOutcome.Done
                    ? "w-max max-w-[calc(100vw-1rem)]"
                    : ""
            }
        >
            {outcome ? (
                <TradeEnd outcome={outcome} trade={trade} onClose={onClose} />
            ) : (
                <SheetPlate
                    scrollClassName={offersRoomClass}
                    actions={
                        <>
                            <Button
                                variant={ButtonVariant.Plain}
                                onPress={onCancel}
                                className={`${skipButtonClass} ${plateButtonClass}`}
                            >
                                Cancel
                            </Button>
                            {/*  The press keeps the focus in the field until it
                            lands: left as the press starts, the field would
                            set the amount and the same press ready it. */}
                            <m.div
                                role="presentation"
                                className="contents"
                                onMouseDown={(event) => {
                                    if (isSetting) event.preventDefault();
                                }}
                            >
                                <Button
                                    variant={ButtonVariant.Plain}
                                    onPress={pressMain}
                                    className={`${cardButtonClass} ${plateButtonClass} ${readyWidthClass}`}
                                >
                                    {isSetting
                                        ? "Set coins"
                                        : isLocked
                                          ? "Change offer"
                                          : "Ready"}
                                </Button>
                            </m.div>
                        </>
                    }
                >
                    <Stack align="stretch" className="@container/trade">
                        <Stack gap="sm" align="stretch" className={sidesClass}>
                            <Stack
                                role="group"
                                aria-label={`${partnerName}'s offer`}
                                gap="xs"
                                align="stretch"
                                className="min-w-0"
                            >
                                <OfferName
                                    name={partnerName}
                                    isReady={trade.isTheirReady}
                                />
                                <GoodsStrip
                                    emptySlots={readEmptySlots(
                                        theirs.goods.length,
                                    )}
                                >
                                    {theirs.goods.map((good) => (
                                        <TradeSlot
                                            key={good.item}
                                            good={good}
                                        />
                                    ))}
                                </GoodsStrip>
                                <Row className="h-8">
                                    <TradeCoins
                                        coins={theirs.coins}
                                        label={`${partnerName}'s offer`}
                                        className=""
                                    />
                                </Row>
                            </Stack>
                            <PackRows
                                label="Your offer"
                                heading={
                                    <OfferName
                                        name="You"
                                        isReady={trade.isYourReady}
                                    />
                                }
                                bag={bag}
                                pack={yours}
                                isLocked={isLocked}
                                onPackChange={onOfferChange}
                                onTypingChange={setIsTyping}
                                className={yourOfferClass}
                            />
                        </Stack>
                    </Stack>
                </SheetPlate>
            )}
        </SheetPanel>
    );
}
