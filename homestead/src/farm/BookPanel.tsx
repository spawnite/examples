import {
    Button,
    ButtonVariant,
    FocusEdge,
    FocusGroup,
    Heading,
    Icon,
    Image,
    isMotionReduced,
    readBoundButtons,
    readBoundKeys,
    Row,
    Slot,
    Stack,
    takeInput,
    Text,
    useAction,
    useSettings,
    useWorldRead,
    Window,
    type GamepadButton,
} from "@spawnite/engine";
import { domAnimation, LazyMotion, MotionConfig } from "motion/react";
import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type ReactNode,
} from "react";
import { isPanelKey, takeArrowKey } from "./arrowFocus";
import { findSaleLock, isGoodOpen, saleLockLines } from "./book";
import {
    BookTab,
    closeBook,
    openBookTab,
    toggleBook,
    useBook,
} from "./bookStore";
import {
    lockedInkClass,
    lockedPictureClass,
    SolidBookSetting,
    useSolidBook,
} from "./BookRow";
import { BuildingsTab } from "./BuildingsTab";
import { toggleBag, useIsBagOpen } from "./BagPanel";
import { preloadCountLooks, readCount } from "./countLooks";
import { readStallPrice } from "./plot";
import { farm } from "./farm.plugin";
import { GoodButton, InBookContext } from "./GoodButton";
import { GoodPage } from "./GoodPage";
import {
    FarmItem,
    ItemGroup,
    itemGroupItems,
    itemGroupNames,
    itemNames,
} from "./items";
import { coinName } from "./Pickups";
import { farmPanelClass, farmPromptClass } from "./prompt";
import { RouteCards } from "./RouteCards";
import { moreBelowClass, useMoreBelow } from "./useMoreBelow";
import { closeOnPressOutside, useCloseUnderMenu } from "./panelClose";

//  Anno, Factorio and Satisfactory keep their book of goods apart from
//  what the player carries, so the book lists every good, carried or not,
//  in the bag's groups and order, each with what the stall pays.

/** Each tab's name, in the row's order. */
const tabNames: Record<BookTab, string> = {
    [BookTab.Goods]: "Goods",
    [BookTab.Buildings]: "Buildings",
    [BookTab.Route]: "Route",
};

/** Whether `code` is one of the book's keys. */
const isBookKey = (code: string) =>
    readBoundKeys(farm.actions.toggleBook).some((key) => key === code);

/** Whether `code` is one of the bag's keys, which opens it from the book. */
const isBagKey = (code: string) =>
    readBoundKeys(farm.actions.toggleBag).some((key) => key === code);

/** The book's and the bag's own pad buttons while the book is open: the
 *  book's closes it, and the bag's opens the bag in its place, as their
 *  keys do. */
function pressBookPad(button: GamepadButton) {
    if (readBoundButtons(farm.actions.toggleBook).includes(button)) closeBook();
    else if (readBoundButtons(farm.actions.toggleBag).includes(button))
        toggleBag(true);
    else return false;
    return true;
}

const pictureClass = "[image-rendering:pixelated]";

//  ponytail: the engine's Window has no title bar short enough for a
//  phone held sideways at large text, so on a short touch screen the book
//  reaches into the pane's first child, its title bar: the words go to a
//  reader alone and the close stands at the top right, beside the tabs,
//  which keep its room. A mouse keeps the bar, its grip moving the book.
//  "Engine Window has no compact or custom title bar" lifts it.
//  Written whole, because Tailwind emits only the classes it reads.
/** The pane on a touch screen as short as a phone held sideways: the
 *  close over the tabs' row. */
const shortTitleBarClass =
    "[@media(max-height:480px)_and_(pointer:coarse)]:relative [@media(max-height:480px)_and_(pointer:coarse)]:[&>div:first-child]:absolute [@media(max-height:480px)_and_(pointer:coarse)]:[&>div:first-child]:top-2.5 [@media(max-height:480px)_and_(pointer:coarse)]:[&>div:first-child]:right-4 [@media(max-height:480px)_and_(pointer:coarse)]:[&>div:first-child>div:first-child]:sr-only";

/** The tabs' row there: as tall as the close beside it, and clear of
 *  it. */
const shortTabsClass =
    "[@media(max-height:480px)_and_(pointer:coarse)]:min-h-8 [@media(max-height:480px)_and_(pointer:coarse)]:pr-10";

/** A row's ends hold a pad's sideways move, as a console's grid does,
 *  rather than leaping it to the nearest control of another row. */
const rowEdges = { left: FocusEdge.Stop, right: FocusEdge.Stop };

/** The row of the book's tabs, the shown one lit, and marked where the
 *  book's window puts the focus as it opens, so the first arrow moves
 *  from a tab. */
function BookTabs() {
    const shown = useBook((state) => state.tab);
    return (
        <FocusGroup edges={rowEdges}>
            <Row
                role="group"
                aria-label="Book sections"
                gap="xs"
                className={shortTabsClass}
            >
                {Object.values(BookTab).map((tab) => (
                    <Button
                        key={tab}
                        ref={(button) => {
                            button?.toggleAttribute("autofocus", tab === shown);
                        }}
                        variant={ButtonVariant.Plain}
                        onPress={() => openBookTab(tab)}
                        className={`min-h-[44px] rounded-md px-3 font-bold ${
                            tab === shown
                                ? "bg-[#ffe08a] text-[#2a1a10]"
                                : "bg-black/25 text-inherit"
                        }`}
                    >
                        {tabNames[tab]}
                    </Button>
                ))}
            </Row>
        </FocusGroup>
    );
}

/** What `GoodCard` takes. */
interface GoodCardProps {
    item: FarmItem;
}

/** One good on the Goods tab: its picture, its name and what the stall
 *  pays, with a lock by the price while its sale waits, and a grey
 *  picture, dim words and a lock while the player cannot come by it yet;
 *  a press opens its page. */
function GoodCard({ item }: GoodCardProps) {
    const isOpen = useWorldRead((world) => isGoodOpen(world, item));
    const { image } = readCount(item);
    const coin = readCount(coinName).image;
    const price = useWorldRead((world) => readStallPrice(world, item));
    const saleLock = useWorldRead((world) => findSaleLock(world, item));
    const heldSale = isOpen && price !== undefined ? saleLock : null;
    return (
        <GoodButton
            item={item}
            detail={[
                price !== undefined && `${price} coins`,
                !isOpen && "locked",
                heldSale && `sale locked: ${saleLockLines[heldSale]}`,
            ]
                .filter(Boolean)
                .join(", ")}
            //  As tall as its row, so a name that wraps grows the whole row,
            //  its face stretched to the foot, where the price sits. On a
            //  phone held sideways the picture stands beside the words, so
            //  two groups show whole and the third begins under the fade,
            //  rather than a row and a half.
            className="min-h-24 w-full flex-1 items-stretch rounded-md bg-black/25 px-2 py-2 hover:bg-black/35 [@media(max-height:480px)]:min-h-0 [@media(max-height:480px)]:py-1.5"
        >
            <Stack
                gap="xs"
                className={`[@media(max-height:480px)]:grid [@media(max-height:480px)]:grid-cols-[auto_1fr] [@media(max-height:480px)]:items-center [@media(max-height:480px)]:gap-x-2 [@media(max-height:480px)]:gap-y-0.5 ${isOpen ? "" : lockedInkClass}`}
            >
                {image && (
                    <Image
                        src={image}
                        label=""
                        className={`size-9 ${pictureClass} ${isOpen ? "" : lockedPictureClass} [@media(max-height:480px)]:row-span-2 [@media(max-height:480px)]:size-8`}
                    />
                )}
                <Text size="sm" className="text-inherit">
                    {itemNames[item].one}
                </Text>
                {(price !== undefined || !isOpen) && (
                    //  On the card's foot, so the prices of a row stand on
                    //  one line whatever their names wrap to.
                    <Row gap="xs" className="mt-auto">
                        {price !== undefined && coin && (
                            <Image
                                src={coin}
                                label="Coins"
                                className={`size-4 ${pictureClass} ${isOpen ? "" : lockedPictureClass}`}
                            />
                        )}
                        {price !== undefined && (
                            <Text
                                size="sm"
                                tabular
                                className={`font-bold ${isOpen ? "text-[#ffe08a]" : "text-inherit"}`}
                            >
                                {price}
                            </Text>
                        )}
                        {(!isOpen || heldSale) && (
                            <Icon
                                name="lock"
                                label={isOpen ? "Sale locked" : "Locked"}
                                className="size-3.5 text-inherit"
                            />
                        )}
                    </Row>
                )}
            </Stack>
        </GoodButton>
    );
}

/** The Goods tab: every good, carried or not, under its group's
 *  heading, in the bag's order. */
function GoodsTab() {
    return (
        <Stack gap="sm" align="stretch" className="w-full">
            {Object.values(ItemGroup).map((group) => (
                <Stack key={group} gap="xs" align="stretch">
                    <Heading
                        level={3}
                        className="text-sm font-bold tracking-normal text-[#ffe08a]"
                    >
                        {itemGroupNames[group]}
                    </Heading>
                    <FocusGroup edges={rowEdges}>
                        <Stack
                            role="list"
                            aria-label={itemGroupNames[group]}
                            align="stretch"
                            className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2"
                        >
                            {itemGroupItems[group].map((item) => (
                                <Stack
                                    key={item}
                                    role="listitem"
                                    align="stretch"
                                >
                                    <GoodCard item={item} />
                                </Stack>
                            ))}
                        </Stack>
                    </FocusGroup>
                </Stack>
            ))}
        </Stack>
    );
}

/** The far goal, in one line over the route's maps. */
export const farGoal =
    "Hand each map to its villagers, then bring ore to the smith";

/** The Route tab: the far goal, and the four maps. */
function RouteTab() {
    return (
        <Stack gap="sm" align="stretch" className="w-full">
            <Heading
                level={3}
                className="text-lg font-bold tracking-normal text-inherit"
            >
                {farGoal}
            </Heading>
            <RouteCards />
        </Stack>
    );
}

/** The tab's list each tab shows while no good's page does. */
const tabPages: Record<BookTab, () => ReactNode> = {
    [BookTab.Goods]: () => <GoodsTab />,
    [BookTab.Buildings]: () => <BuildingsTab />,
    [BookTab.Route]: () => <RouteTab />,
};

/** The production book over the farm, which J, its button or a press on
 *  any good opens, and J, Tab, Backspace, the pad's B, its ✕ or a press
 *  beside it closes. Escape opens the menu, which closes the book under
 *  it. It shows the Goods tab, a good's page, the Buildings tab and the
 *  route, which the arrow keys walk. The farm's step runs on behind it, and no key reaches the
 *  farmer while it shows. Its Settings row stays while it is shut. */
export function BookPanel() {
    return (
        <>
            <SolidBookSetting />
            <BookWindow />
        </>
    );
}

/** The book's window, see-through or solid as its setting says. */
function BookWindow() {
    const { isOpen, good, tab } = useBook();
    const [isSolid] = useSolidBook();
    const groundClass = isSolid ? farmPanelClass : farmPromptClass;
    const [page, setPage] = useState<HTMLDivElement | null>(null);
    const isMoreBelow = useMoreBelow(page);
    const isReduced = isMotionReduced(useSettings());
    useAction(farm.actions.toggleBook, { onPress: toggleBook });
    //  Shut with the HUD, so a farm opened again starts with it shut.
    useEffect(() => closeBook, []);
    //  The goods' looks painted before the first open, rather than all
    //  in its frame.
    useEffect(preloadCountLooks, []);
    //  The bag opens in the book's place, as the book opens in the bag's,
    //  so the two never hold the keys at once.
    const isBagOpen = useIsBagOpen();
    useEffect(() => {
        if (isBagOpen) closeBook();
    }, [isBagOpen]);
    const areaRef = useRef<HTMLDivElement>(null);
    //  The window draws its pane after it opens, so the pad's root comes
    //  in a render after the opening.
    const [area, setArea] = useState<HTMLDivElement | null>(null);
    const attachArea = useCallback((element: HTMLDivElement | null) => {
        areaRef.current = element;
        setArea(element);
    }, []);
    useCloseUnderMenu(closeBook);
    //  The window draws a backdrop that closes it on a phone alone, so a
    //  press beside it on a computer closes it here, and never reaches
    //  the farm.
    useEffect(
        () =>
            isOpen
                ? closeOnPressOutside(
                      //  The window's frame, on a phone its backdrop, whose
                      //  tap the window closes itself.
                      () => [
                          areaRef.current?.closest("[data-window]")
                              ?.parentElement,
                      ],
                      closeBook,
                  )
                : undefined,
        [isOpen],
    );
    const pageAreaRef = useRef<HTMLDivElement>(null);
    //  Of the keys aimed at the book, the arrows move the focus through
    //  the tabs and the page. The book's own key and Tab close it, as Tab
    //  and B close the bag, and the bag's other keys open the bag in its
    //  place. Every other key stays from the game.
    useEffect(
        () =>
            isOpen
                ? takeInput({
                      //  Inside the window, so its pad buttons reach the
                      //  book while the window holds the pad's focus.
                      root: area,
                      onGamepad: pressBookPad,
                      onKey: (event) => {
                          if (!isPanelKey(event, areaRef.current)) return false;
                          const isArrow = takeArrowKey(event, {
                              area: areaRef.current,
                              //  Past a good's page opening, the walk
                              //  starts on the page, not at the tabs.
                              start: pageAreaRef.current,
                          });
                          if (isArrow) return true;
                          //  Tab whatever a player binds it to, as the
                          //  key that shuts a panel.
                          const isClose =
                              event.code === "Tab" || isBookKey(event.code);
                          if (!isClose && !isBagKey(event.code)) return false;
                          if (event.repeat) return true;
                          if (isClose) closeBook();
                          else toggleBag(true);
                          return true;
                      },
                  })
                : undefined,
        [isOpen, area],
    );
    return (
        <Window
            id="book"
            title="Book"
            open={isOpen}
            onClose={closeBook}
            cancelHint={false}
            slot={Slot.Center}
            //  The farm's wood, see-through over the blurred world or the
            //  bag tray's solid plate. The menus' pane paints its colour as
            //  a background picture, which would cover the wood, so the
            //  plate turns it off. One size on every tab, so its tabs and
            //  close stay under the pointer; the Window caps it to the
            //  screen. A phone held sideways gives the page the room its
            //  margins and gaps take elsewhere.
            className={`${groundClass} ${shortTitleBarClass} h-[36rem] w-[48rem] gap-3 p-5 [background-image:none] [@media(max-height:480px)]:gap-1.5 [@media(max-height:480px)]:px-4 [@media(max-height:480px)]:py-2.5`}
        >
            <InBookContext value>
                <LazyMotion features={domAnimation}>
                    <MotionConfig
                        reducedMotion={isReduced ? "always" : "never"}
                    >
                        <Stack
                            ref={attachArea}
                            gap="lg"
                            align="stretch"
                            className="min-h-0 flex-1 [@media(max-height:480px)]:gap-2"
                        >
                            <BookTabs />
                            {/*  Four pixels past the page each side, which
                                 the page gives back, so a focused control's
                                 ring shows whole at its edge, as the bag's
                                 rows do. */}
                            <Stack
                                ref={pageAreaRef}
                                gap="none"
                                align="stretch"
                                className="-m-1 min-h-0 flex-1"
                            >
                                {/*  Keyed by the page, so each opens at its top. */}
                                <Stack
                                    key={good ?? tab}
                                    ref={setPage}
                                    align="stretch"
                                    gap="none"
                                    //  A page longer than the book scrolls
                                    //  under the tabs with no scrollbar; the
                                    //  fade at the cut says more lies below,
                                    //  as a game menu's list does.
                                    className={`min-h-0 flex-1 overflow-x-hidden overflow-y-auto p-1 [scrollbar-width:none] [&_button]:scroll-m-1 ${isMoreBelow ? moreBelowClass : ""}`}
                                >
                                    {good ? (
                                        <GoodPage good={good} />
                                    ) : (
                                        tabPages[tab]()
                                    )}
                                </Stack>
                            </Stack>
                        </Stack>
                    </MotionConfig>
                </LazyMotion>
            </InBookContext>
        </Window>
    );
}
