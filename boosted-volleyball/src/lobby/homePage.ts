import { useEffect, useRef } from "react";
import { create } from "zustand";
import type { DrillKind } from "../practice/drillKind";
import { MenuScreen } from "./useLobbyMenu";

//  The pages Home shows under the rail: its modes, or the Training page a
//  press of Practice opens. A page's own state, as the rail's destination
//  is, so a Practice mode can send its player back to it.

/** What Home shows. */
export enum HomePage {
    Modes = "modes",
    Training = "training",
}

/** Home's page, its modes on each page's first draw. */
export interface HomePageStore {
    page: HomePage;
    /** The drill whose court opened the Training page, which the page's
     *  Practice key returns to, or null where the page was not opened
     *  from a court. */
    returnDrill: DrillKind | null;
    /** Shows `page`, with no drill to return to. */
    setPage: (page: HomePage) => void;
    /** Shows the Training page from `drill`'s court. */
    openTrainingFrom: (drill: DrillKind) => void;
    /** Forgets the drill to return to, as a mode starts from the page. */
    forgetReturnDrill: () => void;
}

export const useHomePage = create<HomePageStore>()((set) => ({
    page: HomePage.Modes,
    returnDrill: null,
    setPage: (page) => set({ page, returnDrill: null }),
    openTrainingFrom: (drill) =>
        set({ page: HomePage.Training, returnDrill: drill }),
    forgetReturnDrill: () => set({ returnDrill: null }),
}));

/** The tab's record of the page Practice was entered from, so a reload
 *  there still goes back to it. It lasts until the lobby's menu shows. */
const storageKey = "sandshot.home.startPage";

function keepStartPage(page: HomePage) {
    try {
        globalThis.sessionStorage?.setItem(storageKey, page);
    } catch {
        //  A tab that cannot keep it goes back to the modes on a reload.
    }
}

function clearStartPage() {
    try {
        globalThis.sessionStorage?.removeItem(storageKey);
    } catch {
        //  Storage that refuses holds nothing to clear.
    }
}

/** The page the tab kept, or the modes for none or another value. */
function readStartPage(): HomePage {
    try {
        return globalThis.sessionStorage?.getItem(storageKey) ===
            HomePage.Training
            ? HomePage.Training
            : HomePage.Modes;
    } catch {
        return HomePage.Modes;
    }
}

/** Keeps Home's page through Practice, so a mode started from the Training
 *  page comes back to it however it ends, and the lesson Home's first-run
 *  prompt starts comes back to the modes. Any other screen in the menu's
 *  place, such as a match, brings Home back to its modes.
 *
 *  A page that draws Practice with no menu before it was reloaded there,
 *  and takes the page the tab kept as Practice was entered. */
export function useHomePageOffMenu(screen: MenuScreen) {
    const lastRef = useRef(MenuScreen.None);
    useEffect(() => {
        const last = lastRef.current;
        lastRef.current = screen;
        const { page, setPage, forgetReturnDrill } = useHomePage.getState();
        switch (screen) {
            case MenuScreen.Practice:
                //  A mode started from the page ends on a page no court's
                //  key opened.
                if (last === MenuScreen.Menu) {
                    keepStartPage(page);
                    forgetReturnDrill();
                } else if (last !== MenuScreen.Practice)
                    setPage(readStartPage());
                return;
            case MenuScreen.Menu:
                clearStartPage();
                return;
            case MenuScreen.None:
                //  A match, or the room's first word still to come, which
                //  may be Practice: the tab's record stays for it.
                setPage(HomePage.Modes);
                return;
            default:
                clearStartPage();
                setPage(HomePage.Modes);
        }
    }, [screen]);
}
