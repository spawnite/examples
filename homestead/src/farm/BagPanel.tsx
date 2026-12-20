import {
    InputType,
    isMotionReduced,
    readBoundButtons,
    Row,
    takeCancel,
    takeInput,
    Text,
    useAction,
    useCharacter,
    usePreferredInput,
    useSettings,
    type GamepadButton,
} from "@spawnite/engine";
import { countStacks, useInventory } from "@spawnite/engine/inventory";
import { AnimatePresence } from "motion/react";
import { createRef, useEffect, type ReactNode } from "react";
import { create } from "zustand";
import { useShallow } from "zustand/shallow";
import {
    BagButton,
    paintTextureImage,
    readFlyingAmount,
    useFlyingAmount,
    usePickups,
} from "../kits/diorama-village";
import { readShownCount } from "./BagTile";
import { BagTray } from "./BagTray";
import { toggleBook, useBook } from "./bookStore";
import { closeOnPressOutside, useCloseUnderMenu } from "./panelClose";
import { farm } from "./farm.plugin";
import { isFarmItem, ItemGroup, itemGroupItems, type FarmItem } from "./items";
import { backSack } from "./painters";
import { useSale } from "./SellingStall";
import { PadBadge } from "./PadBadge";
import { farmTileClass } from "./prompt";

/** Every good in the order the tray lays its tiles: the groups' order,
 *  crops first, which every list of stock takes. */
const bagItems = Object.values(ItemGroup).flatMap(
    (group) => itemGroupItems[group],
);

/** Whether the bag shows, which its keys and its button flip, whether it
 *  holds anything to show, which the bag keeps, the good whose page is
 *  open beside it, and whether the focus starts on its first tile. */
const useBag = create<{
    isOpen: boolean;
    isEmpty: boolean;
    selected: FarmItem | null;
    startsFocused: boolean;
}>()(() => ({
    isOpen: false,
    isEmpty: true,
    selected: null,
    startsFocused: false,
}));

/** Whether the bag shows, so the HUD under it steps aside. */
export const useIsBagOpen = () => useBag((state) => state.isOpen);

/** Opens the bag while it holds anything, or closes it: the one way in for
 *  its button, its keys and the book's key alike. A key's opening puts
 *  the focus on the first tile, so the arrows walk the tiles. */
export const toggleBag = (startsFocused = false) =>
    useBag.setState(({ isOpen, isEmpty }) => ({
        isOpen: !isOpen && !isEmpty,
        selected: null,
        startsFocused,
    }));
export const closeBag = () =>
    useBag.setState({ isOpen: false, selected: null });

/** The bag's and the book's own buttons while the bag holds the pad: the
 *  bag's closes it, and the book's opens the book in its place. */
function pressBagPad(button: GamepadButton) {
    if (readBoundButtons(farm.actions.toggleBag).includes(button)) closeBag();
    else if (readBoundButtons(farm.actions.toggleBook).includes(button))
        toggleBook();
    else return false;
    return true;
}

/** Opens `item`'s page beside the tray, or closes it where it is open. */
const selectGood = (item: FarmItem) =>
    useBag.setState(({ selected }) => ({
        selected: selected === item ? null : item,
    }));

let sackImage: string | undefined;
/** The sack the farmer carries the bag's load in, painted once: the bag's
 *  picture on its button. */
const readSackImage = () => (sackImage ??= paintTextureImage(backSack));

/** Which of `items` shows a tile, each by its own tile's rule, so one
 *  good flying in never hides another flying out. */
function useShownItems(items: readonly FarmItem[]) {
    const character = useCharacter();
    const held = useInventory(
        useShallow(({ slots }) =>
            items.map((item) => countStacks(slots, item)),
        ),
    );
    const selling = useSale(
        useShallow((state) =>
            items.map((item) => (state.sale?.item === item ? state.left : 0)),
        ),
    );
    const flying = usePickups(
        useShallow((state) =>
            items.map((item) =>
                readFlyingAmount(state, { name: item, character }),
            ),
        ),
    );
    return items.filter(
        (_, index) =>
            readShownCount(held[index], selling[index], flying[index]).isShown,
    );
}

/** The goods the bag holds, all kinds together. */
const useCarried = () =>
    useInventory((state) =>
        state.slots.reduce((sum, stack) => sum + (stack?.count ?? 0), 0),
    );

/** What the bag's button counts, all the farm's goods together, and the
 *  goods that show a tile, so whether the button stands. */
function useBagCount() {
    const selling = useSale((state) =>
        state.sale && isFarmItem(state.sale.item) ? state.left : 0,
    );
    const count = useCarried() - useFlyingAmount(bagItems) + selling;
    return { count: Math.max(0, count), shown: useShownItems(bagItems) };
}

/** Whether the bag's button stands: while the bag holds anything. */
export const useIsBagShown = () => useShownItems(bagItems).length > 0;

/** The bag's button's row, which a cue rings: the button and its key's
 *  badge, without the count beside them. */
export const bagButtonRef = createRef<HTMLDivElement>();

/** The bag's button's accessible name. */
const bagLabel = "Bag";

/** The bag's button itself, found by its name, such as for a lesson's
 *  hole in its own corners. */
export const findBagTile = () =>
    bagButtonRef.current?.querySelector<HTMLElement>(
        `button[aria-label="${bagLabel}"]`,
    ) ?? null;

//  An empty bag opens onto an empty tray, so its button waits for the
//  first good. The held count takes a good as its flight starts, so the
//  button stands before the good lands.
/** The bag's button in the corner, while the bag holds anything: the sack
 *  with the goods carried, counting up as each lands and down as a
 *  payment leaves, pulsing at each good's landing. A click or a tap opens
 *  the bag's tray over it, and the next closes it. */
export function FarmBagButton() {
    const { count, shown } = useBagCount();
    const { isOpen, selected, startsFocused } = useBag();
    const isReduced = isMotionReduced(useSettings());
    if (shown.length === 0) return null;
    return (
        <Row className="shrink-0 items-end gap-1">
            {/*  Beside the sack, not on it as the kit's badge is: the tile
                 is 44 px, so a count that grows with the player's text
                 would cover the picture. */}
            {count > 0 && (
                <Text
                    tabular
                    className="min-w-5 rounded-full border border-current bg-black/70 px-1 text-center text-xs leading-4 font-bold text-[#ffe08a]"
                >
                    {count}
                </Text>
            )}
            <BagButtonRow isOpen={isOpen}>
                <AnimatePresence>
                    {isOpen && (
                        <BagTray
                            key="tray"
                            items={shown}
                            selected={selected}
                            onSelect={selectGood}
                            startsFocused={startsFocused}
                            isReduced={isReduced}
                            onClose={closeBag}
                        />
                    )}
                </AnimatePresence>
            </BagButtonRow>
        </Row>
    );
}

/** What `BagButtonRow` takes: whether the bag is open, and its tray. */
interface BagButtonRowProps {
    isOpen: boolean;
    children: ReactNode;
}

/** The bag's button, its key's badge and its tray, in the row a cue rings
 *  and the tray stands over. */
function BagButtonRow({ isOpen, children }: BagButtonRowProps) {
    return (
        <Row ref={bagButtonRef} className="relative shrink-0">
            <BagButton
                image={readSackImage()}
                label={bagLabel}
                count={0}
                onPress={() => toggleBag()}
                pulsesOn={isFarmItem}
                keyShortcuts="Tab B"
                className={`${farmTileClass} text-[#ffe08a] ${isOpen ? "border-[#ffe08a]" : ""}`}
            />
            <PadBadge input={farm.actions.toggleBag} />
            {children}
        </Row>
    );
}

/** What closes the bag's tray: Tab or B again, a press anywhere outside
 *  the tray and its tile, the engine's menu opening, which Escape does,
 *  the engine's `cancel`, the book opening, and the last good leaving.
 *  The tray takes no key from the farmer, so play runs on under it, and
 *  the farm stands still only behind the engine's menu. */
export function BagPanel() {
    const isOpen = useIsBagOpen();
    const { shown } = useBagCount();
    const isEmpty = shown.length === 0;
    useAction(farm.actions.toggleBag, { onPress: () => toggleBag(true) });
    //  An emptied bag, such as after a sale of everything, closes.
    useEffect(() => {
        useBag.setState(isEmpty ? { isEmpty, isOpen: false } : { isEmpty });
    }, [isEmpty]);
    //  A good sold out of the bag takes its page with its tile.
    const selected = useBag((state) => state.selected);
    const isSelectedShown = selected === null || shown.includes(selected);
    useEffect(() => {
        if (!isSelectedShown) useBag.setState({ selected: null });
    }, [isSelectedShown]);
    //  Shut with the HUD, so a farm opened again starts with it shut.
    useEffect(
        () => () =>
            useBag.setState({ isOpen: false, isEmpty: true, selected: null }),
        [],
    );
    //  The book opens in the bag's place, from a page, a key or a goal's
    //  count, so the two never stand at once.
    useEffect(
        () =>
            useBook.subscribe(({ isOpen: isBookOpen }, previous) => {
                if (isBookOpen && !previous.isOpen) closeBag();
            }),
        [],
    );
    useCloseUnderMenu(closeBag);
    const isPad = usePreferredInput() === InputType.Gamepad;
    useEffect(() => {
        if (!isOpen) return;
        const root = bagButtonRef.current;
        //  With a pad in hand the bag takes the input, so the d-pad and
        //  the stick walk its tiles and A presses one, as Stardew Valley's
        //  inventory holds the farmer still on a pad (from memory). A
        //  mouse and the keys keep the walk under the open tray.
        const giveCancelBack = isPad
            ? takeInput({ root, onCancel: closeBag, onGamepad: pressBagPad })
            : takeCancel(closeBag, { root });
        //  A press on the tray, its page or its tile does not close it.
        const givePressBack = closeOnPressOutside(
            () => [bagButtonRef.current],
            closeBag,
        );
        return () => {
            giveCancelBack();
            givePressBack();
        };
    }, [isOpen, isPad]);
    return null;
}
