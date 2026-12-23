import { isKeyRepeat, Stack } from "@spawnite/engine";
import {
    AnimatePresence,
    domAnimation,
    LazyMotion,
    m,
    type Transition,
    useIsPresent,
} from "motion/react";
import {
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type CSSProperties,
    type FocusEvent,
    type KeyboardEvent,
    type Ref,
    type RefObject,
} from "react";
import { skillBarClass } from "../combat/views/SkillBar";
import { takeArrowKey } from "./arrowFocus";
import { BagGoodActions, BagGoodPage } from "./BagGoodPage";
import { BagTile } from "./BagTile";
import { CornerClose } from "./CornerClose";
import { farmPanelClass, minimapColumnRef } from "./prompt";
import { moreBelowClass, useMoreBelow } from "./useMoreBelow";
import type { FarmItem } from "./items";

/** The farm's wooden plate, opaque, so the tray reads over a bright
 *  field. It takes the presses on it, which the HUD's layer lets through,
 *  so a press between its controls never reaches the game, or the move
 *  stick under it on a phone held sideways. */
const plateClass = `pointer-events-auto ${farmPanelClass}`;

/** The tiles a row holds on a wide screen: four, so the tray stays a
 *  corner's width. */
const wideColumns = 4;

/** The tiles a row holds on a phone: five, across its width. */
const phoneColumns = 5;

/** A tile's side and the gap between tiles, in CSS pixels, as `BagTile`
 *  draws them. */
const tileSize = 64;
const tileGap = 6;
const tileStep = tileSize + tileGap;

/** The tray's padding and border on both sides together, in CSS pixels:
 *  its `p-[8px]` and the plate's 2 px border. */
const trayChrome = 2 * 8 + 2 * 2;

/** The least room, in CSS pixels, between the tray and the screen's left
 *  edge. */
const trayEdgeMargin = 8;

/** The tray's chrome while it scrolls, in CSS pixels: its border and top
 *  padding, as the bottom padding scrolls with the tiles. */
const scrolledTrayChrome = trayChrome - 8;

/** The least of the row a scrolling tray cuts that shows, in CSS pixels,
 *  a quarter tile, so the player sees more lies below, and what shows of
 *  it where less would: half a tile. */
const leastCutRow = tileSize / 4;
const cutRowPeek = tileSize / 2;

/** What `BagTray` takes. */
export interface BagTrayProps {
    /** The goods it shows a tile for, in the bag's order. */
    items: readonly FarmItem[];
    /** The good whose page is open beside it. */
    selected: FarmItem | null;
    onSelect: (item: FarmItem) => void;
    /** Whether the focus starts on its first tile, as it does when a key
     *  opens it, so the arrows walk the tiles from there. */
    startsFocused: boolean;
    /** Whether it shows at once rather than growing. */
    isReduced: boolean;
    onClose: () => void;
}

/** A spring that grows a piece out of the bag's tile at the bottom
 *  right, by size alone. */
function growFromCorner(isReduced: boolean) {
    const transition: Transition = isReduced
        ? { duration: 0 }
        : { type: "spring", duration: 0.25, bounce: 0.2 };
    return {
        initial: { scale: 0 },
        animate: { scale: 1 },
        exit: { scale: 0 },
        style: { originX: 1, originY: 1 },
        transition,
    };
}

/** What a piece shrinking away takes: no press and no reader, so the
 *  tray is shut the moment it starts to shrink. */
const readShrinking = (isGone: boolean) =>
    isGone ? { inert: true, "aria-hidden": true } : {};

/** The room, in CSS pixels, between the page and the tray, and between
 *  the page and the screen's edges. */
const pageGap = 8;
const screenMargin = 16;

/** How far left of the screen's centre the page's right edge stops, in CSS
 *  pixels: the camera keeps the character there, about 47 px wide at
 *  1280x720. */
const centreClearance = 40;

/** The page's width, and the narrowest it takes beside the tray or above
 *  it, in CSS pixels. */
const widestPage = 352;
const narrowestPage = 256;

/** The least height the page takes above the tray, in CSS pixels: its
 *  head and a line or two. */
const shortestPageAbove = 160;

/** A phone's width, in CSS pixels, under which the tray and the page
 *  stand in one column. In pixels, not Tailwind's 40rem, so a large text,
 *  whether the page's own or the browser's default, never turns a
 *  sideways phone into an upright one. */
const phoneWidth = 640;

/** Where the page stands against the tray. */
export enum BagPageSide {
    BesideTray = "beside-tray",
    AboveTray = "above-tray",
    /** In the tray's own place, over the tray, which stays laid out but
     *  unseen and out of reach until the page closes, where neither
     *  beside it nor above it leaves the page room, as on a phone held
     *  sideways. */
    InTrayPlace = "in-tray-place",
}

/** What `placeBagPage` takes, in CSS pixels on the screen. */
export interface BagPagePlaceOptions {
    screenWidth: number;
    /** The right edge of the tray's group, the bag tile's. */
    groupRight: number;
    trayWidth: number;
    /** The height free over the tray, up to the screen's top margin. */
    roomAboveTray: number;
    /** Whether the tray and the page stand in one column, as on a phone,
     *  where the page never stands beside the tray. */
    isPhone: boolean;
    /** The width the app's controls take from the screen's left edge. */
    leftInset: number;
}

/** Where the page stands: how far left of the tray's group's right edge
 *  its right edge is, its width, or on a phone the room its least width
 *  keeps within, and its side of the tray. */
export interface BagPagePlace {
    right: number;
    width: number;
    side: BagPageSide;
}

/** Places the page beside the tray where it clears the character at the
 *  screen's centre, else short of the character, narrowed to the room
 *  left of that, never over the tray or past the left margin. Where too
 *  little room is left beside the tray, it stands above it, still short
 *  of the character and clear of the minimap at the top right. On a
 *  phone it stands above the tray in the column, as wide as the room left
 *  of the group's right edge. Where too little is left above, it stands
 *  in the tray's place. */
export function placeBagPage({
    screenWidth,
    groupRight,
    trayWidth,
    roomAboveTray,
    isPhone,
    leftInset,
}: BagPagePlaceOptions): BagPagePlace {
    const left = leftInset + screenMargin;
    //  In a phone's column the page stands right-aligned with the group,
    //  so its room runs from the group's right edge to the left margin,
    //  which the page's least width keeps within.
    if (isPhone)
        return {
            right: 0,
            width: groupRight - left,
            side:
                roomAboveTray >= shortestPageAbove
                    ? BagPageSide.AboveTray
                    : BagPageSide.InTrayPlace,
        };
    const besideTray = groupRight - trayWidth - pageGap;
    const centre = screenWidth / 2;
    const shortOfCentre = centre - centreClearance;
    const isClearBeside = besideTray - widestPage >= centre + centreClearance;
    const edge = isClearBeside
        ? besideTray
        : Math.min(besideTray, shortOfCentre);
    const width = Math.min(widestPage, edge - left);
    if (width >= narrowestPage)
        return {
            right: groupRight - edge,
            width,
            side: BagPageSide.BesideTray,
        };
    if (roomAboveTray >= shortestPageAbove)
        return {
            right: groupRight - shortOfCentre,
            width: Math.min(widestPage, shortOfCentre - left),
            side: BagPageSide.AboveTray,
        };
    return {
        right: 0,
        width: Math.min(widestPage, groupRight - left),
        side: BagPageSide.InTrayPlace,
    };
}

/** How far the page's right edge stands past its neighbour's, the tray's
 *  beside it or the group's edge otherwise: its margin. */
function readPageShift({ right, side }: BagPagePlace, trayWidth: number) {
    return side === BagPageSide.BesideTray
        ? right - trayWidth - pageGap
        : right;
}

/** A box on the screen, in CSS pixels. */
export type ScreenBox = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

/** What `fitBagTray` takes, in CSS pixels on the screen. */
export interface BagTrayFitOptions {
    screenWidth: number;
    /** The highest the tray's group reaches: the screen's top margin under
     *  the app's controls, or under the app's corner. */
    screenTop: number;
    /** The width the app's controls take from the screen's left edge. */
    leftInset: number;
    /** The bag tile's row, which the tray's group stands over. */
    row: ScreenBox;
    /** The minimap's column, its plate, the dial where it stands beside
     *  the map and the tiles under it, which the tray stays clear of. */
    map?: ScreenBox;
    /** The skill row, which the tray's group stands over. */
    skillRow?: ScreenBox;
    /** The width the page adds beside the tray: 0 while none stands
     *  there. */
    pageWidth: number;
    /** How far the tray's ✕ stands past its top right corner. */
    closeOverhang: number;
    itemCount: number;
}

/** Where the tray's group stands and how the tray and its page fit. */
export interface BagTrayFit {
    columns: number;
    /** The group's right edge: the bag tile's, or left of the minimap
     *  where the tray shows more rows there. */
    right: number;
    /** The group's foot. */
    foot: number;
    /** The room over `foot` for the tray, under its ✕. */
    tallest: number;
    /** The tray's own tallest: all of `tallest` where every row shows,
     *  else the rows that show whole and half of the next, which it
     *  scrolls to. */
    trayTallest: number;
    /** The tallest of a page beside the tray, which reaches higher where
     *  the tray stands under the minimap and the page does not. */
    pageTallest: number;
    /** Whether the tray and the page stand in one column, as on an
     *  upright phone. */
    isPhone: boolean;
}

/** Whether `box` stands across the span from `left` to `right`. */
const isAcross = (box: ScreenBox | undefined, left: number, right: number) =>
    box !== undefined &&
    box.right > box.left &&
    box.right > left &&
    box.left < right;

/** The tallest of a tray that scrolls, within `tallest`: all of it where
 *  the row it cuts shows enough to read as more, else a row fewer and
 *  half of the next. */
function readScrolledTallest(tallest: number) {
    const inside = tallest - scrolledTrayChrome;
    const wholeRows = Math.floor((inside + tileGap) / tileStep);
    if (inside - wholeRows * tileStep >= leastCutRow) return tallest;
    return Math.min(
        tallest,
        scrolledTrayChrome + Math.max(0, wholeRows - 1) * tileStep + cutRowPeek,
    );
}

/** The tray's fit with the group's right edge at `right`: its columns as
 *  many as its goods and the room to the screen's left edge allow, its
 *  foot over the bag tile's row and any skill row under it, and its top,
 *  and the page's, under the minimap where each stands under it. On a
 *  phone the page spans the screen's width, so both stop under the
 *  minimap wherever the tray stands. Also the rows of tiles that show. */
function fitTrayAt(options: BagTrayFitOptions, right: number) {
    const { screenWidth, screenTop, row, map, skillRow, pageWidth } = options;
    const { closeOverhang, itemCount, leftInset } = options;
    const isPhone = screenWidth < phoneWidth;
    const roomColumns = Math.floor(
        (right - leftInset - trayEdgeMargin - trayChrome + tileGap) / tileStep,
    );
    const columns = Math.max(
        1,
        Math.min(itemCount, isPhone ? phoneColumns : wideColumns, roomColumns),
    );
    const trayLeft = right - (columns * tileStep - tileGap + trayChrome);
    const left = trayLeft - pageWidth;
    const rowFoot = row.top - pageGap;
    const foot =
        skillRow && isAcross(skillRow, left, right)
            ? Math.min(rowFoot, skillRow.top - pageGap)
            : rowFoot;
    const underMap = map
        ? Math.max(screenTop, map.bottom + pageGap)
        : screenTop;
    const readTop = (isUnderMap: boolean) =>
        isPhone || isUnderMap ? underMap : screenTop;
    const tallest =
        foot -
        closeOverhang -
        readTop(isAcross(map, trayLeft, right + closeOverhang));
    const pageTallest = foot - readTop(isAcross(map, left, trayLeft));
    const rows = Math.floor((tallest - trayChrome + tileGap) / tileStep);
    const trayTallest =
        rows >= Math.ceil(itemCount / columns)
            ? tallest
            : readScrolledTallest(tallest);
    return {
        columns,
        right,
        foot,
        tallest,
        trayTallest,
        pageTallest,
        isPhone,
        rows,
    };
}

/** Where the tray's group stands, how many tiles a row of the tray holds
 *  and its tallest. It stands over the bag's tile where every row shows
 *  there, else left of the minimap where more rows show there, as on a
 *  short, wide screen. Never on a phone, where it spans the screen. */
export function fitBagTray(options: BagTrayFitOptions): BagTrayFit {
    const { row, map, itemCount } = options;
    const { rows, ...overBag } = fitTrayAt(options, row.right);
    if (
        overBag.isPhone ||
        !map ||
        rows >= Math.ceil(itemCount / overBag.columns)
    )
        return overBag;
    const clearRight = map.left - pageGap - options.closeOverhang;
    const { rows: clearRows, ...clearOfMap } = fitTrayAt(
        options,
        Math.min(row.right, clearRight),
    );
    return clearRows > rows ? clearOfMap : overBag;
}

/** What `useBagPagePlace` gives the tray's group. */
interface BagPageStyle
    extends Pick<BagPagePlace, "side">, Pick<BagTrayFit, "isPhone"> {
    style: CSSProperties;
    /** The page's tallest, in CSS pixels, as `--page-tallest` holds it. */
    pageTallest: number;
}

/** The page's place, as custom properties on the tray's group, which the
 *  page's classes read: how far past the tray, or above it from the
 *  group's right edge, `placeBagPage` stands it, how wide, and its
 *  tallest, up to the screen's top margin or the app's corner, and over
 *  the tray on a phone. Also its side of the tray, and whether the two
 *  stand in one column, decided here alone so no class disagrees. Followed
 *  as the screen and the tray resize, the page open or not. */
function useBagPagePlace(
    group: HTMLElement | null,
    tray: HTMLElement | null,
    items: number,
) {
    const [place, setPlace] = useState<BagPageStyle>({
        style: {},
        side: BagPageSide.BesideTray,
        isPhone: false,
        pageTallest: Number.POSITIVE_INFINITY,
    });
    useLayoutEffect(() => {
        const row = group?.parentElement;
        if (!group || !row || !tray) return;
        const measure = () => {
            //  By layout, not by box: the group grows from nothing as it
            //  opens, and its scale shrinks every box inside it.
            const close = tray.nextElementSibling;
            const closeOverhang =
                close instanceof HTMLElement
                    ? close.offsetLeft +
                      close.offsetWidth -
                      tray.offsetLeft -
                      tray.offsetWidth
                    : 0;
            const box = row.getBoundingClientRect();
            //  The app's edges, which the screen's slots keep clear of, and
            //  its corner, its Spawnite pill, set on a phone alone, where
            //  the page always reaches under it.
            const root = getComputedStyle(document.documentElement);
            const readInset = (name: string) =>
                Number.parseFloat(root.getPropertyValue(name)) || 0;
            const corner = readInset("--game-inset-top-left-height");
            const leftInset = readInset("--game-inset-left");
            const fit = fitBagTray({
                screenWidth: window.innerWidth,
                screenTop: Math.max(
                    readInset("--game-inset-top") + screenMargin,
                    corner > 0 ? corner + pageGap : 0,
                ),
                leftInset,
                row: box,
                //  The minimap's column: the plate's row, which holds the
                //  dial too where it stands beside a map that gives way,
                //  and the book's and the outfits' tiles.
                map: minimapColumnRef.current?.getBoundingClientRect(),
                skillRow: document
                    .querySelector(`.${skillBarClass}`)
                    ?.getBoundingClientRect(),
                pageWidth: group.offsetWidth - tray.offsetWidth,
                closeOverhang: Math.max(0, closeOverhang),
                itemCount: items,
            });
            const { tallest, pageTallest, isPhone } = fit;
            const trayWidth = tray.offsetWidth;
            //  `tallest` already leaves the ✕ its room over the tray, and
            //  the page above stands that much higher again.
            const overTray = tallest - tray.offsetHeight - pageGap;
            const place = placeBagPage({
                screenWidth: window.innerWidth,
                groupRight: fit.right,
                trayWidth,
                roomAboveTray: overTray,
                isPhone,
                leftInset,
            });
            const { side } = place;
            //  Beside the tray the page reaches its own top, over the tray
            //  and in its place the tray's.
            const pageRoom: Record<BagPageSide, number> = {
                [BagPageSide.BesideTray]: pageTallest,
                [BagPageSide.AboveTray]: overTray,
                [BagPageSide.InTrayPlace]: tallest,
            };
            //  React's style type names no custom property.
            setPlace({
                style: {
                    "--page-shift": `${readPageShift(place, trayWidth)}px`,
                    "--page-width": `${place.width}px`,
                    "--page-tallest": `${pageRoom[side]}px`,
                    "--page-over-tray-gap": `${pageGap + Math.max(0, closeOverhang)}px`,
                    "--tray-tallest": `${fit.trayTallest}px`,
                    "--tray-columns": fit.columns,
                    right: box.right - fit.right,
                    marginBottom: box.top - fit.foot,
                } as CSSProperties,
                side,
                isPhone,
                pageTallest: pageRoom[side],
            });
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(tray);
        //  The page opening widens the group, which may then stand over
        //  the skill row.
        observer.observe(group);
        window.addEventListener("resize", measure);
        return () => {
            observer.disconnect();
            window.removeEventListener("resize", measure);
        };
    }, [group, tray, items]);
    return place;
}

/** What `BagPagePlate` takes: the good, whether it shows at once, and,
 *  where it stands in the tray's place, the press that brings the tray
 *  back. */
interface BagPagePlateProps
    extends Pick<BagTrayFit, "isPhone">, Pick<BagPageStyle, "pageTallest"> {
    item: FarmItem;
    isReduced: boolean;
    onBack?: () => void;
    /** The plate's node, which `AnimatePresence` takes out of the row as
     *  it leaves, so the next good's page grows in its place. */
    ref?: Ref<HTMLDivElement>;
    /** The Back button's node, where it stands in the tray's place. */
    backRef?: Ref<HTMLButtonElement>;
}

/** What `isActionsInPageScroll` takes, in CSS pixels. */
export interface PageScrollOptions {
    pageTallest: number;
    /** The page plate's border and padding, top and bottom together. */
    plateChrome: number;
    headHeight: number;
    actionsHeight: number;
}

/** Whether the page's presses scroll with its lines rather than stand
 *  under them: where under them they would leave the lines less room than
 *  the page's head takes, its name and count, as in the player app on a
 *  phone held sideways at a large text. */
export const isActionsInPageScroll = ({
    pageTallest,
    plateChrome,
    headHeight,
    actionsHeight,
}: PageScrollOptions) =>
    //  A head not laid out yet, of no height, moves nothing.
    headHeight > 0 && headHeight + actionsHeight > pageTallest - plateChrome;

/** What `useActionsInScroll` takes: the page's part that scrolls, its
 *  head, its presses and its tallest. */
interface ActionsInScrollOptions extends Pick<
    PageScrollOptions,
    "pageTallest"
> {
    page: HTMLElement | null;
    head: HTMLElement | null;
    actions: HTMLElement | null;
}

/** Whether the page's presses scroll with its lines, as
 *  `isActionsInPageScroll` decides, followed as the page resizes. The
 *  heights are the same wherever the presses stand, so moving them never
 *  moves the answer. */
function useActionsInScroll({
    page,
    head,
    actions,
    pageTallest,
}: ActionsInScrollOptions) {
    const [isInScroll, setInScroll] = useState(false);
    useLayoutEffect(() => {
        const plate = page?.parentElement;
        if (!plate || !head || !actions) return;
        const measure = () => {
            const style = getComputedStyle(plate);
            const padding =
                (Number.parseFloat(style.paddingTop) || 0) +
                (Number.parseFloat(style.paddingBottom) || 0);
            setInScroll(
                isActionsInPageScroll({
                    pageTallest,
                    plateChrome:
                        plate.offsetHeight - plate.clientHeight + padding,
                    headHeight: head.offsetHeight,
                    actionsHeight: actions.offsetHeight,
                }),
            );
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(head);
        observer.observe(actions);
        return () => observer.disconnect();
    }, [page, head, actions, pageTallest]);
    return isInScroll;
}

/** The page in the tray's place: out of the group's row, at its bottom
 *  right corner, so the group's box stays the tray's and the page grows
 *  from and shrinks into the bag's corner. */
const inTrayPlaceClass = "absolute right-0 bottom-0";

/** The page's width on a phone, the column's, at least 22rem within the
 *  room `placeBagPage` gives it, and on a wider screen, the one it gives,
 *  past the tray by its shift. */
const phonePageClass =
    "w-auto min-w-[min(22rem,var(--page-width,calc(100vw-1.5rem)))] [contain:inline-size]";
const widePageClass =
    "mr-[var(--page-shift,0px)] w-[var(--page-width,22rem)] shrink-0";

/** What `useTrayPlaceFocus` takes. */
interface TrayPlaceFocusOptions {
    tray: HTMLElement | null;
    /** The page's Back button, while the page stands in the tray's place:
     *  a ref, which React sets before this hook's effect reads it. */
    back: RefObject<HTMLButtonElement | null>;
    isTrayHidden: boolean;
}

/** Carries the keyboard's focus across the page in the tray's place: from
 *  the tile that held it to the page's Back as the tray hides, and back to
 *  that tile, or the first where its good has gone, as the tray returns.
 *  The browser rings a focus moved here only after a key, so a pointer's
 *  or a finger's play shows none. Returns what the group's focus events
 *  take, which note whether the page held the focus as it closed. */
function useTrayPlaceFocus({
    tray,
    back,
    isTrayHidden,
}: TrayPlaceFocusOptions) {
    const leftTile = useRef<HTMLElement | null>(null);
    const isPageFocused = useRef(false);
    const wasTrayHidden = useRef(isTrayHidden);
    useLayoutEffect(() => {
        if (wasTrayHidden.current === isTrayHidden) return;
        wasTrayHidden.current = isTrayHidden;
        const active = document.activeElement;
        if (isTrayHidden) {
            const isTileFocused =
                active instanceof HTMLElement && tray?.contains(active);
            leftTile.current = isTileFocused ? active : null;
            if (isTileFocused) back.current?.focus({ preventScroll: true });
            return;
        }
        //  The page's Back, gone or shutting, has left the focus on the
        //  page's plate or nowhere.
        if (!isPageFocused.current) return;
        isPageFocused.current = false;
        const tile = leftTile.current?.isConnected
            ? leftTile.current
            : tray?.querySelector("button");
        tile?.focus({ preventScroll: true });
    }, [tray, back, isTrayHidden]);
    return {
        onFocus: (event: FocusEvent<HTMLElement>) => {
            const { target } = event;
            isPageFocused.current = !(
                target instanceof Node && tray?.contains(target)
            );
        },
        onBlur: (event: FocusEvent<HTMLElement>) => {
            //  A focus taken by a press elsewhere, not one the page's
            //  shutting drops, which names no next node.
            const next = event.relatedTarget;
            if (next && !event.currentTarget.contains(next))
                isPageFocused.current = false;
        },
    };
}

/** The page's plate beside the tray, grown from its corner, clear of the
 *  character, and scrolling where the screen is too short for it. It
 *  stands in the tray's flex row, or column, so no place it is given
 *  reaches over the tray, but in the tray's own place, over the unseen
 *  tray. */
function BagPagePlate({
    item,
    isReduced,
    isPhone,
    pageTallest,
    onBack,
    ref,
    backRef,
}: BagPagePlateProps) {
    const isGone = !useIsPresent();
    const [page, setPage] = useState<HTMLDivElement | null>(null);
    const [head, setHead] = useState<HTMLDivElement | null>(null);
    const [actions, setActions] = useState<HTMLDivElement | null>(null);
    const isActionsInScroll = useActionsInScroll({
        page,
        head,
        actions,
        pageTallest,
    });
    const isMoreBelow = useMoreBelow(page);
    const grow = growFromCorner(isReduced);
    return (
        <m.div
            ref={ref}
            {...grow}
            {...readShrinking(isGone)}
            role="region"
            aria-label="Good"
            className={`${plateClass} ${onBack ? inTrayPlaceClass : "relative"} flex max-h-(--page-tallest) flex-col px-3 py-2.5 ${isPhone ? phonePageClass : widePageClass}`}
        >
            {/*  First, so a reader goes on from it into the page. */}
            {onBack && (
                <CornerClose
                    ref={backRef}
                    label="Back to the bag"
                    onPress={onBack}
                />
            )}
            {/*  The fade at the cut says more lies below, as the book's
                 page does. */}
            <Stack
                ref={setPage}
                gap="none"
                align="stretch"
                className={`min-h-0 overflow-y-auto [scrollbar-width:none] ${isMoreBelow ? moreBelowClass : ""}`}
            >
                <BagGoodPage
                    item={item}
                    headRef={setHead}
                    underHead={
                        isActionsInScroll && (
                            <BagGoodActions item={item} ref={setActions} />
                        )
                    }
                />
            </Stack>
            {!isActionsInScroll && (
                <BagGoodActions item={item} ref={setActions} />
            )}
        </m.div>
    );
}

//  No window: Stardew Valley's and Hay Day's corner bags open over the
//  live game, so the tray stands over the bag's tile and play runs on
//  under it. A tile's page opens left of the tray, short of the character
//  the camera keeps at the screen's centre, and above the tray on a phone.
//  Where neither leaves it room, it stands in the tray's place, as a
//  phone game shows an item over its inventory with a way back.
/** The bag open: a tray of square tiles that grows out of the bag's tile,
 *  as tall as its goods need, with the selected good's page beside it.
 *  The arrow keys walk its tiles and the page's presses while one holds
 *  the focus, and Tab closes it. */
export function BagTray({
    items,
    selected,
    onSelect,
    startsFocused,
    isReduced,
    onClose,
}: BagTrayProps) {
    const [group, setGroup] = useState<HTMLDivElement | null>(null);
    const [tray, setTray] = useState<HTMLDivElement | null>(null);
    const place = useBagPagePlace(group, tray, items.length);
    const isGone = !useIsPresent();
    const grow = growFromCorner(isReduced);
    const isTrayHidden =
        selected !== null && place.side === BagPageSide.InTrayPlace;
    const back = useRef<HTMLButtonElement | null>(null);
    const focus = useTrayPlaceFocus({ tray, back, isTrayHidden });
    useEffect(() => {
        if (startsFocused)
            tray?.querySelector("button")?.focus({ preventScroll: true });
    }, [startsFocused, tray]);
    //  A focused control keeps Tab from the page's own keys, so the bag
    //  shuts on it here, as the book does, and the arrows alone walk its
    //  controls.
    const takeKey = (event: KeyboardEvent<HTMLElement>) => {
        const { nativeEvent } = event;
        if (event.code === "Tab") {
            //  Held from the press that opened the bag, it shuts nothing.
            if (!isKeyRepeat(nativeEvent)) onClose();
        } else if (
            !takeArrowKey(nativeEvent, {
                area: group,
                //  Beside each other the tray and the page are a column
                //  each, and one over the other they are one.
                findColumn: (focused) =>
                    place.side === BagPageSide.AboveTray
                        ? (group ?? undefined)
                        : [...(group?.children ?? [])].find((part) =>
                              part.contains(focused),
                          ),
            })
        )
            return;
        event.preventDefault();
        event.stopPropagation();
    };
    return (
        <LazyMotion features={domAnimation}>
            <m.div
                ref={setGroup}
                {...grow}
                {...readShrinking(isGone)}
                style={{ ...grow.style, ...place.style }}
                {...focus}
                onKeyDown={takeKey}
                className={`absolute right-0 bottom-full flex gap-x-[8px] gap-y-(--page-over-tray-gap) ${place.isPhone ? "flex-col items-stretch" : `items-end ${place.side === BagPageSide.AboveTray ? "flex-col" : ""}`}`}
            >
                <AnimatePresence mode="popLayout" initial={false}>
                    {selected && (
                        <BagPagePlate
                            key={selected}
                            item={selected}
                            isReduced={isReduced}
                            isPhone={place.isPhone}
                            pageTallest={place.pageTallest}
                            backRef={back}
                            onBack={
                                isTrayHidden
                                    ? () => onSelect(selected)
                                    : undefined
                            }
                        />
                    )}
                </AnimatePresence>
                {/*  A motion div, since the engine's Stack takes no inert.
                     Unseen, the tray takes no press either, so one meant
                     for the game under it reaches it. */}
                <m.div
                    inert={isTrayHidden}
                    className={`relative flex flex-col ${place.isPhone ? "self-stretch" : "self-end"} ${isTrayHidden ? "invisible" : ""}`}
                >
                    <m.div
                        ref={setTray}
                        role="group"
                        aria-label="Bag"
                        className={`${plateClass} grid max-h-(--tray-tallest) self-end grid-cols-[repeat(var(--tray-columns,4),64px)] gap-[6px] ${place.isPhone ? "justify-end" : ""} overflow-y-auto p-[8px]`}
                    >
                        {items.map((item) => (
                            <BagTile
                                key={item}
                                item={item}
                                isSelected={item === selected}
                                onSelect={onSelect}
                            />
                        ))}
                    </m.div>
                    <CornerClose label="Close the bag" onPress={onClose} />
                </m.div>
            </m.div>
        </LazyMotion>
    );
}
