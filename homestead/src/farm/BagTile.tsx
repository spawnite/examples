import {
    Button,
    ButtonVariant,
    Icon,
    Image,
    Row,
    sendCommand,
    Text,
    useWorld,
    useWorldRead,
} from "@spawnite/engine";
import { m } from "motion/react";
import { useItemCount } from "@spawnite/engine/inventory";
import { MapPin } from "lucide-react";
import { useFlyingAmount, usePulse } from "../kits/diorama-village";
import { findSaleLock, saleLockLines } from "./book";
import { readCount } from "./countLooks";
import { farm } from "./farm.plugin";
import { TrackedGoodTrait } from "./guide";
import { itemNames, type FarmItem } from "./items";
import { readStallPrice } from "./plot";
import { useSale } from "./SellingStall";

/** What the bag shows of one good, from what it holds, what a sale of it
 *  still runs down and what of it is still in the air: less what flies
 *  in, more what flies out, so it rises as each pickup lands and falls as
 *  each leaves. Also whether its tile shows at all: while any is held or
 *  sold, or still counts down as its payment flies out. */
export function readShownCount(held: number, selling: number, flying: number) {
    const count = held - flying + selling;
    return {
        count: Math.max(0, count),
        isShown: held + selling > 0 || count > 0,
    };
}

/** What the bag shows of `item`, as `readShownCount` reads it. */
export function useShownCount(item: FarmItem) {
    const selling = useSale((state) =>
        state.sale?.item === item ? state.left : 0,
    );
    return readShownCount(useItemCount(item), selling, useFlyingAmount(item));
}

/** The tile's wood, a shade under the plate's, as the trade window's
 *  slots. */
const tileClass =
    "relative size-[64px] min-h-0 min-w-0 shrink-0 rounded-md border-2 border-[#5a3a1c] bg-[#1a0f08]/70 p-0 shadow-[inset_0_2px_0_#00000055]";

/** The ring on the good whose page is open. */
const selectedClass = "border-[#ffe08a] bg-[#ffe08a]/15";

/** A count drawn over a picture's corner, dark-edged so it reads on any
 *  good. In pixels, as the tile and its picture are, so large text never
 *  grows it over the picture: the good's page shows it at the text size. */
const countClass =
    "text-[14px] leading-none font-bold text-[#fff1cf] [text-shadow:0_1px_0_#1a0f08,0_0_3px_#1a0f08,1px_0_0_#1a0f08,-1px_0_0_#1a0f08]";

/** What `BagTile` takes: the good, whether its page is open, and what a
 *  press on it does. */
export interface BagTileProps {
    item: FarmItem;
    isSelected: boolean;
    onSelect: (item: FarmItem) => void;
}

//  Stardew Valley's backpack and Hay Day's barn draw a good as a square
//  slot with its picture large and its count in a corner, and Stardew's
//  right click acts on a slot in place, as a right click here tracks it.
/** One good the bag holds, as a square tile: its picture large, inside
 *  the tile on every side, its count at the top left, bumping as it rises
 *  or falls, and a pin while it is tracked. A press opens its page beside
 *  the tray, and a right click tracks it. */
export function BagTile({ item, isSelected, onSelect }: BagTileProps) {
    const world = useWorld();
    const { count, isShown } = useShownCount(item);
    const countRef = usePulse(count);
    const price = useWorldRead((read) => readStallPrice(read, item));
    const saleLock = useWorldRead((read) => findSaleLock(read, item));
    const isTracked = useWorldRead(
        (read) => read.get(TrackedGoodTrait)?.item === item,
    );
    const { image } = readCount(item);
    if (!isShown) return null;
    return (
        <m.span
            className="contents"
            onContextMenu={(event) => {
                event.preventDefault();
                //  Until one more than the bag holds now, as the page's
                //  press tracks it.
                void sendCommand(world, farm.commands.trackGood, {
                    item,
                    until: 0,
                });
            }}
        >
            <Button
                variant={ButtonVariant.Plain}
                //  Undefined while shut: an off toggle dims its face.
                pressed={isSelected || undefined}
                onPress={() => onSelect(item)}
                className={`${tileClass} ${isSelected ? selectedClass : ""}`}
            >
                {/*  A size of its own, object-contain within it: a wide
                     picture, such as bread or a log, shrinks to the
                     tile's inner square rather than running past it. */}
                {image && (
                    <Image
                        src={image}
                        label=""
                        className="size-[44px] object-contain [image-rendering:pixelated]"
                    />
                )}
                <Row
                    ref={countRef}
                    aria-hidden
                    className="absolute top-1 left-1.5"
                >
                    <Text tabular className={countClass}>
                        {count}
                    </Text>
                </Row>
                {isTracked && (
                    <Icon
                        name={MapPin}
                        className="absolute top-0.5 right-0.5 size-[16px] fill-[#ffe08a]/35 text-[#ffe08a] [filter:drop-shadow(0_1px_0_#1a0f08)]"
                    />
                )}
                {/*  The tile's name for a reader, in text rather than a
                     label, so its face stays as the count changes. */}
                <Text className="sr-only">
                    {[
                        itemNames[item].one,
                        `${count} in the bag`,
                        price !== undefined && `sells for ${price} coins`,
                        price !== undefined &&
                            saleLock &&
                            `sale locked: ${saleLockLines[saleLock]}`,
                        isTracked && "tracked",
                    ]
                        .filter(Boolean)
                        .join(", ")}
                </Text>
            </Button>
        </m.span>
    );
}
