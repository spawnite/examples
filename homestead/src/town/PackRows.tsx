import { Draggable, DropTarget, Image, Row, Stack } from "@spawnite/engine";
import { AnimatePresence, domAnimation, LazyMotion, m } from "motion/react";
import type { ReactNode } from "react";
import { isFarmItem, itemNames, type FarmItem } from "../farm/items";
import { StepButton } from "./StepButton";
import { TradeCoins } from "./TradeCoins";
import { readSackImage } from "./sackImage";
import {
    offerGood,
    readBagLeft,
    readGoodCount,
    setOfferCoins,
    takeGoodBack,
    type TradeGood,
    type TradeStock,
} from "./trade";
import { OfferCoins } from "./OfferCoins";
import {
    growInPlace,
    hiddenWhen,
    TradeSlot,
    tradeSlotClass,
    type TradeSlotProps,
} from "./TradeSlot";

//  The goods and coins a player picks out of a bag, and the bag below
//  them: the trade window's own offer, and the pack the door to town and
//  the way home take. A tap or a drag moves a whole stack, as Stardew
//  Valley's chest and Minecraft's click do, and the minus and plus under a
//  picked good set its amount, as Hay Day's roadside shop does. Coins sit
//  under the goods, set by chips of fixed amounts, as Hay Day's and Clash
//  of Clans' shops sell in fixed bundles, and one for every coin left.

/** Which row a dragged good leaves. */
enum TradeShelf {
    Bag = "bag",
    Offer = "offer",
}

/** What a dragged slot carries. */
interface TradeDrag {
    from: TradeShelf;
    item: FarmItem;
}

/** Whether a drag carries a good from `from`. */
const isDragFrom =
    (from: TradeShelf) =>
    (data: unknown): data is TradeDrag =>
        typeof data === "object" &&
        data !== null &&
        "from" in data &&
        "item" in data &&
        data.from === from &&
        typeof data.item === "string" &&
        isFarmItem(data.item);

const isFromBag = isDragFrom(TradeShelf.Bag);
const isFromOffer = isDragFrom(TradeShelf.Offer);

/** A row's drop area, lit while a good it takes is held over it. */
const dropRowClass =
    "flex-1 rounded-md outline-2 outline-transparent data-[over]:bg-[#ffe08a]/10 data-[over]:outline-[#ffe08a]";

/** The slots an offer row draws at the least, so a player sees where a
 *  good goes. Both rows draw the same, so their slots line up. */
const offerSlots = 3;

/** The empty slots a row of `filled` goods draws: up to `offerSlots`,
 *  and at least `least`, as the player's own row keeps one to drop in. */
export const readEmptySlots = (filled: number, least = 0) =>
    Math.max(least, offerSlots - filled);

/** The empty slot a good dragged over the player's offer would land in,
 *  lit while the drag is over the row. */
const landingSlotClass =
    "group-data-[over]:border-[#ffe08a] group-data-[over]:bg-[#ffe08a]/15";

/** The bag strip's widest: whole slots and then half of one, so the
 *  slot cut at the edge says the row scrolls on. A slot and its gap take
 *  the slot's `--farm-small-button` and 6 px; the strip's padding and the
 *  half slot take half the slot and 8 px. */
const bagStripClass =
    "max-w-[calc(round(down,100%_-_var(--farm-small-button)_/_2_-_8px,var(--farm-small-button)_+_6px)_+_var(--farm-small-button)_/_2_+_8px)]";

/** The bag row's goods keep room for one whole slot. Where large text
 *  leaves less, the bag's coins take a line of their own under them. */
const bagRoomClass = "min-w-[calc(var(--farm-small-button)+40px)]";

/** The bar an offered good's minus and plus share: the slot's width and
 *  wood, fastened under it with no gap. */
const keyBarClass = "w-full";

/** The line between the minus and the plus, drawn inside the plus as a
 *  shadow rather than a border, so it takes no pixel of either key's
 *  press area. */
const keyDividerClass = "shadow-[inset_1px_0_0_#5a3a1c]";

/** A finger's 44 px across for each of the minus and the plus on a touch
 *  screen, as Apple's and Android's guidelines ask, side by side, as Hay
 *  Day's roadside shop sets its steppers. */
const keyClass = "pointer-coarse:min-w-[44px]";

/** One frame around a picked good's slot and its minus and plus, so the
 *  slot's focus ring and the keys stay inside one border. It clips
 *  nothing, since a key's phone press area reaches on below it. Locked,
 *  the frame keeps its room and shows nothing. Round a phone's smaller
 *  slot it keeps a desktop slot's width, so the minus and the plus keep
 *  theirs. */
const pickedFrameClass = "rounded-md border-2 min-w-[60px]";

/** The picked slot inside its frame: its top corners rounded inside the
 *  frame's, its own border only along its foot, over the keys, its focus
 *  ring drawn inside it, and as wide as the frame. On a touch screen it
 *  is as wide as the two keys' 44 px under it, its picture in the
 *  middle. */
const framedSlotClass =
    "rounded-t-[0.25rem] rounded-b-none border-0 border-b-2 focus-visible:ring-inset focus-visible:ring-offset-0 w-[56px] pointer-coarse:w-[88px]";

/** The bag row while the player's offer is locked: dimmed, as the
 *  engine's off buttons are. */
const lockedBagClass = "opacity-45";

/** The player's offer strip keeps room under its key bars on a phone for
 *  the keys' 44 px press area, which the strip would clip. */
const offerStripClass = "pointer-coarse:pb-[20px]";

/** The sheet's rule between rows. */
export const rowRuleClass = "border-t border-[#c99a4a]/30";

/** What `GoodsStrip` takes. */
interface GoodsStripProps {
    children: ReactNode;
    /** The empty slots drawn after the goods. */
    emptySlots: number;
    className?: string;
    /** The first empty slot's look while a drop would land in it. */
    landingClassName?: string;
}

/** A row's goods in a line that scrolls sideways once it outgrows the
 *  sheet, then its empty slots. */
export function GoodsStrip({
    children,
    emptySlots,
    className = "",
    landingClassName = "",
}: GoodsStripProps) {
    return (
        <Row
            gap="sm"
            align="start"
            className={`min-h-[calc(var(--farm-small-button)+8px)] gap-[6px] overflow-x-auto overflow-y-hidden p-[4px] [scrollbar-width:thin] ${className}`}
        >
            <AnimatePresence initial={false}>
                {children}
                {Array.from({ length: emptySlots }, (_, index) => (
                    <m.div
                        key={`empty-${index}`}
                        {...growInPlace}
                        aria-hidden
                        className={`${tradeSlotClass} ${index === 0 ? landingClassName : ""}`}
                    />
                ))}
            </AnimatePresence>
        </Row>
    );
}

/** A dragged good's picture under the finger. The drag draws it in its
 *  own layer, outside the window's motion features, so it brings them. */
function SlotPreview({ good }: Pick<TradeSlotProps, "good">) {
    return (
        <LazyMotion features={domAnimation}>
            <TradeSlot good={good} />
        </LazyMotion>
    );
}

/** What `OfferedGood` takes. */
interface OfferedGoodProps {
    good: TradeGood;
    /** How many more of it the bag has left. */
    left: number;
    /** While the player is ready: no tap, no drag and no keys. */
    isLocked: boolean;
    onOffer: (count: number) => void;
    onTakeBack: (count: number) => void;
}

/** A good in the player's own offer: its slot, which a tap or a drag
 *  takes back whole, with the minus and plus that set how many fastened
 *  under it as one piece. Locked, the keys hide and keep their room. */
function OfferedGood({
    good,
    left,
    isLocked,
    onOffer,
    onTakeBack,
}: OfferedGoodProps) {
    const name = itemNames[good.item].one;
    return (
        <m.div {...growInPlace} className="shrink-0">
            <Stack
                gap="none"
                align="center"
                className={`${pickedFrameClass} ${isLocked ? "border-transparent" : "border-[#5a3a1c] bg-[#3a2415]"}`}
            >
                <Draggable
                    data={{ from: TradeShelf.Offer, item: good.item }}
                    preview={<SlotPreview good={good} />}
                    disabled={isLocked}
                    className="flex justify-center data-dragging:opacity-35"
                >
                    <TradeSlot
                        good={good}
                        onPress={
                            isLocked ? undefined : () => onTakeBack(Infinity)
                        }
                        className={isLocked ? "" : framedSlotClass}
                    />
                </Draggable>
                <Row
                    gap="none"
                    className={`${keyBarClass} ${hiddenWhen(isLocked)}`}
                >
                    <StepButton
                        icon="minus"
                        className={keyClass}
                        label={`One ${name} fewer`}
                        disabled={isLocked}
                        onStep={onTakeBack}
                    />
                    <StepButton
                        icon="plus"
                        className={`${keyClass} ${keyDividerClass}`}
                        label={`One ${name} more`}
                        disabled={isLocked || left === 0}
                        onStep={onOffer}
                    />
                </Row>
            </Stack>
        </m.div>
    );
}

/** What `PackRows` takes. */
export interface PackRowsProps {
    /** The picked row's name for a screen reader, such as "Your offer". */
    label: string;
    /** What heads the picked row, such as the player's name. */
    heading: ReactNode;
    /** What the bag holds, the picked goods and coins included. */
    bag: TradeStock;
    /** What the player picked. */
    pack: TradeStock;
    /** No tap, no drag and no keys, the bag dimmed. */
    isLocked: boolean;
    /** Called with the whole new pick at each move. */
    onPackChange: (pack: TradeStock) => void;
    /** Called with whether the coin field holds typing it has yet to
     *  set. Left out, the coins have no field, as `OfferCoins` says. */
    onTypingChange?: (isTyping: boolean) => void;
    /** The picked row's own classes, such as a rule above it. */
    className?: string;
}

/** The goods and coins the player picks, and the bag they come out of. */
export function PackRows({
    label,
    heading,
    bag,
    pack,
    isLocked,
    onPackChange,
    onTypingChange,
    className = "",
}: PackRowsProps) {
    const sack = readSackImage();
    const left = readBagLeft(bag, pack);
    const change = (next: TradeStock) => {
        if (next !== pack) onPackChange(next);
    };
    const offer = (item: FarmItem, count = Infinity) =>
        change(offerGood(bag, pack, item, count));
    const takeBack = (item: FarmItem, count = Infinity) =>
        change(takeGoodBack(pack, item, count));
    return (
        <>
            <Stack
                role="group"
                aria-label={label}
                gap="xs"
                align="stretch"
                className={className}
            >
                {heading}
                <DropTarget
                    accepts={isFromBag}
                    onDrop={({ item }) => offer(item)}
                    disabled={isLocked}
                    className={`group min-w-0 ${dropRowClass}`}
                >
                    <GoodsStrip
                        emptySlots={readEmptySlots(pack.goods.length, 1)}
                        landingClassName={landingSlotClass}
                        className={offerStripClass}
                    >
                        {pack.goods.map((good) => (
                            <OfferedGood
                                key={good.item}
                                good={good}
                                left={readGoodCount(left, good.item)}
                                isLocked={isLocked}
                                onOffer={(count) => offer(good.item, count)}
                                onTakeBack={(count) =>
                                    takeBack(good.item, count)
                                }
                            />
                        ))}
                    </GoodsStrip>
                </DropTarget>
                <OfferCoins
                    coins={pack.coins}
                    left={left.coins}
                    isLocked={isLocked}
                    onCoinsChange={(coins) =>
                        change(setOfferCoins(bag, pack, coins))
                    }
                    onTypingChange={onTypingChange}
                />
            </Stack>
            <Row
                role="group"
                aria-label="Bag"
                gap="sm"
                className={`${rowRuleClass} flex-wrap -mx-3 -mb-2.5 rounded-b-[4px] bg-[#1a0f08]/55 px-3 pt-1.5 pb-2 ${isLocked ? lockedBagClass : ""}`}
            >
                {sack && (
                    <Image
                        src={sack}
                        label=""
                        className="size-8 shrink-0 [image-rendering:pixelated]"
                    />
                )}
                <DropTarget
                    accepts={isFromOffer}
                    onDrop={({ item }) => takeBack(item)}
                    disabled={isLocked}
                    className={`${dropRowClass} ${bagRoomClass}`}
                >
                    <GoodsStrip
                        emptySlots={left.goods.length === 0 ? 1 : 0}
                        className={bagStripClass}
                    >
                        {left.goods.map((good) => (
                            <Draggable
                                key={good.item}
                                data={{ from: TradeShelf.Bag, item: good.item }}
                                preview={<SlotPreview good={good} />}
                                disabled={isLocked}
                                className="shrink-0 data-dragging:opacity-35"
                            >
                                <TradeSlot
                                    good={good}
                                    onPress={
                                        isLocked
                                            ? undefined
                                            : () => offer(good.item)
                                    }
                                />
                            </Draggable>
                        ))}
                    </GoodsStrip>
                </DropTarget>
                <TradeCoins
                    coins={left.coins}
                    label="in the bag"
                    className="ml-auto min-w-14 justify-center"
                />
            </Row>
        </>
    );
}
