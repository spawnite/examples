// @vitest-environment jsdom
import {
    CommandStatus,
    ConnectionNotice,
    RoomStatus,
    useLoading,
} from "@spawnite/engine";
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    baseFixture,
    createFixtureSource,
} from "../../../src/hud/carShop/fixtureSource";
import { BodyFile, useBodyFiles } from "../../../src/hud/carPreview/bodyFiles";
import { readKeyTurn } from "../../../src/hud/carPreview/showroomPlay";
import { useShowroom } from "../../../src/hud/carPreview/showroomState";
import { HomeScreen } from "../../../src/hud/home/HomeScreen";
import { modeButtonSelector } from "../../../src/hud/home/ModeColumn";
import { notInDeck, previewWords } from "../../../src/hud/carShop/words";
import { keyBodies } from "../../../src/views/car/carBodies";
import { CarShopSourceContext } from "../../../src/hud/carShop/source";
import { KeyHints } from "../../../src/hud/kit/menu";
import {
    isPartyAskShown,
    PartyAskKind,
    usePartyAsk,
} from "../../../src/hud/party/partyAsk";
import { PartyRole } from "../../../src/lobby/partyRole";
import {
    connectionWords,
    firstRunCopy,
    hintWords,
    modeWords,
    railWords,
    sheetWords,
    stripWords,
} from "../../../src/lobby/homeContent";
import { rankWords } from "../../../src/hud/rank/rankPageModel";
import {
    HomeMode,
    isFirstRunShown,
    readHomeColumn,
    readLearnPress,
    type HomeFacts,
} from "../../../src/lobby/homeModes";
import { LobbyTrait } from "../../../src/lobby/lobby";
import { RankTrait } from "../../../src/lobby/rank";
import { type StripView } from "../../../src/lobby/searchStrip";
import {
    HomeAction,
    HomeLink,
    readHomeLink,
    type HomeModel,
} from "../../../src/lobby/useHome";
import { Onboarding } from "../../../src/practice/progress";
import { RailTab, useRailTab } from "../../../src/lobby/homeRail";
import { HomePage, useHomePage } from "../../../src/lobby/homePage";
import type { RailScreenProps } from "../../../src/hud/home/railScreens";
import { TrainingFrame } from "../../../src/hud/practice/TrainingPage";
import { readTrainingTiles } from "../../../src/hud/practice/trainingTiles";
import { useHomeOverlay } from "../../../src/hud/home/homeOverlay";
import {
    clearSearchIntent,
    noteRoomCancel,
    pressCancel,
} from "../../../src/lobby/searchIntent";

//  The home drawn over each state of its model: the modes in the frames'
//  order with the one that works focused, the strip's Cancel on
//  its keys and the pad's buttons, the first-run prompt, the controls
//  sheet and the lost link. The rules behind each state are
//  `homeModes`', `searchStrip`'s and `homeHints`' own tests.

interface Taker {
    onKey?: (event: KeyboardEvent) => boolean | void;
    onCancel?: () => void;
    onGamepad?: (button: string) => boolean | void;
}
const held = vi.hoisted(() => {
    const takers: Taker[] = [];
    const cancels: (() => void)[] = [];
    /** The takers, the one taken last first. */
    const latest = () => [...takers].reverse();
    return {
        takers,
        afterLift: null as (() => void) | null,
        onKey: (event: KeyboardEvent) =>
            latest().some((taker) => taker.onKey?.(event) === true),
        //  As the engine routes the pad: B is `cancel` first, to the holder
        //  taken last, then the panels' own presses.
        onGamepad: (button: string) => {
            const front = cancels.at(-1);
            if (button === "east" && front) {
                front();
                return true;
            }
            return latest().some((taker) => taker.onGamepad?.(button) === true);
        },
        /** The `cancel` holders, `takeCancel`'s and `takeInput`'s
         *  `onCancel`, the one taken last at the end. */
        cancel: cancels,
        preferred: "keyboard-and-mouse",
        /** The traits a test gives the world, by trait. */
        traits: new Map<unknown, unknown>(),
        /** The screen's fill as `useFullscreen` answers it. */
        fullscreen: {
            isAvailable: true,
            isFullscreen: false,
            requestFullscreen: (): Promise<boolean> => Promise.resolve(true),
            exitFullscreen: (): Promise<boolean> => Promise.resolve(true),
        },
    };
});
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        runAfterLoadingScreen: (run: () => void) => {
            if (engine.useLoading.getState().covered) held.afterLift = run;
            else run();
            return () => {
                held.afterLift = null;
            };
        },
        //  As the engine routes them: each press to the panel taken last
        //  first, then to those taken before, until one takes it.
        takeInput: (options: Taker = {}) => {
            held.takers.push(options);
            const { onCancel } = options;
            if (onCancel) held.cancel.push(onCancel);
            return () => {
                held.takers.splice(held.takers.indexOf(options), 1);
                if (onCancel)
                    held.cancel.splice(held.cancel.indexOf(onCancel), 1);
            };
        },
        takeCancel: (close: () => void) => {
            held.cancel.push(close);
            return () => {
                held.cancel.splice(held.cancel.indexOf(close), 1);
            };
        },
        useFreeCursor: () => undefined,
        useWorld: () => ({}),
        useProducts: () => createFixtureSource(baseFixture),
        useSubscription: () => baseFixture.subscription,
        InCanvas: () => null,
        useFullscreen: () => held.fullscreen,
        //  The Rank page reads the player's rank and the lobby from the
        //  world, which holds only the traits a test gives it.
        usePlayer: () => undefined,
        useTrait: (_entity: unknown, trait: unknown) => held.traits.get(trait),
        useQueryFirst: () => undefined,
        usePreferredInput: () => held.preferred,
        //  A dialog the test reads in place, its cancel (Backspace on the
        //  page, B on the pad) a click on its marker.
        Modal: ({
            open,
            title,
            children,
            onClose,
            onCancel = onClose,
        }: {
            open: boolean;
            title: string;
            children: ReactNode;
            onClose?: () => void;
            onCancel?: () => void;
        }) =>
            open ? (
                <div role="dialog" aria-label={title}>
                    {children}
                    <button
                        hidden
                        data-testid="dialog-cancel"
                        onClick={onCancel}
                    />
                </div>
            ) : null,
        InputPrompt: () => <kbd>key</kbd>,
    };
});

/** The Rank page's facts as a seated player reads them: a placed rank
 *  and the lobby's record, so Play Ranked is not waiting on a load. */
function readyRank() {
    held.traits.set(LobbyTrait, { hasQueueService: true });
    held.traits.set(RankTrait, {
        isRatingAvailable: true,
        ordinal: 15,
        matchesPlayed: 9,
        change: null,
        blockedSecondsLeft: 0,
        blockedStatus: null,
    });
}

afterEach(() => {
    cleanup();
    usePartyAsk.setState({ open: null, lock: null, context: null });
    useRailTab.setState({ tab: RailTab.Home });
    useHomePage.setState({ page: HomePage.Modes });
    clearSearchIntent();
    useLoading.setState({ covered: false });
    held.cancel.length = 0;
    held.preferred = "keyboard-and-mouse";
    held.traits.clear();
    held.fullscreen = {
        isAvailable: true,
        isFullscreen: false,
        requestFullscreen: () => Promise.resolve(true),
        exitFullscreen: () => Promise.resolve(true),
    };
    window.localStorage.clear();
    window.sessionStorage.clear();
});

/** Jamie leading alone, connected, idle, placed, the lesson done. */
function facts(change: Partial<HomeFacts> = {}): HomeFacts {
    return {
        partySize: 1,
        isLeader: true,
        leaderName: "Jamie",
        isConnected: true,
        hasQueueService: true,
        isSearching: false,
        canCancelSearch: false,
        awayName: null,
        searchWaitSeconds: 0,
        rankedBlockedSeconds: 0,
        rank: { kind: "placed", label: "Gold II" },
        onboarding: Onboarding.Done,
        ...change,
    };
}

/** The home's model for `shown`, with `change` over it. */
function home(
    shown: HomeFacts = facts(),
    change: Partial<HomeModel> = {},
): HomeModel {
    const modelFacts = {
        ...shown,
        isLeaving: change.link === HomeLink.Leaving,
    };
    return {
        facts: modelFacts,
        link: shown.isConnected ? HomeLink.Connected : HomeLink.Lost,
        column: readHomeColumn(modelFacts),
        strip: null,
        members: [],
        invite: { isEnabled: shown.isConnected },
        isFirstRunShown: isFirstRunShown(shown),
        learnPress: readLearnPress(shown),
        endNotice: null,
        endPlay: null,
        notice: null,
        pressMode: vi.fn(),
        press: vi.fn(),
        ...change,
    };
}

const searching: StripView = {
    title: stripWords.searching("Quick Play"),
    clock: "0:22",
    line: stripWords.casualFilling,
    canCancel: true,
    isWorking: true,
    nextMode: HomeMode.Casual,
};

function button(name: string | RegExp) {
    return screen.getByRole("button", { name });
}

/** The stylesheet's rules for a mode row's faces, the engine's spans. */
function readRowSwapRules() {
    const styles = readFileSync(
        join(__dirname, "../../../src/styles.css"),
        "utf8",
    ).replace(/\/\*[\s\S]*?\*\//g, "");
    return [...styles.matchAll(/\.ss-modes \.ss-k-row > span[^{}]*\{[^{}]*\}/g)]
        .map(([rule]) => rule)
        .join("\n");
}

/** The first-run card's button `name`: its Learn to play shares the mode
 *  row's name, and the row hides under the card. */
function promptButton(name: string | RegExp) {
    const card = document.querySelector<HTMLElement>(".ss-first-run");
    if (!card) throw new Error("no first-run card");
    return within(card).getByRole("button", { name });
}

function key(code: string) {
    return held.onKey?.(new KeyboardEvent("keydown", { code }));
}

/** `key`, its store's change drawn before it returns. */
function pressKey(code: string) {
    let isTaken = false;
    act(() => {
        isTaken = key(code);
    });
    return isTaken;
}

/** A member's Leave party ask, open on the page as the lobby's host
 *  publishes it. */
function openLeavePartyAsk() {
    act(() => {
        const ask = usePartyAsk.getState();
        ask.publish({
            screen: "home",
            role: PartyRole.Member,
            playerId: "me",
            memberIds: ["ada", "me"],
        });
        ask.openAsk({ kind: PartyAskKind.LeaveParty });
    });
    expect(isPartyAskShown()).toBe(true);
}

/** The pad's `button`, its store's change drawn before it returns. */
function pressPad(button: string) {
    let isTaken = false;
    act(() => {
        isTaken = held.onGamepad(button);
    });
    return isTaken;
}

describe("HomeScreen", () => {
    it("gives members the party status and three actions in navigation order", () => {
        const member = facts({ partySize: 2, isLeader: false });
        const { rerender } = render(<HomeScreen home={home(member)} />);
        const modes = screen.getByRole("navigation", { name: "Modes" });
        expect(modes).toHaveTextContent("Jamie’s party");
        expect(modes).toHaveTextContent("Jamie picks the match");
        const actions = within(modes).getAllByRole("button");
        expect(actions).toEqual([
            button(modeWords.practice),
            button(modeWords.learnSheet),
            button("Leave party"),
        ]);
        expect(actions[0]).toHaveFocus();
        expect(modes.querySelectorAll(".ss-mode-slot.is-primary")).toHaveLength(
            1,
        );
        expect(actions[0].closest(".ss-mode-slot")).toHaveClass("is-primary");
        pressKey("ArrowDown");
        expect(actions[1]).toHaveFocus();
        pressKey("ArrowDown");
        expect(actions[2]).toHaveFocus();
        act(() => {
            usePartyAsk.getState().publish({
                screen: "home",
                role: PartyRole.Member,
                playerId: "me",
                memberIds: ["ada", "me"],
            });
            actions[2].click();
        });
        expect(isPartyAskShown()).toBe(true);
        expect(usePartyAsk.getState().open?.kind).toBe(PartyAskKind.LeaveParty);
        act(() => usePartyAsk.getState().publish(null));
        rerender(<HomeScreen home={home({ ...member, isLeader: true })} />);
        expect(button(modeWords.casual)).toHaveFocus();
        expect(
            screen.queryByRole("button", { name: "Leave party" }),
        ).toBeNull();
    });

    it("shows members when their party is searching or joining a match", () => {
        const member = facts({
            partySize: 2,
            isLeader: false,
            isSearching: true,
        });
        const { rerender } = render(<HomeScreen home={home(member)} />);
        const modes = screen.getByRole("navigation", { name: "Modes" });
        expect(modes).toHaveTextContent("Jamie is searching");
        rerender(<HomeScreen home={home({ ...member, isMatchFound: true })} />);
        expect(modes).toHaveTextContent("Match found");
        expect(button("Practice, Joining the match")).toBeDisabled();
        expect(button(modeWords.learnSheet)).toHaveFocus();
    });

    it("draws the solo home in the frames' order with Quick Play focused, and sends each press (V-02)", () => {
        const shown = home();
        render(<HomeScreen home={shown} />);
        const modes = within(screen.getByRole("navigation", { name: "Modes" }))
            .getAllByRole("button")
            .map((each) => each.getAttribute("aria-label"));
        expect(modes).toEqual([
            modeWords.casual,
            modeWords.ranked,
            modeWords.privateMatch,
            modeWords.practice,
            modeWords.learn,
        ]);
        expect(button(modeWords.casual)).toHaveFocus();
        expect(button(modeWords.ranked)).toHaveTextContent("Gold II");
        button(modeWords.casual).click();
        expect(shown.pressMode).toHaveBeenCalledWith(HomeMode.Casual);
        expect(screen.queryByText(hintWords.invite)).toBeNull();
        expect(screen.queryByRole("status", { name: /Searching/ })).toBeNull();
    });

    it("marks an overlay open while the first-run prompt or the controls sheet shows, so the plates stand aside", () => {
        const prompted = render(
            <HomeScreen home={home(facts({ onboarding: Onboarding.None }))} />,
        );
        expect(useHomeOverlay.getState().isOpen).toBe(true);
        prompted.unmount();
        expect(useHomeOverlay.getState().isOpen).toBe(false);
        render(<HomeScreen home={home(facts({ partySize: 2 }))} />);
        expect(useHomeOverlay.getState().isOpen).toBe(false);
        act(() => button(modeWords.learnSheet).click());
        expect(useHomeOverlay.getState().isOpen).toBe(true);
    });

    it("keeps Escape available to the platform under the prompt and controls sheet", () => {
        const { rerender } = render(
            <HomeScreen home={home(facts({ onboarding: Onboarding.None }))} />,
        );
        expect(
            button(railWords.settings).querySelector("kbd"),
        ).toHaveTextContent("Esc");
        rerender(<HomeScreen home={home(facts({ partySize: 2 }))} />);
        expect(
            button(railWords.settings).querySelector("kbd"),
        ).toHaveTextContent("Esc");
        act(() => button(modeWords.learnSheet).click());
        expect(
            button(railWords.settings).querySelector("kbd"),
        ).toHaveTextContent("Esc");
        act(() => screen.getByTestId("dialog-cancel").click());
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("draws no hint bar where the screen lists no hint", () => {
        render(<KeyHints hints={[]} />);
        expect(document.querySelector(".ss-k-hints")).toBeNull();
    });

    it("shows Boosted Volleyball as the home's title", () => {
        render(<HomeScreen home={home()} />);
        expect(screen.getByText("Boosted Volleyball")).toBeVisible();
    });

    it("focuses Private match first in a lobby of three, under the reason the queues are closed (V-04)", () => {
        render(<HomeScreen home={home(facts({ partySize: 3 }))} />);
        expect(button(modeWords.privateMatch)).toHaveFocus();
        expect(button("Quick Play, Party of 2 max")).toBeDisabled();
        pressKey("ArrowDown");
        expect(button(modeWords.practice)).toHaveFocus();
        pressKey("ArrowDown");
        expect(button(modeWords.learnSheet)).toHaveFocus();
    });

    it("opens the first-run prompt with Start focused, and sends Start and Skip, Backspace skipping (V-01)", () => {
        const shown = home(facts({ onboarding: Onboarding.None }));
        render(<HomeScreen home={shown} />);
        const prompt = screen.getByRole("dialog", {
            name: firstRunCopy.headline,
        });
        expect(within(prompt).getByText(firstRunCopy.line)).toBeVisible();
        expect(prompt.querySelectorAll("p")).toHaveLength(1);
        expect(promptButton(firstRunCopy.start)).toHaveFocus();
        //  The real dialog's showModal() focuses its autofocus control, or
        //  else the pane round the card, so Start is marked for it.
        expect(promptButton(firstRunCopy.start)).toHaveAttribute("autofocus");
        promptButton(firstRunCopy.start).click();
        expect(shown.press).toHaveBeenCalledWith(HomeAction.StartLesson);
        button(firstRunCopy.skip).click();
        expect(shown.press).toHaveBeenCalledWith(HomeAction.SkipFirstRun);
        vi.mocked(shown.press).mockClear();
        act(() => held.cancel.at(-1)?.());
        expect(shown.press).toHaveBeenLastCalledWith(HomeAction.SkipFirstRun);
        vi.mocked(shown.press).mockClear();
        //  The dialog's cancel, the pad's B, skips too.
        act(() => screen.getByTestId("dialog-cancel").click());
        expect(shown.press).toHaveBeenCalledWith(HomeAction.SkipFirstRun);
        expect(screen.queryByText("Controller also works")).toBeNull();
    });

    it("highlights Learn to play before the page can take focus", () => {
        const sheet = document.createElement("style");
        const styles = readFileSync(
            join(__dirname, "../../../src/styles.css"),
            "utf8",
        );
        sheet.textContent = [
            ...styles.matchAll(/\.ss-first-run-actions[^{}]*\{[^{}]*\}/g),
        ]
            .map(([rule]) => rule)
            .join("\n");
        document.head.append(sheet);
        try {
            render(
                <HomeScreen
                    home={home(facts({ onboarding: Onboarding.None }))}
                />,
            );
            const start = promptButton(firstRunCopy.start);
            const skip = promptButton(firstRunCopy.skip);
            const face = start.querySelector(".ss-k-face");
            if (!face) throw new Error("Learn to play has no button face.");
            start.blur();
            expect(start).not.toHaveFocus();
            expect(getComputedStyle(face).backgroundColor).toBe(
                "var(--ss-k-focus-fill)",
            );
            skip.focus();
            expect(getComputedStyle(face).backgroundColor).not.toBe(
                "var(--ss-k-focus-fill)",
            );
        } finally {
            sheet.remove();
        }
    });

    it("keeps a first-run choice for Enter across empty space and a loss of focus", async () => {
        const shown = home(facts({ onboarding: Onboarding.None }));
        render(<HomeScreen home={shown} />);
        const start = promptButton(firstRunCopy.start);
        const skip = button(firstRunCopy.skip);
        const line = screen.getByText(firstRunCopy.line);
        fireEvent.pointerOver(line);
        expect(start).toHaveFocus();
        await act(async () => start.blur());
        expect(start).toHaveFocus();
        fireEvent.pointerOver(skip);
        expect(skip).toHaveFocus();
        fireEvent.pointerOver(line);
        await act(async () => skip.blur());
        expect(skip).toHaveFocus();
        fireEvent.pointerOver(start);
        expect(start).toHaveFocus();
        expect(shown.press).not.toHaveBeenCalled();
        fireEvent.click(screen.getByTestId("dialog-cancel"));
        expect(shown.press).toHaveBeenCalledExactlyOnceWith(
            HomeAction.SkipFirstRun,
        );
    });

    it("focuses the prompt's Start once the loading cover lifts, the page inert under it", () => {
        act(() => useLoading.setState({ covered: true }));
        render(
            <HomeScreen home={home(facts({ onboarding: Onboarding.None }))} />,
        );
        expect(screen.queryByRole("dialog")).toBeNull();
        //  The engine clears covered at the start of the fade.
        act(() => useLoading.setState({ covered: false }));
        expect(screen.queryByRole("dialog")).toBeNull();
        act(() => held.afterLift?.());
        expect(promptButton(firstRunCopy.start)).toHaveFocus();
    });

    it("lands on Quick Play after Skip without removing Start here", async () => {
        const shown = home(facts({ onboarding: Onboarding.None }));
        const { rerender } = render(<HomeScreen home={shown} />);
        fireEvent.click(promptButton(firstRunCopy.skip));
        rerender(<HomeScreen home={{ ...shown, isFirstRunShown: false }} />);
        await act(
            () => new Promise((resolve) => requestAnimationFrame(resolve)),
        );
        expect(button(modeWords.casual)).toHaveFocus();
        expect(screen.getByText(modeWords.learnTag)).toBeVisible();
    });

    it("gives the focus to Learn to play once the first-run prompt closes, while it carries Start here", async () => {
        const shown = home(facts({ onboarding: Onboarding.None }));
        const { rerender } = render(<HomeScreen home={shown} />);
        expect(promptButton(firstRunCopy.start)).toHaveFocus();
        rerender(
            <HomeScreen
                home={home(facts({ onboarding: Onboarding.Skipped }))}
            />,
        );
        //  The real dialog hands the focus back as it closes, after the
        //  home's own effect.
        act(() => button(modeWords.ranked).focus());
        await act(
            () => new Promise((resolve) => requestAnimationFrame(resolve)),
        );
        expect(button(modeWords.learn)).toHaveFocus();
    });

    it("focuses Learn to play first while it carries Start here", () => {
        render(
            <HomeScreen
                home={home(facts({ onboarding: Onboarding.Skipped }))}
            />,
        );
        expect(button(modeWords.learn)).toHaveFocus();
        expect(
            document.querySelector(".ss-mode-slot.is-mode-learn .ss-k-tag"),
        ).toHaveTextContent(modeWords.learnTag);
        //  Quick Play stays the main button.
        expect(
            document.querySelector(".ss-mode-slot.is-mode-casual"),
        ).toHaveClass("is-primary");
        expect(
            document.querySelector(".ss-mode-slot.is-mode-casual button"),
        ).toHaveClass("ss-k-main");
    });

    it("moves the focus from Learn to play to Quick Play once the lesson no longer carries Start here (V-02)", () => {
        const { rerender } = render(
            <HomeScreen
                home={home(facts({ onboarding: Onboarding.Skipped }))}
            />,
        );
        expect(button(modeWords.learn)).toHaveFocus();
        rerender(
            <HomeScreen home={home(facts({ onboarding: Onboarding.Done }))} />,
        );
        expect(button(modeWords.casual)).toHaveFocus();
    });

    it("leaves the focus where the player moved it when Start here leaves Learn to play", () => {
        const { rerender } = render(
            <HomeScreen
                home={home(facts({ onboarding: Onboarding.Skipped }))}
            />,
        );
        act(() => button(modeWords.ranked).focus());
        rerender(
            <HomeScreen home={home(facts({ onboarding: Onboarding.Done }))} />,
        );
        expect(button(modeWords.ranked)).toHaveFocus();
    });

    it("moves the focus down and up the home's rows on the arrow keys, past a closed card and up onto the rail", () => {
        render(<HomeScreen home={home(facts({ hasQueueService: false }))} />);
        expect(button(modeWords.casual)).toHaveFocus();
        //  Ranked is closed without the queue service.
        expect(pressKey("ArrowDown")).toBe(true);
        expect(button(modeWords.privateMatch)).toHaveFocus();
        pressKey("ArrowDown");
        expect(button(modeWords.practice)).toHaveFocus();
        pressKey("ArrowDown");
        expect(button(modeWords.learn)).toHaveFocus();
        // The last row keeps the focus.
        expect(pressKey("ArrowDown")).toBe(true);
        expect(button(modeWords.learn)).toHaveFocus();
        pressKey("ArrowUp");
        pressKey("ArrowUp");
        pressKey("ArrowUp");
        expect(button(modeWords.casual)).toHaveFocus();
        pressKey("ArrowUp");
        expect(button(railWords.home)).toHaveFocus();
        pressKey("ArrowDown");
        expect(button(modeWords.casual)).toHaveFocus();
    });

    it("finds the rows again on an arrow where the focus has left them", () => {
        render(<HomeScreen home={home()} />);
        act(() => (document.activeElement as HTMLElement).blur());
        expect(pressKey("ArrowDown")).toBe(true);
        expect(button(modeWords.casual)).toHaveFocus();
    });

    it("steps the rail's tabs on the left and right arrows, the focus on the rail staying on it", () => {
        render(<HomeScreen home={home()} />);
        expect(pressKey("ArrowLeft")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Rank);
        expect(pressKey("ArrowRight")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Home);
        act(() => button(railWords.home).focus());
        pressKey("ArrowLeft");
        expect(useRailTab.getState().tab).toBe(RailTab.Rank);
        expect(button(railWords.rank)).toHaveFocus();
    });

    it("comes down from the rail onto the top row, not the first focus", () => {
        render(
            <HomeScreen
                home={home(facts({ onboarding: Onboarding.Skipped }))}
            />,
        );
        expect(button(modeWords.learn)).toHaveFocus();
        act(() => button(railWords.home).focus());
        pressKey("ArrowDown");
        expect(button(modeWords.casual)).toHaveFocus();
    });

    it("opens Rank with its action closed on the rail's tab, with Back a step down from it", () => {
        render(<HomeScreen home={home(facts({ hasQueueService: false }))} />);
        pressKey("ArrowLeft");
        expect(useRailTab.getState().tab).toBe(RailTab.Rank);
        expect(button(railWords.rank)).toHaveFocus();
        pressKey("ArrowDown");
        expect(button(hintWords.back)).toHaveFocus();
        pressKey("ArrowUp");
        expect(button(railWords.rank)).toHaveFocus();
    });

    it("keeps the focus on the rail's tab where the destination has no open row", () => {
        render(
            <HomeScreen
                home={home(facts({ hasQueueService: false }))}
                screens={{ [RailTab.Rank]: () => null }}
            />,
        );
        expect(button(modeWords.casual)).toHaveFocus();
        pressKey("ArrowLeft");
        expect(useRailTab.getState().tab).toBe(RailTab.Rank);
        //  Left unmounted the focused card, and the page has no control,
        //  so the focus waits on the tab before any other key.
        expect(button(railWords.rank)).toHaveFocus();
        expect(pressKey("ArrowDown")).toBe(true);
        expect(button(railWords.rank)).toHaveFocus();
        expect(pressKey("ArrowUp")).toBe(true);
        expect(button(railWords.rank)).toHaveFocus();
    });

    it("leaves the arrows to a dialog in front of the home", () => {
        render(
            <HomeScreen home={home(facts({ onboarding: Onboarding.None }))} />,
        );
        expect(promptButton(firstRunCopy.start)).toHaveFocus();
        expect(pressKey("ArrowDown")).toBe(false);
        expect(pressKey("ArrowRight")).toBe(false);
        expect(useRailTab.getState().tab).toBe(RailTab.Home);
    });

    it("leaves Invite and the rail's keys to a party ask in front, wherever the focus went, and acts again once it closes", () => {
        const shown = home(facts({ partySize: 2, isLeader: false }));
        render(<HomeScreen home={shown} />);
        openLeavePartyAsk();
        //  The focus on the page's body, as the ask's pressed button turns
        //  disabled.
        (document.activeElement as HTMLElement | null)?.blur();
        expect(pressKey("KeyI")).toBe(false);
        expect(pressPad("north")).toBe(false);
        expect(pressKey("KeyP")).toBe(false);
        expect(pressPad("select")).toBe(false);
        expect(pressKey("KeyE")).toBe(false);
        expect(shown.press).not.toHaveBeenCalled();
        expect(useRailTab.getState().tab).toBe(RailTab.Home);
        act(() => usePartyAsk.getState().publish(null));
        expect(pressKey("KeyI")).toBe(true);
        expect(shown.press).toHaveBeenCalledWith(HomeAction.Invite);
    });

    it("moves View to Party alone without asking the app to open it", () => {
        const shown = home();
        render(<HomeScreen home={shown} />);
        expect(pressPad("select")).toBe(true);
        expect(screen.getByRole("button", { name: "Party" })).toHaveFocus();
        expect(shown.press).not.toHaveBeenCalled();
    });

    const reconnecting = {
        awayName: "Bea",
        awayId: "bea",
        awayHoldSeconds: 42,
    };

    it.each([
        { partySize: 2, initial: modeWords.casual, searchWaitSeconds: 0 },
        { partySize: 4, initial: modeWords.privateMatch, searchWaitSeconds: 0 },
        { partySize: 2, initial: modeWords.privateMatch, searchWaitSeconds: 5 },
    ])(
        "in a party of $partySize, moves focus from $initial to Practice on disconnect",
        ({ partySize, initial, searchWaitSeconds }) => {
            const party = facts({ partySize, searchWaitSeconds });
            const waiting = home({ ...party, ...reconnecting });
            const { rerender, container } = render(
                <HomeScreen home={home(party)} training={TrainingFixture} />,
            );
            expect(button(initial)).toHaveFocus();
            const firstFocus = vi.fn();
            container.addEventListener(
                "focusin",
                (event) => firstFocus(event.target),
                { once: true },
            );
            rerender(<HomeScreen home={waiting} training={TrainingFixture} />);
            expect(button("Remove Bea")).toBeEnabled();
            const practice = button(modeWords.practice);
            expect(practice).toHaveFocus();
            expect(firstFocus).toHaveBeenCalledWith(practice);
            act(() => practice.click());
            act(() => button("Training fixture").click());
            expect(waiting.pressMode).not.toHaveBeenCalled();
            rerender(
                <HomeScreen home={home(party)} training={TrainingFixture} />,
            );
            expect(button(modeWords.practice)).toHaveFocus();
        },
    );

    it.each([modeWords.practice, modeWords.learnSheet])(
        "keeps the leader on %s through a teammate's disconnect and return",
        (choice) => {
            const party = facts({ partySize: 2 });
            const waiting = home({ ...party, ...reconnecting });
            const { rerender } = render(<HomeScreen home={home(party)} />);
            act(() => button(choice).focus());
            rerender(<HomeScreen home={waiting} />);
            expect(button(choice)).toHaveFocus();
            rerender(<HomeScreen home={home(party)} />);
            expect(button(choice)).toHaveFocus();
        },
    );

    it("leaves focus in Chat when a teammate disconnects or returns", () => {
        const party = facts({ partySize: 2 });
        const { container, rerender } = render(
            <HomeScreen home={home(party)} />,
        );
        // Chat lives in a separate HUD beside Home.
        const chat = document.createElement("input");
        container.after(chat);
        act(() => chat.focus());
        rerender(<HomeScreen home={home({ ...party, ...reconnecting })} />);
        expect.soft(chat).toHaveFocus();
        act(() => chat.focus());
        rerender(<HomeScreen home={home(party)} />);
        expect(chat).toHaveFocus();
    });

    it("keeps Remove beside the inline wait and out of first focus", () => {
        const shown = home(facts({ partySize: 2, ...reconnecting }));
        render(<HomeScreen home={shown} />);
        const wait = "Waiting up to 0:42 for Bea to reconnect";
        const quick = button(`Quick Play, ${wait}`);
        expect(quick).toBeDisabled();
        expect(quick).toHaveTextContent(wait);
        expect(screen.getAllByText(wait)).toHaveLength(1);
        const modes = screen.getByRole("navigation", { name: "Modes" });
        expect(modes.querySelector(".ss-k-lock, .ss-k-plate")).toBeNull();
        const remove = within(modes).getByRole("button", {
            name: "Remove Bea",
        });
        //  No focus that seeks Quick Play lands on a press that removes a
        //  friend.
        expect(remove).not.toHaveFocus();
        expect(
            document.querySelector(modeButtonSelector(HomeMode.Casual)),
        ).toBe(quick);
        act(() => {
            usePartyAsk.getState().publish({
                screen: "home",
                role: PartyRole.Leader,
                playerId: "me",
                memberIds: ["me", "bea"],
            });
        });
        act(() => remove.click());
        expect(usePartyAsk.getState().open).toMatchObject({
            kind: PartyAskKind.Remove,
            targetId: "bea",
            targetName: "Bea",
        });
    });

    it("leaves Invite to a dialog that holds the focus", () => {
        const shown = home(facts({ partySize: 2, isLeader: false }));
        render(
            <>
                <HomeScreen home={shown} />
                <div role="dialog" aria-label="ask">
                    <button>Stay</button>
                </div>
            </>,
        );
        act(() => screen.getByRole("button", { name: "Stay" }).focus());
        expect(pressKey("KeyI")).toBe(false);
        expect(shown.press).not.toHaveBeenCalled();
    });

    it("leaves the search's Cancel to a party ask in front", () => {
        const shown = home(facts({ isSearching: true }), { strip: searching });
        render(<HomeScreen home={shown} />);
        openLeavePartyAsk();
        expect(pressKey("KeyX")).toBe(false);
        expect(pressPad("west")).toBe(false);
        expect(shown.press).not.toHaveBeenCalled();
    });

    it("fills the screen from the rail's Fullscreen beside Settings, and leaves it from the same button", () => {
        const request = vi.fn(() => Promise.resolve(true));
        const exit = vi.fn(() => Promise.resolve(true));
        held.fullscreen = {
            isAvailable: true,
            isFullscreen: false,
            requestFullscreen: request,
            exitFullscreen: exit,
        };
        const { rerender } = render(<HomeScreen home={home()} />);
        const fill = button(railWords.fullscreen);
        expect(fill.nextElementSibling).toBe(button(railWords.settings));
        fill.click();
        expect(request).toHaveBeenCalledTimes(1);
        held.fullscreen = { ...held.fullscreen, isFullscreen: true };
        rerender(<HomeScreen home={home()} />);
        button(railWords.exitFullscreen).click();
        expect(exit).toHaveBeenCalledTimes(1);
    });

    it("draws no Fullscreen where the browser cannot fill the screen", () => {
        held.fullscreen = { ...held.fullscreen, isAvailable: false };
        render(<HomeScreen home={home()} />);
        expect(
            screen.queryByRole("button", { name: railWords.fullscreen }),
        ).toBeNull();
    });

    it("opens the controls sheet for Learn to play in a lobby of two, and closes it on Got it (V-10)", () => {
        const shown = home(facts({ partySize: 2, isLeader: false }));
        render(<HomeScreen home={shown} />);
        act(() => button(modeWords.learnSheet).click());
        expect(shown.pressMode).not.toHaveBeenCalled();
        const sheet = screen.getByRole("dialog", { name: sheetWords.title });
        expect(within(sheet).getByText("Set the ball")).toBeVisible();
        //  An axis shows each of its keys in its own cap on the keyboard.
        const drive = within(sheet)
            .getByText("Drive and brake")
            .closest("tr") as HTMLElement;
        expect(drive.querySelectorAll(".ss-sheet-live kbd")).toHaveLength(2);
        //  Reset, the one button every practice activity shares.
        expect(within(sheet).getByText(sheetWords.reset)).toBeVisible();
        expect(within(sheet).getByText("D-pad down")).toBeVisible();
        //  The scoreboard a match shows while its key is held.
        expect(
            within(sheet).getByText("Scoreboard (hold, in a match)"),
        ).toBeVisible();
        expect(within(sheet).getByText("View")).toBeVisible();
        expect(within(sheet).getByText(sheetWords.practice)).toBeVisible();
        act(() => button(sheetWords.done).click());
        expect(screen.queryByRole("dialog")).toBeNull();
        //  The dialog's cancel, the pad's B, closes it too.
        act(() => button(modeWords.learnSheet).click());
        act(() => screen.getByTestId("dialog-cancel").click());
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("gives Got it the focus again once the dialog has opened, which leaves it on the page's body", async () => {
        render(<HomeScreen home={home(facts({ partySize: 2 }))} />);
        act(() => button(modeWords.learnSheet).click());
        //  The engine's native dialog opens in its own effect after the
        //  sheet's, and Chromium leaves the focus on the body.
        act(() => (document.activeElement as HTMLElement | null)?.blur());
        await act(
            () => new Promise((resolve) => requestAnimationFrame(resolve)),
        );
        expect(button(sheetWords.done)).toHaveFocus();
    });

    it("starts the lesson from Learn to play for a leader alone", () => {
        const shown = home();
        render(<HomeScreen home={shown} />);
        button(modeWords.learn).click();
        expect(shown.pressMode).toHaveBeenCalledWith(HomeMode.Learn);
    });

    it("keeps Cancel focused while the searcher's party shortcut opens invites alone", () => {
        const shown = home(
            facts({ isSearching: true, canCancelSearch: true }),
            { strip: searching },
        );
        render(<HomeScreen home={shown} />);
        expect(button(stripWords.cancel)).toHaveFocus();
        expect(pressKey("KeyP")).toBe(true);
        expect(shown.press).toHaveBeenCalledExactlyOnceWith(HomeAction.Friends);
        expect(button(stripWords.cancel)).toHaveFocus();
    });

    it("shows the search strip with Cancel on X and the pad's X, the queues closed (V-14)", () => {
        const shown = home(
            facts({ isSearching: true, canCancelSearch: true }),
            { strip: searching },
        );
        render(<HomeScreen home={shown} />);
        expect(screen.getByText(searching.title)).toBeVisible();
        //  The strip alone says so: Quick Play turns gray, with no words
        //  of its own that could go stale once the match is found.
        expect(screen.queryByText(modeWords.searching)).toBeNull();
        expect(button(modeWords.casual)).toHaveClass("is-muted");
        expect(button(modeWords.casual)).toBeDisabled();
        button(stripWords.cancel).click();
        expect(shown.press).toHaveBeenCalledWith(HomeAction.CancelSearch);
        expect(key("KeyX")).toBe(true);
        expect(held.onGamepad?.("west")).toBe(true);
        expect(shown.press).toHaveBeenCalledTimes(3);
        //  Cancel is named once, on the strip: the hint row never repeats
        //  it.
        expect(
            [...document.querySelectorAll(".ss-k-hint")].some((hint) =>
                hint.textContent?.endsWith(hintWords.cancelSearch),
            ),
        ).toBe(false);
    });

    it.each([HomeMode.Casual, HomeMode.Ranked] as const)(
        "keeps the closed modes quiet during a %s search",
        (searchMode) => {
            const shown = home(
                facts({ isSearching: true, canCancelSearch: true, searchMode }),
                { strip: searching },
            );
            render(<HomeScreen home={shown} />);
            const quickPlay = button("Quick Play");
            expect(quickPlay).toBeDisabled();
            expect(quickPlay).toHaveClass("is-muted");
            expect(
                quickPlay.querySelector(".ss-k-lock, .ss-k-confirm"),
            ).toBeNull();
            act(() => quickPlay.click());
            expect(shown.pressMode).not.toHaveBeenCalled();
            expect(
                button(modeWords.privateMatch).querySelector(".ss-k-lock"),
            ).toBeNull();
            expect(button(stripWords.cancel)).toHaveFocus();
        },
    );

    it("shows the limit on both closed queues without a lock or a notice", () => {
        const shown = home(facts({ partySize: 4 }));
        render(<HomeScreen home={shown} />);
        const modes = screen.getByRole("navigation", { name: "Modes" });
        expect(modes.querySelector(".ss-k-lock, .ss-k-plate")).toBeNull();
        for (const title of ["Quick Play", "Play Ranked"]) {
            const queue = button(`${title}, Party of 2 max`);
            expect(queue).toBeDisabled();
            expect(queue).toHaveTextContent("Party of 2 max");
            queue.click();
        }
        expect(shown.pressMode).not.toHaveBeenCalled();
        expect(button(modeWords.privateMatch)).toHaveFocus();
    });

    it("shows an absent teammate once in the closed rows, ahead of the cap", () => {
        render(
            <HomeScreen
                home={home(
                    facts({
                        partySize: 4,
                        awayName: "Bo",
                        isAwayElsewhere: true,
                    }),
                )}
            />,
        );
        const modes = screen.getByRole("navigation", { name: "Modes" });
        expect(modes.querySelector(".ss-k-lock, .ss-k-plate")).toBeNull();
        expect(modes).not.toHaveTextContent("Party of 2 max");
        expect(screen.getByText("Waiting for Bo to come back")).toBeVisible();
        for (const title of ["Play Ranked", "Custom match"])
            expect(button(`${title}, Waiting`)).toBeDisabled();
        expect(button(modeWords.practice)).toHaveFocus();
    });

    it("cuts from Learn to play to View controls as a search starts, with one label showing", () => {
        const sheet = document.createElement("style");
        sheet.textContent = readRowSwapRules();
        document.head.append(sheet);
        try {
            const { rerender } = render(<HomeScreen home={home()} />);
            const row = button(modeWords.learn);
            rerender(
                <HomeScreen
                    home={home(
                        facts({ isSearching: true, canCancelSearch: true }),
                        { strip: searching },
                    )}
                />,
            );
            //  The same button, so a focus on it stays.
            expect(button(modeWords.learnSheet)).toBe(row);
            //  The engine's button keeps the leaving face for its fade.
            const faces = [...row.children].map((face) => ({
                text: face.textContent,
                style: getComputedStyle(face),
            }));
            expect(faces).toHaveLength(2);
            const shown = faces.filter(
                ({ style }) => style.visibility !== "hidden",
            );
            expect(shown.map(({ text }) => text)).toEqual([
                expect.stringContaining(modeWords.learnSheet),
            ]);
            //  At full strength from its first frame.
            expect(shown[0]?.style.opacity).toBe("1");
            expect(shown[0]?.style.transform).toBe("none");
        } finally {
            sheet.remove();
        }
    });

    it("hands the focus, after Cancel, to the Play button the strip's two presses name", () => {
        const ranked: StripView = {
            ...searching,
            title: stripWords.searching("Ranked"),
            clock: "0:46",
            line: stripWords.friendKeepsGoing("Alex"),
            nextMode: HomeMode.Ranked,
        };
        const during = home(facts({ isSearching: true, partySize: 2 }), {
            strip: ranked,
        });
        const { rerender } = render(<HomeScreen home={during} />);
        act(() => button(stripWords.cancel).click());
        expect(during.press).toHaveBeenCalledWith(HomeAction.CancelSearch);
        //  The home's hook keeps Quick Play, the second press, as the press
        //  lands.
        pressCancel();
        rerender(
            <HomeScreen
                home={{ ...home(facts({ partySize: 2 })), press: during.press }}
            />,
        );
        expect(button(modeWords.casual)).toHaveFocus();
    });

    it("hands the focus to the searched mode's Play once a friend's arrival cancels the search (V-16, V-17)", () => {
        const cancelling = home(facts({ isSearching: true, partySize: 2 }), {
            strip: {
                ...searching,
                title: stripWords.friendCancels("Alex"),
                clock: null,
                line: stripWords.friendCancelsLine,
                canCancel: false,
                nextMode: HomeMode.Ranked,
            },
        });
        const { rerender } = render(<HomeScreen home={cancelling} />);
        //  The home's hook keeps the room's cancel's Play.
        noteRoomCancel(HomeMode.Ranked);
        rerender(
            <HomeScreen
                home={home(facts({ partySize: 2 }), {
                    endNotice: stripWords.cancelledForFriend("Play Ranked"),
                })}
            />,
        );
        expect(button(modeWords.ranked)).toHaveFocus();
    });

    it("hands the focus to the searched mode's Play where the page never drew the room's cancel", () => {
        const ranked: StripView = {
            ...searching,
            title: stripWords.searching("Ranked"),
            clock: "0:46",
            line: null,
        };
        const { rerender } = render(
            <HomeScreen
                home={home(facts({ isSearching: true, partySize: 2 }), {
                    strip: ranked,
                })}
            />,
        );
        expect(button(stripWords.cancel)).toHaveFocus();
        //  Searching straight to the party's change: no Cancelling drawn.
        rerender(
            <HomeScreen
                home={home(facts({ partySize: 2 }), {
                    endNotice: stripWords.cancelledForFriend("Play Ranked"),
                    endPlay: HomeMode.Ranked,
                })}
            />,
        );
        expect(button(modeWords.ranked)).toHaveFocus();
    });

    it("hands the focus to the searched mode's Play on a page that arrives after the room's cancel, once", () => {
        const ended = home(facts({ partySize: 2 }), {
            endNotice: stripWords.cancelledForFriend("Play Ranked"),
            endPlay: HomeMode.Ranked,
        });
        const { rerender } = render(<HomeScreen home={ended} />);
        expect(button(modeWords.ranked)).toHaveFocus();
        //  The leader moves on, and the focus effect's next run, here the
        //  cover's return and lift, leaves the focus there.
        act(() => button(modeWords.casual).focus());
        act(() => useLoading.setState({ covered: true }));
        rerender(<HomeScreen home={{ ...ended }} />);
        act(() => useLoading.setState({ covered: false }));
        rerender(<HomeScreen home={{ ...ended }} />);
        expect(button(modeWords.casual)).toHaveFocus();
    });

    it("hands the focus to the room's cancel's Play on the return from Practice, where the search ended", () => {
        noteRoomCancel(HomeMode.Ranked);
        render(
            <HomeScreen
                home={home(facts({ partySize: 2 }), {
                    endNotice: stripWords.cancelledForFriend("Play Ranked"),
                })}
            />,
        );
        expect(button(modeWords.ranked)).toHaveFocus();
    });

    it("moves the focus from Play Ranked, whose row stays open while it searches, to the strip's Cancel", () => {
        const { rerender } = render(<HomeScreen home={home()} />);
        act(() => button(modeWords.ranked).focus());
        rerender(
            <HomeScreen
                home={home(
                    facts({ isSearching: true, searchMode: HomeMode.Ranked }),
                    {
                        strip: {
                            ...searching,
                            title: stripWords.searching("Ranked"),
                        },
                    },
                )}
            />,
        );
        expect(button(modeWords.ranked)).toBeEnabled();
        expect(button(modeWords.ranked).querySelector("kbd")).toBeNull();
        expect(button(stripWords.cancel)).toHaveFocus();
    });

    it("moves the focus from the Play button a search closes to the strip's Cancel", () => {
        const { rerender } = render(<HomeScreen home={home()} />);
        expect(button(modeWords.casual)).toHaveFocus();
        rerender(
            <HomeScreen
                home={home(facts({ isSearching: true }), { strip: searching })}
            />,
        );
        expect(button(stripWords.cancel)).toHaveFocus();
    });

    it("gives Cancel the focus back when a cancel the queue never answered returns to searching", () => {
        const during = home(facts({ isSearching: true }), { strip: searching });
        const { rerender } = render(<HomeScreen home={during} />);
        act(() => button(stripWords.cancel).click());
        rerender(
            <HomeScreen
                home={{
                    ...during,
                    strip: {
                        ...searching,
                        title: stripWords.cancelling,
                        clock: null,
                        line: null,
                        canCancel: false,
                        nextMode: null,
                    },
                }}
            />,
        );
        act(() => {
            if (document.activeElement instanceof HTMLElement)
                document.activeElement.blur();
        });
        rerender(<HomeScreen home={during} />);
        expect(button(stripWords.cancel)).toHaveFocus();
    });

    it("offers only destinations with a screen on the rail", () => {
        render(<HomeScreen home={home()} />);
        const rail = screen.getByRole("banner");
        expect(
            within(rail)
                .getAllByRole("button")
                .map((each) => each.getAttribute("aria-label")),
        ).toEqual([
            railWords.home,
            railWords.garage,
            railWords.shop,
            railWords.rank,
            railWords.fullscreen,
            railWords.settings,
        ]);
        for (const label of [
            railWords.home,
            railWords.garage,
            railWords.shop,
            railWords.rank,
        ])
            expect(
                within(rail).getByRole("button", { name: label }),
            ).toBeEnabled();
        expect(rail.querySelector(".ss-rail-tabs kbd")).toBeNull();
    });

    it("steps through Garage, Shop and Rank with keys and shoulders, wrapping at the ends", () => {
        readyRank();
        render(<HomeScreen home={home()} />);
        expect(pressKey("KeyE")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Garage);
        expect(pressKey("KeyE")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Shop);
        expect(pressKey("KeyE")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Rank);
        expect(document.querySelector(".ss-home-live .ss-rank")).toBeVisible();
        expect(
            screen.queryByRole("button", { name: modeWords.casual }),
        ).toBeNull();
        expect(pressKey("KeyE")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Home);
        expect(pressPad("right-shoulder")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Garage);
        expect(pressPad("right-shoulder")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Shop);
        expect(pressPad("right-shoulder")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Rank);
        expect(pressPad("left-shoulder")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Shop);
        expect(pressPad("left-shoulder")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Garage);
        expect(pressPad("left-shoulder")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Home);
        expect(pressPad("left-shoulder")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Rank);
        expect(pressKey("KeyQ")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Shop);
        expect(pressKey("KeyQ")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Garage);
        expect(pressKey("KeyQ")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Home);
        expect(button(modeWords.casual)).toHaveFocus();
    });

    it("hands the worn paint focus only after both the reveal and the last dialog", async () => {
        useLoading.setState({ mountedScene: "court", isChanging: true });
        const view = render(<HomeScreen home={home()} />);
        const dialog = document.createElement("dialog");
        const resume = document.createElement("button");
        dialog.append(resume);
        document.body.append(dialog);
        const open = () => {
            const rail = button(railWords.garage);
            act(() => rail.focus());
            fireEvent.click(rail);
            dialog.open = true;
            act(() => resume.focus());
        };
        try {
            open();
            await act(async () => Promise.resolve());
            expect(resume).toHaveFocus();
            const newer = document.createElement("dialog");
            newer.open = true;
            document.body.append(newer);
            await act(async () => {
                dialog.open = false;
                button(railWords.garage).focus();
            });
            expect(button(railWords.garage)).toHaveFocus();
            await act(async () => newer.remove());
            fireEvent.pointerOver(button(railWords.garage), {
                relatedTarget: dialog,
            });
            expect(button("Cream")).toHaveFocus();

            pressPad("east");
            open();
            dialog.open = false;
            act(() => button(railWords.garage).focus());
            expect(screen.queryByRole("button", { name: "Cream" })).toBeNull();
            await act(async () => Promise.resolve());
            expect(button("Cream")).toHaveFocus();
            pressPad("east");
            open();
            await act(async () => Promise.resolve());
            const chosen = button("Teal");
            await act(async () => {
                dialog.open = false;
                chosen.focus();
            });
            expect(chosen).toHaveFocus();
            expect(chosen).toHaveClass("is-chosen");
        } finally {
            view.unmount();
            dialog.remove();
            useLoading.setState(useLoading.getInitialState());
        }
    });

    it("keeps the modes on the screen, closed to a press, until the Garage is drawn", async () => {
        useLoading.setState({ mountedScene: "court", isChanging: true });
        const shown = home();
        const view = render(<HomeScreen home={shown} />);
        try {
            const modes = button(modeWords.casual);
            fireEvent.click(button(railWords.garage));
            expect(modes).toBeVisible();
            expect(modes.closest(".is-leaving")).not.toBeNull();
            expect(document.querySelector(".ss-garage")).toHaveAttribute(
                "aria-hidden",
                "true",
            );
            await act(async () => Promise.resolve());
            expect(modes).not.toBeInTheDocument();
            expect(document.querySelector(".ss-garage")).not.toHaveAttribute(
                "aria-hidden",
            );
            expect(document.querySelector(".is-leaving")).toBeNull();
        } finally {
            view.unmount();
            useLoading.setState(useLoading.getInitialState());
        }
    });

    it("keeps an open inspection and its controls until the Garage is drawn", async () => {
        useRailTab.setState({ tab: RailTab.Shop });
        const view = render(<HomeScreen home={home()} />);
        try {
            fireEvent.click(button(/^Predator,/));
            const offer = screen.getByRole("button", { name: /^Buy/ });
            useLoading.setState({ mountedScene: "court", isChanging: true });
            expect(pressKey("KeyQ")).toBe(true);
            expect(useRailTab.getState().tab).toBe(RailTab.Garage);
            expect(offer).toBeVisible();
            //  Back returns to the offer, not to the board or to Home.
            expect(pressPad("east")).toBe(true);
            expect(useRailTab.getState().tab).toBe(RailTab.Shop);
            expect(offer).toBeVisible();
            expect(offer.closest(".is-leaving")).toBeNull();
            await act(async () => Promise.resolve());
            expect(offer).toBeVisible();
        } finally {
            view.unmount();
            useLoading.setState(useLoading.getInitialState());
        }
    });

    const openGarage = async () => {
        expect(pressKey("KeyQ")).toBe(true);
        await act(async () => Promise.resolve());
        expect(useRailTab.getState().tab).toBe(RailTab.Garage);
        expect(document.querySelector(".is-leaving")).toBeNull();
    };
    const backOut = async () => {
        expect(pressKey("KeyQ")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Garage);
        expect(pressPad("east")).toBe(true);
        await act(async () => Promise.resolve());
        expect(screen.getByRole("button", { name: /^Buy/ })).toBeVisible();
    };
    const lift = (code: string) =>
        window.dispatchEvent(new KeyboardEvent("keyup", { code }));
    const blur = () => window.dispatchEvent(new Event("blur"));
    it.each([
        ["the Garage it opens", "KeyJ", openGarage, lift],
        ["the Garage it opens", "KeyL", openGarage, lift],
        ["the Garage it opens", "a lost window", openGarage, blur],
        ["the offer, after backing out", "KeyL", backOut, lift],
        ["the offer, after backing out", "a lost window", backOut, blur],
    ])(
        "goes from an open inspection to %s and stops the car on %s",
        async (_, end, go, release) => {
            useRailTab.setState({ tab: RailTab.Shop });
            const view = render(<HomeScreen home={home()} />);
            try {
                fireEvent.click(button(/^Predator,/));
                const ready = {
                    file: BodyFile.Ready,
                    isFetched: true,
                    read: 1,
                };
                useBodyFiles.setState({
                    files: {
                        [keyBodies.stock]: ready,
                        [keyBodies.predator]: ready,
                    },
                });
                useLoading.setState({
                    mountedScene: "court",
                    isChanging: true,
                });
                await go();
                vi.useFakeTimers({ toFake: ["performance"] });
                const code = end === "KeyJ" ? end : "KeyL";
                expect(pressKey(code)).toBe(true);
                vi.advanceTimersByTime(200);
                expect(readKeyTurn()).toBe(code === "KeyJ" ? -1 : 1);
                release(code);
                expect(readKeyTurn()).toBe(0);
            } finally {
                vi.useRealTimers();
                view.unmount();
                useBodyFiles.setState(useBodyFiles.getInitialState(), true);
                useLoading.setState(useLoading.getInitialState());
            }
        },
    );

    it("follows a change of mind while the Garage opens", async () => {
        useLoading.setState({ mountedScene: "court", isChanging: true });
        const view = render(<HomeScreen home={home()} />);
        try {
            expect(pressKey("KeyE")).toBe(true);
            expect(useRailTab.getState().tab).toBe(RailTab.Garage);
            expect(pressKey("KeyE")).toBe(true);
            expect(useRailTab.getState().tab).toBe(RailTab.Shop);
            expect(button(/^Predator,/)).toBeVisible();
            await act(async () => Promise.resolve());
            expect(useRailTab.getState().tab).toBe(RailTab.Shop);
            expect(pressKey("KeyQ")).toBe(true);
            fireEvent.click(button(railWords.home));
            expect(useRailTab.getState().tab).toBe(RailTab.Home);
            expect(button(modeWords.casual)).toBeVisible();
            // The arrows walk the rail as they do with nothing opening.
            act(() => button(railWords.home).focus());
            expect(pressKey("ArrowRight")).toBe(true);
            expect(useRailTab.getState().tab).toBe(RailTab.Garage);
            expect(pressKey("ArrowRight")).toBe(true);
            expect(useRailTab.getState().tab).toBe(RailTab.Shop);
        } finally {
            view.unmount();
            useLoading.setState(useLoading.getInitialState());
        }
    });

    it("lets Home cancel an opening Garage and ignores late completion", async () => {
        useLoading.setState({ mountedScene: "court", isChanging: true });
        const view = render(<HomeScreen home={home()} />);
        try {
            fireEvent.click(button(railWords.garage));
            expect(useRailTab.getState().tab).toBe(RailTab.Garage);
            act(() => button(railWords.home).focus());
            fireEvent.click(button(railWords.home));
            expect(useRailTab.getState().tab).toBe(RailTab.Home);
            await act(async () => Promise.resolve());
            expect(button(railWords.home)).toHaveFocus();
            expect(button(modeWords.casual)).toBeVisible();
            expect(screen.queryByText("Opening Garage…")).toBeNull();
        } finally {
            view.unmount();
            useLoading.setState(useLoading.getInitialState());
        }
    });

    it("keeps Garage controls idle until the opening ends, with Back and search cancel live", () => {
        const shown = home(facts(), { strip: searching });
        useLoading.setState({ mountedScene: "court", isChanging: true });
        const view = render(<HomeScreen home={shown} />);
        try {
            expect(pressPad("right-shoulder")).toBe(true);
            expect(
                screen.queryByRole("status", { name: "Opening Garage…" }),
            ).toBeInTheDocument();
            expect(button(railWords.garage)).toBeInTheDocument();
            expect(pressPad("south")).toBe(true);
            expect(pressPad("north")).toBe(true);
            expect(pressKey("KeyR")).toBe(true);
            expect(useShowroom.getState().boostUntil).toBe(0);
            expect(pressKey("KeyX")).toBe(true);
            expect(shown.press).toHaveBeenCalledWith(HomeAction.CancelSearch);
            expect(pressPad("east")).toBe(true);
            expect(useRailTab.getState().tab).toBe(RailTab.Home);
            expect(
                screen.queryByRole("status", { name: "Opening Garage…" }),
            ).toBeNull();
        } finally {
            view.unmount();
            useLoading.setState(useLoading.getInitialState());
        }
    });

    it("leaves Y to the Shop preview and turns without moving focus", async () => {
        held.preferred = "gamepad";
        const shown = home();
        useRailTab.setState({ tab: RailTab.Shop });
        const view = render(<HomeScreen home={shown} />);
        fireEvent.click(button(/^Predator,/));
        await waitFor(() =>
            expect(
                screen.getByRole("button", { name: previewWords.previewBoost }),
            ).toBeEnabled(),
        );
        const focus = document.activeElement;
        expect(pressPad("north")).toBe(true);
        expect(shown.press).not.toHaveBeenCalledWith(HomeAction.Invite);
        expect(useShowroom.getState().boostUntil).toBeGreaterThan(0);
        expect(pressKey("KeyJ")).toBe(true);
        const before = useShowroom.getState().turnRadians;
        expect(pressPad("right-stick-button")).toBe(true);
        expect(useShowroom.getState().turnRadians - before).toBeCloseTo(
            Math.PI / 4,
        );
        expect(focus).toHaveFocus();
        expect(useRailTab.getState().tab).toBe(RailTab.Shop);
        view.unmount();
    });

    it("keeps a pad choice on spatial focus entry but follows a pointer press", () => {
        useRailTab.setState({ tab: RailTab.Shop });
        const view = render(<HomeScreen home={home()} />);
        expect(pressPad("dpad-right")).toBe(true);
        expect(pressPad("dpad-down")).toBe(true);
        expect(button(/^Pearl Bloom,/)).toHaveFocus();
        const rail = button(railWords.shop);
        const nearest = button(/^Night Tide,/);
        act(() => rail.focus());
        act(() => nearest.focus());
        expect(button(/^Pearl Bloom,/)).toHaveFocus();
        act(() => rail.focus());
        fireEvent.pointerDown(nearest);
        act(() => nearest.focus());
        fireEvent.pointerUp(nearest);
        expect(nearest).toHaveFocus();
        view.unmount();
    });

    it("walks the posters, remembers the companion and keeps arrows in detail", async () => {
        useRailTab.setState({ tab: RailTab.Shop });
        const view = render(<HomeScreen home={home()} />);
        const first = button(/^Night Tide,/);
        const chosen = button(/^Pearl Bloom,/);
        expect(first).toHaveFocus();
        pressKey("ArrowRight");
        expect(button(/^Predator,/)).toHaveFocus();
        pressKey("ArrowDown");
        expect(chosen).toHaveFocus();
        pressKey("ArrowLeft");
        expect(first).toHaveFocus();
        pressKey("ArrowRight");
        expect(chosen).toHaveFocus();
        fireEvent.click(chosen);
        const buy = await screen.findByRole("button", { name: /Buy.*150/ });
        expect(buy).toHaveFocus();
        pressKey("ArrowRight");
        expect(buy).toHaveFocus();
        pressKey("ArrowDown");
        expect(screen.getByRole("radio", { name: "Orange" })).toHaveFocus();
        pressKey("ArrowDown");
        expect(button("Play the effect")).toHaveFocus();
        expect(screen.queryByRole("slider")).toBeNull();
        expect(useRailTab.getState().tab).toBe(RailTab.Shop);
        view.unmount();
    });

    it.each([false, true])(
        "returns from the rail to the chosen Shop card, through Cancel when searching (%s)",
        (isSearching) => {
            useRailTab.setState({ tab: RailTab.Shop });
            const shown = isSearching
                ? home(facts({ isSearching: true, canCancelSearch: true }), {
                      strip: searching,
                  })
                : home();
            const view = render(<HomeScreen home={shown} />);
            const chosen = button(/^Pearl Bloom,/);
            act(() => chosen.focus());
            act(() => button(railWords.shop).focus());
            pressKey("ArrowDown");
            if (isSearching) {
                expect(button(stripWords.cancel)).toHaveFocus();
                pressKey("ArrowDown");
            }
            expect(chosen).toHaveFocus();
            expect(useRailTab.getState().tab).toBe(RailTab.Shop);
            view.unmount();
        },
    );

    it.each([
        [false, false],
        [true, false],
        [false, true],
        [true, true],
    ])(
        "goes up from Predator to the strip or rail and back (search %s, pad %s)",
        (searchingNow, pad) => {
            useRailTab.setState({ tab: RailTab.Shop });
            const shown = searchingNow
                ? home(facts({ isSearching: true, canCancelSearch: true }), {
                      strip: searching,
                  })
                : home();
            const view = render(<HomeScreen home={shown} />);
            if (pad) pressPad("dpad-right");
            else pressKey("ArrowRight");
            const chosen = button(/^Predator,/);
            expect(chosen).toHaveFocus();
            if (pad) pressPad("dpad-up");
            else pressKey("ArrowUp");
            expect(
                button(searchingNow ? stripWords.cancel : railWords.shop),
            ).toHaveFocus();
            if (pad) pressPad("dpad-down");
            else pressKey("ArrowDown");
            expect(chosen).toHaveFocus();
            view.unmount();
        },
    );

    it("cancels search once from the focused door number range", async () => {
        held.preferred = "gamepad";
        const shown = home(
            facts({ isSearching: true, canCancelSearch: true }),
            {
                strip: searching,
            },
        );
        useRailTab.setState({ tab: RailTab.Garage });
        render(<HomeScreen home={shown} />);
        fireEvent.click(button("Number"));
        const range = await screen.findByRole("slider", {
            name: "Door number",
        });
        act(() => range.focus());
        expect(range).toHaveFocus();
        fireEvent.keyDown(range, { code: "KeyL" });
        expect(readKeyTurn()).toBe(1);
        fireEvent.keyUp(range, { code: "KeyL" });
        const cancel = () =>
            fireEvent.keyDown(range, { code: "KeyX", key: "x" });
        expect(fireEvent.keyDown(range, { code: "ArrowLeft" })).toBe(true);
        expect(fireEvent.keyDown(range, { code: "KeyX", repeat: true })).toBe(
            true,
        );
        expect(shown.press).not.toHaveBeenCalled();
        expect(cancel()).toBe(false);
        expect(shown.press).toHaveBeenCalledExactlyOnceWith(
            HomeAction.CancelSearch,
        );
        openLeavePartyAsk();
        expect(cancel()).toBe(true);
        expect(shown.press).toHaveBeenCalledTimes(1);
    });

    it("leaves X alone without a cancellable search or outside a showroom range", () => {
        const shown = home();
        useRailTab.setState({ tab: RailTab.Garage });
        const view = render(<HomeScreen home={shown} />);
        fireEvent.click(button("Number"));
        const range = screen.getByRole("slider", { name: "Door number" });
        act(() => range.focus());
        expect(fireEvent.keyDown(range, { code: "KeyX" })).toBe(true);
        expect(shown.press).not.toHaveBeenCalled();
        const active = home(facts({ isSearching: true }), { strip: searching });
        view.rerender(<HomeScreen home={active} />);
        const chat = document.createElement("input");
        range.after(chat);
        act(() => chat.focus());
        expect(fireEvent.keyDown(chat, { code: "KeyX" })).toBe(true);
        expect(active.press).not.toHaveBeenCalled();
    });

    it("opens Garage on Paint and leaves the arrows with its controls", () => {
        render(<HomeScreen home={home()} />);
        act(() => button(railWords.garage).click());
        expect(button("Paint")).toHaveAttribute("aria-pressed", "true");
        expect(screen.queryByRole("button", { name: "Body" })).toBeNull();
        expect(screen.queryByText("Stock car")).toBeNull();
        expect(document.activeElement).toHaveClass("ss-card");
        act(() => button("Cream").focus());
        expect(pressKey("ArrowRight")).toBe(true);
        expect(button("Chalk white")).toHaveFocus();
        act(() => button("Number").click());
        expect(screen.queryByRole("slider", { name: "Turn car" })).toBeNull();
        const slider = screen.getByRole("slider", { name: "Door number" });
        act(() => slider.focus());
        expect(pressKey("ArrowLeft")).toBe(false);
        expect(pressKey("ArrowRight")).toBe(false);
        expect(useRailTab.getState().tab).toBe(RailTab.Garage);
        expect(pressPad("east")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Home);
        pressKey("KeyE");
        expect(button("Paint")).toHaveAttribute("aria-pressed", "true");
    });

    it.each(["A", "Enter"])(
        "equips the chosen number with %s on the number slider",
        async (key) => {
            held.preferred = "gamepad";
            const setNumber = vi.fn(() =>
                Promise.resolve(CommandStatus.Accepted),
            );
            const source = createFixtureSource(
                { ...baseFixture, number: 27 },
                { setNumber },
            );
            render(
                <CarShopSourceContext value={source}>
                    <HomeScreen home={home()} />
                </CarShopSourceContext>,
            );
            pressKey("KeyE");
            fireEvent.click(button("Number"));
            const turn = screen.getByRole("slider", { name: "Door number" });
            act(() => turn.focus());
            fireEvent.change(turn, { target: { value: "42" } });
            await act(async () => {
                if (key === "A") expect(pressPad("south")).toBe(true);
                else fireEvent.keyDown(turn, { key, code: key });
            });
            expect(setNumber).toHaveBeenCalledExactlyOnceWith(42);
        },
    );

    it("says when the worn skin has no file, and nothing of a skin the player does not wear", () => {
        useLoading.setState({ mountedScene: "court" });
        useBodyFiles.setState({
            files: {
                [keyBodies.predator]: {
                    file: BodyFile.Loading,
                    isFetched: false,
                    read: 1,
                },
            },
        });
        const show = (body: "predator" | null) =>
            render(
                <CarShopSourceContext
                    value={createFixtureSource({
                        ...baseFixture,
                        equipped: body ? { body } : {},
                    })}
                >
                    <HomeScreen home={home()} />
                </CarShopSourceContext>,
            );
        const fail = () =>
            act(() =>
                useBodyFiles.setState({
                    files: {
                        [keyBodies.predator]: {
                            file: BodyFile.Failed,
                            isFetched: false,
                            read: 1,
                        },
                    },
                }),
            );
        const missing = notInDeck.wornFailed("Predator");
        try {
            const wearing = show("predator");
            expect(screen.queryByText(missing)).toBeNull();
            // The loading screen would hide it, so it waits for the player.
            act(() => useLoading.setState({ covered: true }));
            fail();
            expect(screen.queryByText(missing)).toBeNull();
            act(() => useLoading.setState({ covered: false }));
            expect(screen.getByText(missing)).toBeVisible();
            wearing.unmount();
            useBodyFiles.setState(useBodyFiles.getInitialState(), true);
            show(null);
            fail();
            expect(screen.queryByText(missing)).toBeNull();
        } finally {
            useBodyFiles.setState(useBodyFiles.getInitialState(), true);
            useLoading.setState(useLoading.getInitialState());
        }
    });

    it("asks once more for a missing skin each time the player comes back to Home", () => {
        const fetched = vi.fn(() => new Promise<Response>(() => undefined));
        vi.stubGlobal("fetch", fetched);
        useLoading.setState({ mountedScene: "court" });
        const wearing = () =>
            render(
                <CarShopSourceContext
                    value={createFixtureSource({
                        ...baseFixture,
                        equipped: { body: "predator" },
                    })}
                >
                    <HomeScreen home={home()} />
                </CarShopSourceContext>,
            );
        const fail = () =>
            act(() =>
                useBodyFiles.setState({
                    files: {
                        [keyBodies.predator]: {
                            file: BodyFile.Failed,
                            isFetched: false,
                            read: 1,
                        },
                    },
                }),
            );
        const first = wearing();
        fail();
        fetched.mockClear();
        const missing = notInDeck.wornFailed("Predator");
        expect(screen.getByText(missing)).toBeVisible();
        try {
            act(() => useRailTab.getState().setTab(RailTab.Shop));
            expect(fetched).not.toHaveBeenCalled();
            act(() => useRailTab.getState().setTab(RailTab.Home));
            expect(fetched).toHaveBeenCalledOnce();
            // Back from a match: the answer to the new read is not in yet.
            fail();
            first.unmount();
            wearing();
            expect(fetched).toHaveBeenCalledTimes(2);
            expect(screen.queryByText(missing)).toBeNull();
            fail();
            expect(screen.getByText(missing)).toBeVisible();
        } finally {
            vi.unstubAllGlobals();
            useBodyFiles.setState(useBodyFiles.getInitialState(), true);
            useLoading.setState(useLoading.getInitialState());
        }
    });

    it("keeps a paint chosen while the mouse crosses other swatches on its way to Equip", () => {
        render(<HomeScreen home={home()} />);
        pressKey("KeyE");
        act(() => button("Cream").focus());
        fireEvent.pointerOver(button("Teal"));
        fireEvent.pointerOver(button("Lilac"));
        expect(button("Cream")).toHaveClass("is-chosen");
    });

    it("moves through paint by row and column without wrapping at the sides", () => {
        render(<HomeScreen home={home()} />);
        pressKey("KeyE");
        act(() => button("Cream").focus());
        pressKey("ArrowDown");
        expect(button("Teal")).toHaveFocus();
        pressKey("ArrowRight");
        pressKey("ArrowRight");
        expect(button("Charcoal")).toHaveFocus();
        pressKey("ArrowUp");
        expect(button("Chalk white")).toHaveFocus();
        pressKey("ArrowUp");
        expect(button("Paint")).toHaveFocus();
        pressKey("ArrowDown");
        expect(button("Chalk white")).toHaveFocus();
    });

    it("returns the arrows to the editor after dragging the car clears focus", () => {
        render(<HomeScreen home={home()} />);
        pressKey("KeyE");
        const paint = button("Teal");
        act(() => paint.focus());
        act(() => paint.blur());
        expect(document.body).toHaveFocus();
        pressKey("ArrowDown");
        expect(paint).toHaveFocus();
        act(() => button("Number").click());
        const slider = screen.getByRole("slider", { name: "Door number" });
        act(() => slider.focus());
        act(() => slider.blur());
        expect(document.body).toHaveFocus();
        pressKey("ArrowRight");
        expect(useRailTab.getState().tab).toBe(RailTab.Garage);
        expect(slider).toHaveFocus();
    });

    it("opens Rank from its rail button, with Play Ranked as the home's column decides it and its press", () => {
        readyRank();
        const shown = home();
        render(<HomeScreen home={shown} />);
        act(() => button(railWords.rank).click());
        expect(button(modeWords.ranked)).toHaveFocus();
        act(() => button(modeWords.ranked).click());
        expect(shown.pressMode).toHaveBeenCalledOnce();
        expect(shown.pressMode).toHaveBeenCalledWith(HomeMode.Ranked);
        //  The foot's Select presses the same Play Ranked, once a click.
        act(() => button(hintWords.select).click());
        expect(shown.pressMode).toHaveBeenCalledTimes(2);
        expect(shown.pressMode).toHaveBeenLastCalledWith(HomeMode.Ranked);
        expect(document.querySelector(".ss-k-hints")).toBeNull();
    });

    it.each([
        ["Rank", RailTab.Rank, modeWords.ranked],
        ["the Garage", RailTab.Garage, "Teal"],
    ])(
        "goes back from %s on a click of its Back, on Backspace and on the pad's B, each time it opens",
        (_, tab, first) => {
            readyRank();
            render(<HomeScreen home={home()} />);
            const ways = [
                () => button(hintWords.back).click(),
                () => held.cancel.at(-1)?.(),
                () => void held.onGamepad?.("east"),
            ];
            const rail =
                tab === RailTab.Rank ? railWords.rank : railWords.garage;
            for (const goBack of [...ways, ...ways]) {
                act(() => button(rail).click());
                expect(useRailTab.getState().tab).toBe(tab);
                expect(button(first)).toBeEnabled();
                expect(button(hintWords.back)).not.toHaveFocus();
                act(goBack);
                expect(useRailTab.getState().tab).toBe(RailTab.Home);
                expect(
                    screen.queryByRole("button", { name: hintWords.back }),
                ).toBeNull();
                expect(document.body).not.toHaveFocus();
            }
        },
    );

    it("walks down to Rank's Select and Back and up again on the arrows", () => {
        readyRank();
        act(() => useRailTab.getState().setTab(RailTab.Rank));
        render(<HomeScreen home={home()} />);
        expect(button(modeWords.ranked)).toHaveFocus();
        pressKey("ArrowDown");
        expect(button(hintWords.select)).toHaveFocus();
        pressKey("ArrowDown");
        expect(button(hintWords.back)).toHaveFocus();
        pressKey("ArrowDown");
        expect(button(hintWords.back)).toHaveFocus();
        pressKey("ArrowUp");
        expect(button(hintWords.select)).toHaveFocus();
        pressKey("ArrowUp");
        expect(button(modeWords.ranked)).toHaveFocus();
    });

    it("walks down from the Garage's car controls to its Back and up again, never across to Equip", () => {
        render(<HomeScreen home={home()} />);
        pressKey("KeyE");
        const controls = [
            ...document.querySelectorAll<HTMLElement>(
                ".ss-showroom-bar button:enabled",
            ),
        ];
        act(() => controls.at(-1)?.focus());
        pressKey("ArrowDown");
        const back = button(hintWords.back);
        expect(back).toHaveFocus();
        for (const key of ["ArrowDown", "ArrowLeft", "ArrowRight"]) {
            expect(pressKey(key)).toBe(true);
            expect(back).toHaveFocus();
        }
        expect(useRailTab.getState().tab).toBe(RailTab.Garage);
        pressKey("ArrowUp");
        expect(controls[0]).toHaveFocus();
    });

    it("lists no Select on Rank while the rank loads, as Play Ranked waits closed, and Select once it arrives", () => {
        held.traits.set(LobbyTrait, { hasQueueService: true });
        act(() => useRailTab.getState().setTab(RailTab.Rank));
        const { rerender } = render(<HomeScreen home={home()} />);
        const select = () =>
            screen.queryByRole("button", { name: hintWords.select });
        expect(button(modeWords.ranked)).toBeDisabled();
        expect(select()).toBeNull();
        expect(button(hintWords.back)).toBeEnabled();
        readyRank();
        rerender(<HomeScreen home={home()} />);
        expect(button(modeWords.ranked)).toBeEnabled();
        expect(select()).toBeEnabled();
    });

    it.each<[string, Partial<HomeFacts>, string]>([
        ["three players", { partySize: 3 }, modeWords.partyCap],
        ["four players", { partySize: 4 }, modeWords.partyCap],
        [
            "an idle member",
            { partySize: 2, isLeader: false },
            modeWords.memberLine("Jamie"),
        ],
    ])(
        "says on Rank why Play Ranked is closed for %s, as Home does",
        (_, change, reason) => {
            readyRank();
            act(() => useRailTab.getState().setTab(RailTab.Rank));
            render(<HomeScreen home={home(facts(change))} />);
            expect(button(modeWords.ranked)).toBeDisabled();
            expect(
                document.querySelector(".ss-rank-play .ss-k-plate.is-inform"),
            ).toHaveTextContent(reason);
        },
    );

    it("keeps the search strip and its Cancel above the Rank page, on X and the pad's X too", () => {
        readyRank();
        act(() => useRailTab.getState().setTab(RailTab.Rank));
        const shown = home(
            facts({ isSearching: true, canCancelSearch: true }),
            {
                strip: searching,
            },
        );
        render(<HomeScreen home={shown} />);
        expect(screen.getByText(searching.title)).toBeVisible();
        expect(button(stripWords.cancel)).toHaveFocus();
        //  The strip's Cancel is the one Cancel: the page's own button
        //  shows the search, closed, with no lock and no reason.
        expect(screen.getAllByRole("button", { name: /cancel/i })).toHaveLength(
            1,
        );
        expect(button(rankWords.searching)).toBeDisabled();
        expect(document.querySelector(".ss-rank-play .ss-k-lock")).toBeNull();
        expect(document.querySelector(".ss-rank-play .ss-k-plate")).toBeNull();
        const cancels = () =>
            vi
                .mocked(shown.press)
                .mock.calls.filter(
                    ([action]) => action === HomeAction.CancelSearch,
                ).length;
        expect(pressKey("KeyX")).toBe(true);
        expect(cancels()).toBe(1);
        expect(pressPad("west")).toBe(true);
        expect(cancels()).toBe(2);
        act(() => button(stripWords.cancel).click());
        expect(cancels()).toBe(3);
        expect(document.querySelector(".ss-k-foot")).not.toHaveTextContent(
            hintWords.cancelSearch,
        );
    });

    it("hands the focus to the strip's Cancel when Play Ranked starts a search, and back to Play Ranked when it ends", () => {
        readyRank();
        act(() => useRailTab.getState().setTab(RailTab.Rank));
        const { rerender } = render(<HomeScreen home={home()} />);
        expect(button(modeWords.ranked)).toHaveFocus();
        const started = facts({ isSearching: true, canCancelSearch: true });
        rerender(<HomeScreen home={home(started, { strip: searching })} />);
        expect(button(stripWords.cancel)).toHaveFocus();
        expect(button(rankWords.searching)).not.toHaveFocus();
        rerender(<HomeScreen home={home()} />);
        expect(button(modeWords.ranked)).toHaveFocus();
    });

    it("offers no Cancel search on Rank, its keys or the pad while the link to the lobby is lost, and gives them back on reconnect", () => {
        readyRank();
        act(() => useRailTab.getState().setTab(RailTab.Rank));
        const lost = home(
            facts({
                isSearching: true,
                canCancelSearch: true,
                isConnected: false,
            }),
            { strip: searching },
        );
        const { rerender } = render(<HomeScreen home={lost} />);
        expect(
            screen.queryByRole("button", { name: stripWords.cancel }),
        ).toBeNull();
        expect(button(modeWords.ranked)).toBeDisabled();
        expect(document.querySelector(".ss-k-foot")).not.toHaveTextContent(
            hintWords.cancelSearch,
        );
        expect(pressKey("KeyX")).toBe(false);
        expect(pressPad("west")).toBe(false);
        expect(vi.mocked(lost.press)).not.toHaveBeenCalledWith(
            HomeAction.CancelSearch,
        );
        const back = home(facts({ isSearching: true, canCancelSearch: true }), {
            strip: searching,
        });
        rerender(<HomeScreen home={back} />);
        expect(pressKey("KeyX")).toBe(true);
        expect(vi.mocked(back.press)).toHaveBeenCalledWith(
            HomeAction.CancelSearch,
        );
    });

    it("keeps the leader's search under way on Rank while it ends, with Cancel gone from the strip", () => {
        readyRank();
        act(() => useRailTab.getState().setTab(RailTab.Rank));
        render(
            <HomeScreen
                home={home(
                    facts({ isSearching: true, canCancelSearch: false }),
                    { strip: { ...searching, canCancel: false } },
                )}
            />,
        );
        expect(button(rankWords.searching)).toHaveClass("is-busy");
        expect(document.querySelector(".ss-rank-play .ss-k-plate")).toBeNull();
    });

    it("shows a member the leader's search on Rank as Searching, closed, who leads it on the plate over it", () => {
        readyRank();
        act(() => useRailTab.getState().setTab(RailTab.Rank));
        render(
            <HomeScreen
                home={home(
                    facts({ isSearching: true, isLeader: false, partySize: 2 }),
                )}
            />,
        );
        expect(button(rankWords.searching)).toBeDisabled();
        expect(
            document.querySelector(".ss-rank-play .ss-k-plate.is-inform"),
        ).toHaveTextContent(modeWords.searchingByLeader("Jamie"));
    });

    it("leaves Escape to Settings and goes back from Rank on Backspace or B", () => {
        act(() => useRailTab.getState().setTab(RailTab.Rank));
        render(<HomeScreen home={home()} />);
        const holders = held.cancel.length;
        expect(
            button(railWords.settings).querySelector("kbd"),
        ).toHaveTextContent("Esc");
        expect(pressKey("Escape")).toBe(false);
        expect(useRailTab.getState().tab).toBe(RailTab.Rank);
        act(() => held.cancel.at(-1)?.());
        expect(useRailTab.getState().tab).toBe(RailTab.Home);
        expect(held.cancel).toHaveLength(holders - 1);
        act(() => useRailTab.getState().setTab(RailTab.Rank));
        expect(pressPad("east")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Home);
        expect(held.cancel).toHaveLength(holders - 1);
    });

    it("draws a proof's fixed destination apart from the live rail, its Play Ranked taking the focus in its own page", () => {
        readyRank();
        act(() => useRailTab.getState().setTab(RailTab.Rank));
        //  The live home on Rank, Play Ranked closed for a party of three.
        render(<HomeScreen home={home(facts({ partySize: 3 }))} />);
        const proof = render(
            <HomeScreen home={home()} tab={RailTab.Rank} />,
        ).container;
        expect(
            within(proof).getByRole("button", { name: modeWords.ranked }),
        ).toHaveFocus();
        act(() => useRailTab.getState().setTab(RailTab.Home));
        expect(proof.querySelector(".ss-rank")).not.toBeNull();
    });

    it("keeps a proof's Back, rail steps and rail clicks in the proof, the live home on its own destination", () => {
        act(() => useRailTab.getState().setTab(RailTab.Rank));
        render(<HomeScreen home={home()} />);
        const proof = render(<HomeScreen home={home()} tab={RailTab.Rank} />);
        act(() => held.cancel.at(-1)?.());
        expect(pressKey("KeyE")).toBe(true);
        expect(pressPad("left-shoulder")).toBe(true);
        act(() =>
            within(proof.container)
                .getByRole("button", { name: railWords.home })
                .click(),
        );
        expect(useRailTab.getState().tab).toBe(RailTab.Rank);
        expect(proof.container.querySelector(".ss-rank")).not.toBeNull();
        proof.unmount();
        expect(useRailTab.getState().tab).toBe(RailTab.Rank);
    });

    it("gives a proof's strip Cancel the focus in its own home, and leaves the live destination as it was", () => {
        render(<HomeScreen home={home()} />);
        const proof = render(
            <HomeScreen
                home={home(
                    facts({ isSearching: true, canCancelSearch: true }),
                    { strip: searching },
                )}
                tab={RailTab.Rank}
            />,
        );
        expect(
            within(proof.container).getByRole("button", {
                name: stripWords.cancel,
            }),
        ).toHaveFocus();
        proof.unmount();
        expect(useRailTab.getState().tab).toBe(RailTab.Home);
    });

    it("keeps the pad's Start glyph for Settings on Rank", () => {
        held.preferred = "gamepad";
        act(() => useRailTab.getState().setTab(RailTab.Rank));
        render(<HomeScreen home={home()} />);
        expect(
            button(railWords.settings).querySelector(".ss-glyph-pad"),
        ).not.toBeNull();
    });

    it("keeps the next Play for the sheet's close when the search ends with the controls sheet open", async () => {
        const cancelling = home(facts({ isSearching: true, partySize: 2 }), {
            strip: { ...searching, canCancel: false, nextMode: null },
        });
        const { rerender } = render(<HomeScreen home={cancelling} />);
        act(() => button(modeWords.learnSheet).click());
        pressCancel();
        rerender(<HomeScreen home={home(facts({ partySize: 2 }))} />);
        //  The sheet keeps the focus while it is open.
        expect(button(sheetWords.done)).toHaveFocus();
        act(() => button(sheetWords.done).click());
        //  The real dialog hands the focus back to Learn to play as it
        //  closes, after the home's own effect.
        act(() => button(modeWords.learnSheet).focus());
        await act(
            () => new Promise((resolve) => requestAnimationFrame(resolve)),
        );
        expect(button(modeWords.casual)).toHaveFocus();
    });

    it("fills the strip gold when a match is found, with no Cancel (V-19)", () => {
        render(
            <HomeScreen
                home={home(facts({ isSearching: true }), {
                    strip: {
                        title: stripWords.found,
                        clock: null,
                        line: stripWords.foundLine("Quick Play"),
                        canCancel: false,
                        isWorking: false,
                        nextMode: null,
                    },
                })}
            />,
        );
        const strip = screen.getByText(stripWords.found).closest(".ss-strip");
        expect(strip).toHaveClass("is-found");
        expect(
            screen.queryByRole("button", { name: stripWords.cancel }),
        ).toBeNull();
    });

    it("leaves a member's search uncancellable, with no key taken", () => {
        const shown = home(facts({ isSearching: true, isLeader: false }), {
            strip: { ...searching, canCancel: false },
        });
        render(<HomeScreen home={shown} />);
        expect(
            screen.queryByRole("button", { name: stripWords.cancel }),
        ).toBeNull();
        expect(key("KeyX")).toBe(false);
    });

    it.each([
        null,
        { kind: ConnectionNotice.Moved, text: "Your group found a match" },
    ])(
        "keeps Match found when the lobby closes to hand off the seat (%o)",
        (notice) => {
            const connected = facts({ isSearching: true, isMatchFound: true });
            const found = {
                ...searching,
                title: stripWords.found,
                line: stripWords.foundLine("Quick Play"),
                clock: null,
                canCancel: false,
                isWorking: false,
            };
            const view = render(
                <HomeScreen home={home(connected, { strip: found })} />,
            );
            const closed = { ...connected, isConnected: false };
            const handoff = readHomeLink({ status: RoomStatus.Closed, notice });
            view.rerender(
                <HomeScreen
                    home={home(closed, { strip: found, link: handoff })}
                />,
            );
            expect(screen.queryByText(connectionWords.lost)).toBeNull();
            expect(screen.queryByText(modeWords.offline)).toBeNull();
            expect(screen.queryByText(connectionWords.retry)).toBeNull();
            expect(screen.getByText(stripWords.found)).toBeVisible();

            const failed = readHomeLink({
                status: RoomStatus.Closed,
                notice: {
                    kind: ConnectionNotice.Failed,
                    text: "Couldn't reconnect.",
                },
            });
            view.rerender(
                <HomeScreen
                    home={home(closed, { strip: found, link: failed })}
                />,
            );
            expect(screen.getByText(connectionWords.lost)).toBeVisible();
            expect(button(connectionWords.retry)).toBeVisible();
        },
    );

    it.each([true, false])(
        "stays quiet when the room moves the seat before the match announcement (searching: %s)",
        (isSearching) => {
            const closed = facts({ isConnected: false, isSearching });
            const link = readHomeLink({
                status: RoomStatus.Closed,
                notice: {
                    kind: ConnectionNotice.Moved,
                    text: "Your game has moved.",
                },
            });
            render(
                <HomeScreen home={home(closed, { link, strip: searching })} />,
            );
            expect(screen.queryByText(connectionWords.lost)).toBeNull();
            expect(screen.queryByText(modeWords.offline)).toBeNull();
            expect(screen.queryByText(connectionWords.retry)).toBeNull();
            expect(screen.queryByText(searching.title)).toBeNull();
        },
    );

    it("offers Retry when the lobby ends without a match handoff", () => {
        const closed = facts({ isConnected: false, isMatchFound: false });
        const link = readHomeLink({
            status: RoomStatus.Closed,
            notice: {
                kind: ConnectionNotice.Ended,
                text: "Your game has ended.",
            },
        });
        render(<HomeScreen home={home(closed, { link })} />);
        expect(button(connectionWords.retry)).toBeVisible();
    });

    it("says the link is lost with Retry, every mode but Learn to play closed (V-11)", () => {
        const shown = home(facts({ isConnected: false }));
        render(<HomeScreen home={shown} />);
        expect(screen.getByText(connectionWords.lost)).toBeVisible();
        expect(button(connectionWords.retry)).toHaveFocus();
        button(connectionWords.retry).click();
        expect(shown.press).toHaveBeenCalledWith(HomeAction.Retry);
        expect(
            button("Quick Play, Online modes open when you reconnect"),
        ).toBeDisabled();
        expect(button(modeWords.learn)).toBeEnabled();
        expect(key("KeyI")).toBe(false);
    });

    it("invites on I and the pad's Y, and welcomes an invited friend once (V-09)", () => {
        const shown = home(facts({ partySize: 2, isLeader: false }));
        render(<HomeScreen home={shown} />);
        expect(key("KeyI")).toBe(true);
        expect(held.onGamepad?.("north")).toBe(true);
        expect(shown.press).toHaveBeenCalledWith(HomeAction.Invite);
        expect(screen.getByText("You joined Jamie's party")).toBeVisible();
    });

    it("welcomes a member to a party once, not again on the return from the party's match, and again after a real join", () => {
        const member = home(facts({ partySize: 2, isLeader: false }));
        const joined = modeWords.joinedParty("Jamie");
        const first = render(<HomeScreen home={member} />);
        expect(screen.getByText(joined)).toBeVisible();
        first.unmount();
        //  Back on Home after the party's match: the same party.
        const back = render(<HomeScreen home={member} />);
        expect(screen.queryByText(joined)).toBeNull();
        back.unmount();
        //  Their own lobby, then a fresh join.
        render(<HomeScreen home={home()} />).unmount();
        const again = render(<HomeScreen home={member} />);
        expect(screen.getByText(joined)).toBeVisible();
        again.unmount();
        //  The lead passes to Bob: the members who stay joined nothing.
        render(
            <HomeScreen
                home={home(
                    facts({ partySize: 2, isLeader: false, leaderName: "Bob" }),
                )}
            />,
        );
        expect(screen.queryByText(modeWords.joinedParty("Bob"))).toBeNull();
    });

    it("draws the pad's buttons once the player plays on a pad", () => {
        held.preferred = "gamepad";
        render(<HomeScreen home={home()} />);
        expect(
            document.querySelectorAll(".ss-rail-tabs .ss-glyph-pad.is-bumper"),
        ).toHaveLength(2);
        expect(
            document.querySelector(".ss-rail .ss-glyph:not(.ss-glyph-pad)"),
        ).toBeNull();
    });
});

/** The Training page as a stand-in: its Back, and a tile to focus. */
function TrainingFixture({ onBack }: RailScreenProps) {
    return (
        <div className="ss-train">
            <button ref={(element) => element?.focus()} onClick={onBack}>
                Training fixture
            </button>
        </div>
    );
}

/** The built page over a solo leader's tiles, with no room behind it. */
function TrainingPageFixture({ home: shown, onBack }: RailScreenProps) {
    return (
        <TrainingFrame
            home={shown}
            tiles={readTrainingTiles({
                isLeader: true,
                learnRefusal: null,
                isCourseStarting: false,
            })}
            onPick={() => undefined}
            onBack={onBack}
            notice={null}
        />
    );
}

describe("HomeScreen's Training page", () => {
    it.each([
        [HomeMode.Casual, "Quick Play", "Quick Play"],
        [HomeMode.Ranked, "Play Ranked", "Ranked"],
    ] as const)(
        "clears the cancellation message when the pair restarts %s",
        (searchMode, play, title) => {
            const endNotice = stripWords.cancelledForFriend(play);
            const ended = home(facts({ partySize: 2 }), { endNotice });
            const { rerender, unmount } = render(
                <HomeScreen home={ended} training={TrainingPageFixture} />,
            );
            expect(screen.getByText(endNotice)).toBeVisible();
            const restarted = home(
                facts({
                    partySize: 2,
                    isSearching: true,
                    canCancelSearch: true,
                    searchMode,
                }),
                { strip: { ...searching, title: stripWords.searching(title) } },
            );
            rerender(
                <HomeScreen home={restarted} training={TrainingPageFixture} />,
            );
            expect(button(stripWords.cancel)).toBeVisible();
            expect(screen.queryByText(endNotice)).toBeNull();
            act(() => button(modeWords.practice).click());
            expect(button(hintWords.back)).toBeVisible();
            expect(button(stripWords.cancel)).toBeVisible();
            expect(screen.queryByText(endNotice)).toBeNull();
            unmount();
        },
    );

    it("dismisses the Ranked sign-in toast on Practice and only shows a fresh refusal on return", () => {
        const refused = home(facts(), {
            endNotice: stripWords.rankedSignIn,
            signInAttemptSeconds: 10,
        });
        const { rerender, unmount } = render(
            <HomeScreen home={home()} training={TrainingFixture} />,
        );
        rerender(<HomeScreen home={refused} training={TrainingFixture} />);
        expect(screen.getByText(stripWords.rankedSignIn)).toBeVisible();
        act(() => button(modeWords.practice).click());
        expect(screen.queryByText(stripWords.rankedSignIn)).toBeNull();
        unmount();
        const back = render(
            <HomeScreen home={refused} training={TrainingFixture} />,
        );
        act(() => button("Training fixture").click());
        expect(screen.queryByText(stripWords.rankedSignIn)).toBeNull();
        back.rerender(
            <HomeScreen home={{ ...refused, signInAttemptSeconds: 18 }} />,
        );
        expect(screen.getByText(stripWords.rankedSignIn)).toBeVisible();
    });

    it("opens the Training page in the modes' place on Practice, with no room command sent", () => {
        const shown = home();
        render(<HomeScreen home={shown} training={TrainingFixture} />);
        expect(document.querySelector(".ss-k-hints")).toBeNull();
        act(() => button(modeWords.practice).click());
        expect(useHomePage.getState().page).toBe(HomePage.Training);
        expect(button("Training fixture")).toBeVisible();
        expect(screen.queryByRole("navigation", { name: "Modes" })).toBeNull();
        expect(shown.pressMode).not.toHaveBeenCalled();
        //  The page brings its own hint row, so the modes' Invite goes.
        expect(document.querySelector(".ss-k-hints")).toBeNull();
    });

    it("goes back to the modes with Practice focused on the page's Back", () => {
        render(<HomeScreen home={home()} training={TrainingFixture} />);
        act(() => button(modeWords.practice).click());
        act(() => button("Training fixture").click());
        expect(useHomePage.getState().page).toBe(HomePage.Modes);
        expect(button(modeWords.practice)).toHaveFocus();
    });

    it("goes back on a click of the page's own Back, on Backspace and on the pad's B, each time the page opens", () => {
        render(<HomeScreen home={home()} training={TrainingPageFixture} />);
        const ways = [
            () => button(hintWords.back).click(),
            () => held.cancel.at(-1)?.(),
            () => void held.onGamepad?.("east"),
        ];
        for (const goBack of [...ways, ...ways]) {
            act(() => button(modeWords.practice).click());
            expect(useHomePage.getState().page).toBe(HomePage.Training);
            act(goBack);
            expect(useHomePage.getState().page).toBe(HomePage.Modes);
            expect(button(modeWords.practice)).toHaveFocus();
            expect(
                screen.queryByRole("button", { name: hintWords.back }),
            ).toBeNull();
        }
    });

    it("leaves the arrows to the page and the rail's keys to the rail, which ends the page", () => {
        render(<HomeScreen home={home()} training={TrainingFixture} />);
        act(() => button(modeWords.practice).click());
        expect(pressKey("ArrowDown")).toBe(false);
        expect(pressKey("ArrowRight")).toBe(false);
        expect(pressKey("KeyQ")).toBe(true);
        expect(useRailTab.getState().tab).toBe(RailTab.Rank);
        expect(useHomePage.getState().page).toBe(HomePage.Modes);
    });

    it("draws the modes again from the rail's Home on the Training page", () => {
        render(<HomeScreen home={home()} training={TrainingFixture} />);
        act(() => button(modeWords.practice).click());
        act(() => button(railWords.home).click());
        expect(useHomePage.getState().page).toBe(HomePage.Modes);
        expect(screen.getByRole("navigation", { name: "Modes" })).toBeVisible();
    });

    it("draws a proof's held page apart from the live home's", () => {
        render(<HomeScreen home={home()} training={TrainingFixture} />);
        const proof = render(
            <HomeScreen
                home={home()}
                page={HomePage.Training}
                training={TrainingFixture}
            />,
        ).container;
        expect(within(proof).getByText("Training fixture")).toBeVisible();
        act(() => within(proof).getByText("Training fixture").click());
        expect(useHomePage.getState().page).toBe(HomePage.Modes);
        expect(within(proof).getByText("Training fixture")).toBeVisible();
    });
});
