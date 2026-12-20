import type { ReactNode, Ref } from "react";
import {
    Button,
    ButtonVariant,
    Heading,
    Image,
    Row,
    Stack,
    Text,
} from "@spawnite/engine";
import { useShownCount } from "./BagTile";
import { bookListClass } from "./BookRow";
import { openGoodPage } from "./bookStore";
import { readCount } from "./countLooks";
import { goalPictures } from "./goalPictures";
import { GoodPrice, GoodWays, OrdersRow, UsesRow } from "./GoodPage";
import { itemNames, type FarmItem } from "./items";
import { TrackButton, TrackPin, trackWords } from "./TrackButton";

/** What `BagGoodPage` takes: the good. */
export interface BagGoodPageProps {
    item: FarmItem;
    /** The page's head: its picture, name, price and count. */
    headRef?: Ref<HTMLDivElement>;
    /** What stands right under the head, such as the page's presses where
     *  they scroll with it. */
    underHead?: ReactNode;
}

/** What `BagGoodActions` takes. */
export interface BagGoodActionsProps {
    item: FarmItem;
    ref?: Ref<HTMLDivElement>;
}

/** The page a tile opens beside the bag's tray, from the book's own
 *  pieces: the good's picture, name, price and what the bag holds of it,
 *  each way it comes, what it goes into and the best paying order.
 *  `BagGoodActions` stands under it. */
export function BagGoodPage({ item, headRef, underHead }: BagGoodPageProps) {
    const { image } = readCount(item);
    const { count } = useShownCount(item);
    return (
        <Stack gap="none" align="stretch" className={bookListClass}>
            <Row ref={headRef} gap="sm" className="pb-2">
                {image && (
                    <Image
                        src={image}
                        label=""
                        className="size-[40px] shrink-0 object-contain [image-rendering:pixelated]"
                    />
                )}
                <Stack gap="none" align="start" className="min-w-0">
                    <Heading
                        level={3}
                        className="text-lg font-bold tracking-normal text-inherit [text-shadow:none]"
                    >
                        {itemNames[item].one}
                    </Heading>
                    <GoodPrice good={item} />
                </Stack>
                {/*  At the text size, as the tile's count is not. */}
                <Text
                    tabular
                    className="ml-auto self-start text-lg font-bold text-inherit"
                >
                    {`×${count}`}
                </Text>
            </Row>
            {underHead}
            <GoodWays good={item} />
            <UsesRow good={item} />
            <OrdersRow good={item} />
        </Stack>
    );
}

/** The page's presses, the one that tracks the good and the one that
 *  opens its page in the book, under the lines that scroll, so a long
 *  page never scrolls its main press out of sight. Where the page is too
 *  short for that, they scroll with it, right under its head. */
export function BagGoodActions({ item, ref }: BagGoodActionsProps) {
    return (
        <Row
            ref={ref}
            gap="sm"
            justify="between"
            className="shrink-0 flex-wrap border-t border-current/15 pt-1"
        >
            <TrackButton item={item} className="gap-2 px-0 font-bold">
                <TrackPin item={item} />
                {trackWords}
            </TrackButton>
            <Button
                variant={ButtonVariant.Plain}
                label={`Open ${itemNames[item].one} in the book`}
                onPress={() => openGoodPage(item)}
                className="size-[44px] shrink-0 p-0"
            >
                <Image
                    src={goalPictures.book}
                    label=""
                    className="size-[28px] [image-rendering:pixelated]"
                />
            </Button>
        </Row>
    );
}
