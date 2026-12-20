import { Button, ButtonVariant, Row, Text } from "@spawnite/engine";
import { useEffect } from "react";
import { FootSheet, goodsRoomClass, SheetTitle } from "./FootSheet";
import { PackRows } from "./PackRows";
import { fitOffer, type TradeStock } from "./trade";

//  The trade window's own half, the player's pick over the bag, so a
//  player who packed once already knows the trade. Palia's and Hay Day's trips carry what
//  the player picked in one move. The player moves while picking, so the
//  pick follows the bag down where a sale or a sowing shrinks it.

/** Where a pack stands. */
export enum PackStage {
    /** The player picks. */
    Packing = "packing",
    /** The pick is on its way: the sheet locks until the answer. */
    Sending = "sending",
    /** The last load has had no answer yet, so nothing more goes. */
    Waiting = "waiting",
    /** The load never left and comes back: the sheet locks until it has. */
    Returning = "returning",
}

/** What `PackPicker` takes. */
export interface PackPickerProps {
    open: boolean;
    /** The sheet's heading, such as "Take to town". */
    title: string;
    /** What the bag holds, the picked goods and coins included. */
    bag: TradeStock;
    pack: TradeStock;
    onPackChange: (pack: TradeStock) => void;
    stage: PackStage;
    /** The main button's words with something picked. */
    goLabel: string;
    /** The main button's words with nothing picked, where it still goes;
     *  left out, it waits for a pick. */
    emptyLabel?: string;
    /** A line over the buttons, such as why the last press failed. */
    line?: string | null;
    onGo: () => void;
    onCancel: () => void;
}

/** The words over a pick still waiting for its answer. */
export const lastLoadLine = "Your last load is still on its way";

const emptyPack: TradeStock = { goods: [], coins: 0 };

/** The heading's quiet button that takes every good out of the pack. */
const unpackButtonClass =
    "shrink-0 rounded-md px-2 py-0.5 text-sm text-[#ffe08a] underline underline-offset-2";

const isEmpty = (pack: TradeStock) =>
    pack.goods.length === 0 && pack.coins === 0;

/** Picks goods and coins out of a bag to send on, and sends them. */
export function PackPicker({
    open,
    title,
    bag,
    pack,
    onPackChange,
    stage,
    goLabel,
    emptyLabel,
    line,
    onGo,
    onCancel,
}: PackPickerProps) {
    const isPacking = stage === PackStage.Packing;
    useEffect(() => {
        if (!isPacking) return;
        const fitted = fitOffer(bag, pack);
        if (fitted !== pack) onPackChange(fitted);
    }, [isPacking, bag, pack, onPackChange]);
    const isReturning = stage === PackStage.Returning;
    //  On its way or coming back, the pick can change no more.
    const isLocked = stage === PackStage.Sending || isReturning;
    const isWaiting = stage === PackStage.Waiting;
    const isPackEmpty = isWaiting || isEmpty(pack);
    const mainLabel = isReturning
        ? "Coming back…"
        : isLocked
          ? "On its way…"
          : isPackEmpty
            ? (emptyLabel ?? goLabel)
            : goLabel;
    return (
        <FootSheet
            open={open}
            title={title}
            line={line}
            mainLabel={mainLabel}
            isMainDisabled={isPackEmpty && emptyLabel === undefined}
            onMain={onGo}
            onCancel={onCancel}
            isBusy={isLocked}
            scrollClassName={isWaiting ? "" : goodsRoomClass}
        >
            {isWaiting ? (
                <>
                    <SheetTitle>{title}</SheetTitle>
                    <Text className="text-[#fff1cf]">{lastLoadLine}</Text>
                </>
            ) : (
                <PackRows
                    label="Packed"
                    heading={
                        //  Clear of the sheet's X in its corner.
                        <Row gap="sm" justify="between" className="pr-8">
                            <SheetTitle>{title}</SheetTitle>
                            {!isLocked && !isEmpty(pack) && (
                                <Button
                                    variant={ButtonVariant.Plain}
                                    onPress={() => onPackChange(emptyPack)}
                                    className={unpackButtonClass}
                                >
                                    Unpack all
                                </Button>
                            )}
                        </Row>
                    }
                    bag={bag}
                    pack={pack}
                    isLocked={isLocked}
                    onPackChange={onPackChange}
                />
            )}
        </FootSheet>
    );
}
