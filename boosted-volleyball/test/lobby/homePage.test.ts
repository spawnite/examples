// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    HomePage,
    useHomePage,
    useHomePageOffMenu,
} from "../../src/lobby/homePage";
import { MenuScreen } from "../../src/lobby/useLobbyMenu";
import { DrillKind } from "../../src/practice/drillKind";

//  The page Home shows as the lobby's menu comes back: the page a
//  Practice mode was started from, a reload during it included, and the
//  modes after a match.

const storageKey = "sandshot.home.startPage";

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    sessionStorage.clear();
    useHomePage.setState({ page: HomePage.Modes, returnDrill: null });
});

/** Home's page after the lobby shows each of `screens` in turn, left on
 *  `from` at the first. */
function playScreens(from: HomePage, screens: MenuScreen[]) {
    const [first = MenuScreen.Menu, ...rest] = screens;
    const { rerender } = renderHook(
        ({ screen }) => useHomePageOffMenu(screen),
        { initialProps: { screen: first } },
    );
    useHomePage.getState().setPage(from);
    for (const screen of rest) rerender({ screen });
    return useHomePage.getState().page;
}

const { Menu, Practice, PrivateSetup, Assembling, None } = MenuScreen;

/** Home's page after a reload of a lobby left as `playScreens` leaves it:
 *  a new page, which draws no screen until the room's first word and then
 *  each of `screens`. */
function reload(screens: MenuScreen[]) {
    cleanup();
    return playScreens(HomePage.Modes, [None, ...screens]);
}

describe("Home's page off the menu", () => {
    it.each([
        {
            name: "a Practice mode started from the Practice page",
            from: HomePage.Training,
            screens: [Menu, Practice, Menu],
            page: HomePage.Training,
        },
        {
            name: "the tutorial started from Home's first-run prompt",
            from: HomePage.Modes,
            screens: [Menu, Practice, Menu],
            page: HomePage.Modes,
        },
        {
            name: "a match found on the Practice page",
            from: HomePage.Training,
            screens: [Menu, None, Menu],
            page: HomePage.Modes,
        },
        {
            name: "a match found in a Practice mode",
            from: HomePage.Training,
            screens: [Menu, Practice, None, Menu],
            page: HomePage.Modes,
        },
        {
            name: "a private match's setup",
            from: HomePage.Training,
            screens: [Menu, PrivateSetup, Menu],
            page: HomePage.Modes,
        },
    ])("is $page after $name", ({ from, screens, page }) => {
        expect(playScreens(from, screens)).toBe(page);
    });
});

describe("the drill the Practice page returns to", () => {
    it("is kept from the court to the page, and forgotten once a Practice mode starts from it", () => {
        const { rerender } = renderHook(
            ({ screen }) => useHomePageOffMenu(screen),
            { initialProps: { screen: Practice } },
        );
        useHomePage.getState().openTrainingFrom(DrillKind.Dig);
        rerender({ screen: Menu });
        expect(useHomePage.getState()).toMatchObject({
            page: HomePage.Training,
            returnDrill: DrillKind.Dig,
        });
        //  A lesson picked there ends back on the page, which no court's
        //  key opened.
        rerender({ screen: Practice });
        rerender({ screen: Menu });
        expect(useHomePage.getState()).toMatchObject({
            page: HomePage.Training,
            returnDrill: null,
        });
    });
});

describe("Home's page after a reload", () => {
    it.each([HomePage.Training, HomePage.Modes])(
        "is %s after a Practice mode started from it",
        (from) => {
            playScreens(from, [Menu, Practice]);
            expect(reload([Practice, Menu])).toBe(from);
        },
    );

    it("holds through a second reload", () => {
        playScreens(HomePage.Training, [Menu, Practice]);
        reload([Practice]);
        expect(reload([Practice, Menu])).toBe(HomePage.Training);
    });

    it("is the modes where no Practice mode ran", () => {
        playScreens(HomePage.Training, [Menu]);
        expect(reload([Menu])).toBe(HomePage.Modes);
    });

    it.each([
        { name: "the menu", screens: [Menu, Practice, Menu] },
        {
            name: "the menu after a match",
            screens: [Menu, Practice, None, Menu],
        },
        {
            name: "a private match's setup",
            screens: [Menu, Practice, PrivateSetup],
        },
        {
            name: "a match room before its match",
            screens: [Menu, Practice, None, Assembling],
        },
    ])("keeps nothing once $name shows", ({ screens }) => {
        playScreens(HomePage.Training, screens);
        expect(sessionStorage.getItem(storageKey)).toBeNull();
        expect(reload([Practice, Menu])).toBe(HomePage.Modes);
    });

    it("is a later mode's own start, not an earlier one's", () => {
        playScreens(HomePage.Training, [Menu, Practice, Menu]);
        cleanup();
        playScreens(HomePage.Modes, [Menu, Practice]);
        expect(reload([Practice, Menu])).toBe(HomePage.Modes);
    });

    it("is the modes for a value it does not know", () => {
        sessionStorage.setItem(storageKey, "shop");
        expect(reload([Practice, Menu])).toBe(HomePage.Modes);
    });

    it("is the modes where the tab's storage refuses", () => {
        for (const method of ["getItem", "setItem", "removeItem"] as const)
            vi.spyOn(Storage.prototype, method).mockImplementation(() => {
                throw new Error("refused");
            });
        playScreens(HomePage.Training, [Menu, Practice]);
        expect(reload([Practice, Menu])).toBe(HomePage.Modes);
    });
});
