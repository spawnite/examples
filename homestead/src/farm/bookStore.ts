import { create } from "zustand";
import type { FarmItem } from "./items";
import type { FarmMap } from "./maps";

/** The book's tabs, in their row's order. */
export enum BookTab {
    Goods = "goods",
    Buildings = "buildings",
    Route = "route",
}

/** Whether the book shows, its tab, the good whose page it shows, or
 *  null for the tab's list, the pages a press on a good inside the book
 *  came from, the last the one back leads to, and the building the
 *  Buildings tab opened at, or null. */
interface BookState {
    isOpen: boolean;
    tab: BookTab;
    good: FarmItem | null;
    trail: readonly FarmItem[];
    building: string | null;
}

/** The book's state, which its button, J and any good's press set. */
export const useBook = create<BookState>()(() => ({
    isOpen: false,
    tab: BookTab.Goods,
    good: null,
    trail: [],
    building: null,
}));

/** Opens the book on the Goods tab's list, or closes it. */
export const toggleBook = () =>
    useBook.setState(({ isOpen }) => ({
        isOpen: !isOpen,
        tab: BookTab.Goods,
        good: null,
        trail: [],
        building: null,
    }));

export const closeBook = () => useBook.setState({ isOpen: false });

/** Opens the book at `good`'s page, from a press on its name or picture
 *  outside the book, on a fresh trail. */
export const openGoodPage = (good: FarmItem) =>
    useBook.setState({
        isOpen: true,
        tab: BookTab.Goods,
        good,
        trail: [],
        building: null,
    });

/** Opens the book on `tab`'s list, at `building`'s entry where given. */
export const openBookTab = (tab: BookTab, building: string | null = null) =>
    useBook.setState({ isOpen: true, tab, good: null, trail: [], building });

/** What a reader hears of the goal plate's own press. */
export const routeLabel = "Show the route";

/** Opens the book on the route, as a press on the goal plate does. */
export const openRoute = () => openBookTab(BookTab.Route);

/** The chapter whose end shows the route on its own, by its map, or null
 *  while none does, and the game seconds the cheer that ended the last
 *  one began at, so a scene that mounts during that cheer shows it no
 *  second time. Kept for the play session, past a walk down the road. */
interface ChapterEndState {
    map: FarmMap | null;
    shownAtSeconds: number | null;
}

export const useChapterEnd = create<ChapterEndState>()(() => ({
    map: null,
    shownAtSeconds: null,
}));

/** Shows the route over the map as `map`'s chapter ends, with the cheer
 *  that began at `atSeconds`, once for that cheer. */
export const showChapterEnd = (map: FarmMap, atSeconds: number) =>
    useChapterEnd.setState((state) =>
        state.shownAtSeconds === atSeconds
            ? {}
            : { map, shownAtSeconds: atSeconds },
    );

/** Closes the route a chapter's end showed. */
export const closeChapterEnd = () => useChapterEnd.setState({ map: null });

/** Forgets every chapter's end, for a new farm's first morning, so its
 *  first cheer shows whatever seconds it begins at. */
export const forgetChapterEnds = () =>
    useChapterEnd.setState({ map: null, shownAtSeconds: null });

//  Factoriopedia's links walk from an item to what makes it, and its back
//  arrow walks them back, so a player follows bread down to wheat and
//  returns the way they came.
/** Opens `good`'s page from a press inside the book, so back returns to
 *  the page shown now; a press on the page shown changes nothing. */
export const followGood = (good: FarmItem) =>
    useBook.setState(({ good: shown, trail }) =>
        shown === good
            ? {}
            : { good, trail: shown ? [...trail, shown] : trail },
    );

/** Back to the page a press came from, or to the Goods tab's list. */
export const goBack = () =>
    useBook.setState(({ trail }) => ({
        good: trail.at(-1) ?? null,
        trail: trail.slice(0, -1),
    }));
