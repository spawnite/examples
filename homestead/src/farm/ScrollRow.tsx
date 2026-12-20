import { Button, ButtonVariant, Icon, Row, Stack } from "@spawnite/engine";
import useEmblaCarousel from "embla-carousel-react";
import { WheelGesturesPlugin } from "embla-carousel-wheel-gestures";
import {
    Children,
    useCallback,
    useEffect,
    useState,
    type ReactNode,
} from "react";

//  ponytail: the engine's UI has no horizontal scroller, so the game
//  carries one on embla-carousel; the engine's own `ScrollRow`, which
//  this and the forge's phone row move onto, would lift it.

//  A mobile game's shop shelf, as Pocket Camp's closet and Brawl Stars'
//  skins row: a finger swipes it with momentum and it stops at a tile's
//  start; a mouse drags it, the wheel turns it and the arrow keys step it,
//  with arrow buttons beside it on a desktop.
/** Embla's settings: a fling may pass several tiles, and the row ends at
 *  its last tile rather than past it. */
const rowOptions = {
    align: "start",
    containScroll: "trimSnaps",
    skipSnaps: true,
} as const;

/** What `ScrollRow` takes. */
export interface ScrollRowProps {
    /** What a screen reader calls the row, such as "Outfits". */
    label: string;
    /** The tile the row keeps in view, by its place among the children. */
    shownIndex: number;
    /** The tiles, each one child. */
    children: ReactNode;
    className?: string;
}

/** A row of tiles that scrolls sideways and never wraps: a swipe, a drag,
 *  the wheel and the arrow keys move it, and the tile at `shownIndex`
 *  scrolls into view as it changes. */
export function ScrollRow({
    label,
    shownIndex,
    children,
    className = "",
}: ScrollRowProps) {
    //  A mouse's wheel turns up and down, so its turn moves the row.
    const [viewport, row] = useEmblaCarousel(rowOptions, [
        WheelGesturesPlugin({ forceWheelAxis: "y" }),
    ]);
    const [ends, setEnds] = useState({ canBack: false, canOn: false });
    const readEnds = useCallback(() => {
        if (!row) return;
        setEnds({ canBack: row.canScrollPrev(), canOn: row.canScrollNext() });
    }, [row]);
    useEffect(() => {
        if (!row) return;
        readEnds();
        row.on("select", readEnds).on("reInit", readEnds);
        return () => {
            row.off("select", readEnds).off("reInit", readEnds);
        };
    }, [row, readEnds]);
    useEffect(() => {
        if (row && !row.slidesInView().includes(shownIndex))
            row.scrollTo(shownIndex);
    }, [row, shownIndex]);
    //  On the row's own element, since the engine's primitives take no
    //  key handler: a key pressed on a focused tile steps the row.
    useEffect(() => {
        if (!row) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "ArrowLeft") row.scrollPrev();
            else if (event.key === "ArrowRight") row.scrollNext();
            else return;
            event.preventDefault();
        };
        const element = row.rootNode();
        element.addEventListener("keydown", onKey);
        return () => element.removeEventListener("keydown", onKey);
    }, [row]);
    return (
        <Stack gap="none" align="stretch" className={`relative ${className}`}>
            <Stack
                ref={viewport}
                role="group"
                aria-label={label}
                gap="none"
                align="stretch"
                className="overflow-hidden"
            >
                <Row
                    gap="none"
                    align="stretch"
                    className="touch-pan-y gap-2.5 px-3.5 py-3"
                >
                    {Children.map(children, (tile) => (
                        <Stack gap="none" className="min-w-0 shrink-0">
                            {tile}
                        </Stack>
                    ))}
                </Row>
            </Stack>
            {ends.canBack && (
                <RowArrow
                    side={RowEnd.Back}
                    onPress={() => row?.scrollPrev()}
                />
            )}
            {ends.canOn && (
                <RowArrow side={RowEnd.On} onPress={() => row?.scrollNext()} />
            )}
        </Stack>
    );
}

/** The row's two ends. */
enum RowEnd {
    Back = "back",
    On = "on",
}

/** What `RowArrow` takes: which end it stands at, and its press. */
interface RowArrowProps {
    side: RowEnd;
    onPress: () => void;
}

/** An arrow at one end of the row, on a desktop alone: a phone swipes. */
function RowArrow({ side, onPress }: RowArrowProps) {
    return (
        <Button
            variant={ButtonVariant.Plain}
            label={side === RowEnd.Back ? "Scroll back" : "Scroll on"}
            onPress={onPress}
            className={`absolute top-1/2 size-9 -translate-y-1/2 rounded-full border-2 border-[#c99a4a] bg-[#2a1a10] p-0 text-[#fff1cf] shadow-[0_2px_0_#1a0f08] max-sm:hidden ${side === RowEnd.Back ? "left-1" : "right-1"}`}
        >
            <Icon
                name={
                    side === RowEnd.Back ? "arrow-big-left" : "arrow-big-right"
                }
                label=""
                className="size-4"
            />
        </Button>
    );
}
