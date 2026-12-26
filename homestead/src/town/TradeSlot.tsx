import { Button, ButtonVariant, Image, Row, Text } from "@spawnite/engine";
import { m } from "motion/react";
import { noPicture, readCount } from "../farm/countLooks";
import { itemNames } from "../farm/items";
import { touchTargetClass } from "../farm/prompt";
import type { TradeGood } from "./trade";

/** A slot's wood, a shade under the plate's, so a good sits in it:
 *  `--farm-small-button` across, a finger's 44 px on a phone, so a
 *  trade's rows fit whole. */
export const tradeSlotClass =
    "relative size-(--farm-small-button) shrink-0 rounded-md border-2 border-[#5a3a1c] bg-[#1a0f08]/70 shadow-[inset_0_2px_0_#00000055]";

/** How a slot appears and leaves: grown from its own middle. */
export const growInPlace = {
    initial: { scale: 0 },
    animate: { scale: 1 },
    exit: { scale: 0 },
    transition: { type: "spring", duration: 0.25, bounce: 0.25 },
} as const;

/** `invisible` while `isHidden`: gone from sight and from a reader, its
 *  room kept so nothing in the sheet moves. */
export const hiddenWhen = (isHidden: boolean) => (isHidden ? "invisible" : "");

/** What `TradeSlot` takes. */
export interface TradeSlotProps {
    good: TradeGood;
    /** Called by a click or a tap: the good moves to the other row. Left
     *  out, the slot only shows, as the other player's offer does. */
    onPress?: () => void;
    className?: string;
}

/** One good in a trade's row: its picture with its count at its foot. */
export function TradeSlot({ good, onPress, className = "" }: TradeSlotProps) {
    const { item, count } = good;
    //  A picture placed absolute keeps its own size unless its width and
    //  height are both set, so its box is set whole and the sprite fits
    //  inside the slot's outline.
    const face = (
        <>
            <Image
                src={readCount(item).image ?? noPicture}
                label=""
                className="absolute top-[4px] left-[4px] h-[calc(100%-16px)] w-[calc(100%-8px)] object-contain [image-rendering:pixelated]"
            />
            <Text
                tabular
                size="sm"
                className="absolute right-[4px] bottom-0 font-bold text-[#fff1cf] [text-shadow:0_1px_0_#1a0f08,0_0_3px_#1a0f08]"
            >
                {count}
            </Text>
        </>
    );
    const label = `${itemNames[item].one}, ${count}`;
    return (
        <m.div {...growInPlace} className="shrink-0">
            {onPress ? (
                <Button
                    variant={ButtonVariant.Plain}
                    label={label}
                    onPress={onPress}
                    className={`${tradeSlotClass} ${touchTargetClass} p-0 ${className}`}
                >
                    {face}
                </Button>
            ) : (
                <Row
                    role="img"
                    aria-label={label}
                    className={`${tradeSlotClass} ${className}`}
                >
                    {face}
                </Row>
            )}
        </m.div>
    );
}
