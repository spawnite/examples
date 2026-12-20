// @vitest-environment jsdom
import {
    act,
    render,
    renderHook,
    screen,
    within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LobbyMenuView } from "../../src/hud/LobbyMenu";
import { useHomeOverlay } from "../../src/hud/home/homeOverlay";
import { DrillKind, drills } from "../../src/practice/drills";
import { InputType } from "@spawnite/engine";
import {
    arrivalMarkSeconds,
    MenuAction,
    menuWords,
} from "../../src/lobby/menuContent";
import { privateWords, stripWords } from "../../src/lobby/homeContent";
import { readSearchStrip } from "../../src/lobby/searchStrip";
import { SearchState } from "../../src/lobby/search";
import { HomeMode, LearnPress } from "../../src/lobby/homeModes";
import { HomeAction, HomeLink, type HomeModel } from "../../src/lobby/useHome";
import { PracticeActivity } from "../../src/practice/activity";
import { Onboarding } from "../../src/practice/progress";
import { MatchMode } from "../../src/lobby/matchRoomRecord";
import {
    readLeaveAsk,
    MenuScreen,
    useArrivals,
    type LobbyMenuModel,
    type PartySlot,
} from "../../src/lobby/useLobbyMenu";

//  The lobby menu's layout over each state of its model: every state is
//  named on the screen, the primary action leads, and a button that cannot
//  be pressed says why. The HUD layer lives in the canvas, so a Hud and
//  its Panel draw their children in place here.
//  An item of the engine's menu draws in place as a menu item, and an
//  input's prompt as a key cap that names nothing, its input kept: the
//  engine's own test shows the prompt follows the device in hand. The
//  player's preferred input is the test's to set.
const prompted = vi.hoisted(() => [] as unknown[]);
const listening = vi.hoisted(() => new Set<unknown>());
const preferred = vi.hoisted(() => ({ input: "keyboard-and-mouse" as string }));
//  The engine's one cancel, which Escape, Backspace and a pad's B press:
//  the last holder answers it.
const cancels = vi.hoisted(() => [] as (() => void)[]);
vi.mock("@spawnite/engine", async (importOriginal) => {
    const { useEffect } = await import("react");
    const { isOnPrivateCourt } = await import("../../src/arena/courts");
    return {
        ...(await importOriginal<typeof import("@spawnite/engine")>()),
        ...(await import("@spawnite/testing/hud")).fakeHud(),
        MenuItem: ({
            label,
            detail,
            onPress,
            placement = "bottom",
            order = 0,
        }: {
            label: string;
            detail?: string;
            onPress: () => void;
            placement?: string;
            order?: number;
        }) => (
            <button
                type="button"
                role="menuitem"
                data-placement={placement}
                data-order={order}
                onClick={onPress}
            >
                {label}
                {detail}
            </button>
        ),
        InputPrompt: ({ input }: { input: unknown }) => {
            prompted.push(input);
            return <kbd>key</kbd>;
        },
        usePreferredInput: () => preferred.input,
        takeCancel: (close: () => void) => {
            cancels.push(close);
            return () => void cancels.splice(cancels.indexOf(close), 1);
        },
        //  The picker's reads of the world: the player stands on the shared
        //  court, where the party's leader leads.
        useWorld: () => ({}),
        useWorldRead: (read: unknown) => read !== isOnPrivateCourt,
        useEvent: () => undefined,
        //  A page action a mounted component listens to now, held while it
        //  listens and let go when it stops, as the engine's `useAction`.
        useAction: (action: unknown, options: { enabled?: boolean }) => {
            const enabled = options.enabled ?? true;
            useEffect(() => {
                if (!enabled) return;
                listening.add(action);
                return () => void listening.delete(action);
            }, [action, enabled]);
        },
    };
});

//  The plates stand in the canvas, which this test has none of: the home's
//  own test covers the screen, and a view check the plates.
vi.mock("../../src/hud/home/HomePlates", () => ({
    HomePlates: () => <button hidden data-testid="plates" />,
}));
//  Home's work in the canvas and for the worn car, which their own tests
//  cover.
vi.mock("../../src/hud/carPreview/StudioWarmth", () => ({
    StudioWarmth: () => null,
}));
vi.mock("../../src/hud/home/WornCarNotice", () => ({
    WornCarNotice: () => null,
}));
//  Practice's screen, which its own tests cover, as the model it was
//  given.
vi.mock("../../src/hud/practice/PracticeScreen", () => ({
    PracticeScreen: ({ model }: { model: LobbyMenuModel }) => (
        <div data-testid="practice-screen">{model.practice?.drill}</div>
    ),
}));
const practiceScreen = () => screen.queryByTestId("practice-screen");

afterEach(() => {
    document.body.replaceChildren();
    listening.clear();
});

/** The home's model with nothing under way: Ada alone, the lesson done. */
const idleHome: HomeModel = {
    facts: {
        partySize: 1,
        isLeader: true,
        leaderName: "Ada",
        isConnected: true,
        hasQueueService: true,
        isSearching: false,
        canCancelSearch: false,
        awayName: null,
        searchWaitSeconds: 0,
        rankedBlockedSeconds: 0,
        rank: { kind: "new" },
        onboarding: Onboarding.Done,
    },
    link: HomeLink.Connected,
    column: {
        memberParty: null,
        notice: null,
        searchLine: null,
        buttons: [],
        focus: null,
    },
    strip: null,
    members: [],
    invite: null,
    isFirstRunShown: false,
    learnPress: LearnPress.Lesson,
    endNotice: null,
    endPlay: null,
    notice: null,
    pressMode: vi.fn(),
    press: vi.fn(),
};

/** A slot holding `name`, or an open one for null. */
function slot(name: string | null, flags: Partial<PartySlot> = {}): PartySlot {
    return {
        name,
        paint: "#ff8a3d",
        isLeader: false,
        isYou: false,
        isArriving: false,
        isAway: false,
        ...flags,
    };
}

/** A menu's model for Ada, the leader, alone in the lobby, with `change`
 *  over it. */
function model(change: Partial<LobbyMenuModel> = {}): LobbyMenuModel {
    return {
        screen: MenuScreen.Menu,
        slots: [slot("Ada", { isLeader: true, isYou: true }), slot(null)],
        isLeader: true,
        leaderName: "Ada",
        search: {
            isActive: false,
            canCancel: true,
            line: null,
            isRanked: false,
            offersCasual: false,
            isMine: false,
        },
        isPartyFull: false,
        isPartyTooLarge: false,
        awayName: null,
        isSearchWaiting: false,
        isHomeRefused: false,
        notice: null,
        lastMatch: null,
        rating: menuWords.rating({ ordinal: 17.26, matchesPlayed: 5 }),
        ratingChange: null,
        leaveMatch: null,
        leaveAsk: null,
        hasQueueService: true,
        leftEarly: null,
        practice: null,
        press: vi.fn(),
        ...change,
    };
}

/** The button whose text holds `text`. */
function button(text: string | RegExp) {
    return screen.getByRole("button", { name: text });
}

/** Practice's lobby menu under a Casual search 30 s in, with `press`. */
function practiceSearch(press: () => void) {
    render(
        <LobbyMenuView
            home={{
                ...idleHome,
                strip: {
                    title: stripWords.searching("Quick Play"),
                    clock: "0:30",
                    line: stripWords.casualFilling,
                    canCancel: true,
                    isWorking: true,
                    nextMode: HomeMode.Casual,
                },
                press,
            }}
            model={model({ screen: MenuScreen.Practice })}
        />,
    );
}

it("keeps the search strip and its Cancel in view in practice, on the keys' X, which driving leaves free", () => {
    const press = vi.fn();
    practiceSearch(press);
    expect(screen.getByText(stripWords.searching("Quick Play"))).toBeVisible();
    expect(screen.getByText("0:30")).toBeVisible();
    expect(document.querySelector(".ss-strip .ss-glyph")).toHaveTextContent(
        "X",
    );
    expect(listening.has(drills.actions.cancelSearch)).toBe(true);
    button(stripWords.cancel).click();
    expect(press).toHaveBeenCalledWith(HomeAction.CancelSearch);
});

it.each([
    { name: "searches", search: SearchState.Searching },
    { name: "finds a match", search: SearchState.Found },
])(
    "shows a member practicing on a court of their own that the leader $name, before the move",
    ({ search }) => {
        const strip = readSearchStrip({
            search,
            queueName: "casual",
            elapsedSeconds: 12,
            isLeader: false,
            leaderName: "Alice",
            partySize: 2,
            newMemberName: null,
            isCancelPressed: false,
            queuedNames: ["Alice"],
            isQueued: true,
            isLeaderQueued: true,
        });
        expect(strip).not.toBeNull();
        render(
            <LobbyMenuView
                home={{ ...idleHome, strip }}
                model={model({ screen: MenuScreen.Practice })}
            />,
        );
        expect(screen.getByText(strip?.title ?? "")).toBeVisible();
        expect(
            screen.queryByRole("button", { name: stripWords.cancel }),
        ).toBeNull();
    },
);

it("names no button on practice's Cancel for a pad, whose X is the powerslide there", () => {
    preferred.input = InputType.Gamepad;
    try {
        practiceSearch(vi.fn());
        expect(button(stripWords.cancel)).toBeVisible();
        expect(document.querySelector(".ss-strip .ss-glyph")).toBeNull();
    } finally {
        preferred.input = InputType.KeyboardAndMouse;
    }
});

it("mounts practice's screen in open play with the lobby's model", () => {
    render(
        <LobbyMenuView
            home={idleHome}
            model={model({
                screen: MenuScreen.Practice,
                practice: {
                    drill: DrillKind.Smash,
                    resetByName: null,
                    activity: PracticeActivity.Open,
                },
            })}
        />,
    );
    expect(practiceScreen()).toHaveTextContent(DrillKind.Smash);
    expect(screen.queryByRole("button", { name: /Quick Play/ })).toBeNull();
});

it.each([PracticeActivity.Lesson, PracticeActivity.FlightCourse])(
    "draws no practice screen during a %s, keeps Cancel search, and draws it again in open play",
    (activity) => {
        const practiceIn = (now: PracticeActivity) =>
            model({
                screen: MenuScreen.Practice,
                search: {
                    isActive: true,
                    canCancel: true,
                    line: null,
                    isRanked: false,
                    offersCasual: false,
                    isMine: true,
                },
                practice: {
                    drill: DrillKind.FreePlay,
                    resetByName: null,
                    activity: now,
                },
            });
        const { rerender } = render(
            <LobbyMenuView home={idleHome} model={practiceIn(activity)} />,
        );
        expect(practiceScreen()).toBeNull();
        expect(
            screen.getByRole("menuitem", { name: menuWords.cancelSearch }),
        ).toBeInTheDocument();
        rerender(
            <LobbyMenuView
                home={idleHome}
                model={practiceIn(PracticeActivity.Open)}
            />,
        );
        expect(practiceScreen()).not.toBeNull();
    },
);

it("gives a member no items of the lobby's own in the engine's menu", () => {
    render(
        <LobbyMenuView
            home={idleHome}
            model={model({
                screen: MenuScreen.Practice,
                isLeader: false,
                slots: [
                    slot("Ada", { isLeader: true }),
                    slot("Bo", { isYou: true }),
                ],
                practice: {
                    drill: DrillKind.Dig,
                    resetByName: "Ada",
                    activity: PracticeActivity.Open,
                },
            })}
        />,
    );
    expect(screen.queryAllByRole("menuitem")).toEqual([]);
    expect(practiceScreen()).not.toBeNull();
});

it("names the trip home after the match", () => {
    const shown = model({
        screen: MenuScreen.GoingHome,
        lastMatch: menuWords.lastMatch("Blue", 5, 7),
    });
    render(<LobbyMenuView home={idleHome} model={shown} />);
    expect(screen.getByText(menuWords.goingHome)).toBeVisible();
});

it("draws no panel over the court while the party loads into a match room", () => {
    const { container } = render(
        <LobbyMenuView
            home={idleHome}
            model={model({ screen: MenuScreen.Assembling })}
        />,
    );
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByText(menuWords.joiningMatch)).toBeNull();
});

it("offers Leave match in the engine's menu while the party loads into a match room, with its ask", () => {
    const shown = model({
        screen: MenuScreen.Assembling,
        leaveMatch: menuWords.leaveRankedAssembling,
        leaveAsk: menuWords.leaveMatchAsk,
    });
    render(<LobbyMenuView home={idleHome} model={shown} />);
    const item = screen.getByRole("menuitem");
    expect(item).toHaveTextContent(menuWords.leaveMatch);
    expect(item).toHaveTextContent(menuWords.leaveRankedAssembling);
    act(() => item.click());
    const ask = within(screen.getByTestId("pane"));
    expect(ask.getByText(menuWords.leaveMatchAsk)).toBeVisible();
    expect(
        ask.getByRole("button", { name: new RegExp(privateWords.leaveNo) }),
    ).toHaveFocus();
    expect(shown.press).not.toHaveBeenCalled();
    act(() => ask.getByRole("button", { name: menuWords.leaveMatch }).click());
    expect(shown.press).toHaveBeenCalledExactlyOnceWith(MenuAction.LeaveMatch);
});

it("asks the lobby court's leader before ending its match for everyone", () => {
    const shown = model({
        screen: MenuScreen.None,
        leaveMatch: menuWords.leaveInPlace,
        leaveAsk: menuWords.endMatchAsk,
    });
    render(<LobbyMenuView home={idleHome} model={shown} />);
    const item = screen.getByRole("menuitem");
    expect(item).toHaveTextContent(menuWords.leaveMatch);
    expect(item).toHaveTextContent(menuWords.leaveInPlace);
    act(() => item.click());
    expect(shown.press).not.toHaveBeenCalled();
    const ask = within(screen.getByTestId("pane"));
    expect(ask.getByText(menuWords.endMatchAsk)).toBeVisible();
    expect(menuWords.endMatchAsk).toBe("End the match for everyone?");
    expect(
        ask.getByRole("button", { name: new RegExp(privateWords.leaveNo) }),
    ).toHaveFocus();
    act(() => ask.getByRole("button", { name: menuWords.leaveMatch }).click());
    expect(shown.press).toHaveBeenCalledExactlyOnceWith(MenuAction.LeaveMatch);
});

it.each([
    { name: "while its room assembles", screen: MenuScreen.Assembling },
    { name: "while it plays", screen: MenuScreen.None },
])(
    "stands Leave match first of the game's rows, right under Resume, $name",
    ({ screen: shownScreen }) => {
        render(
            <LobbyMenuView
                home={idleHome}
                model={model({
                    screen: shownScreen,
                    leaveMatch: menuWords.leaveCasual,
                })}
            />,
        );
        const item = screen.getByRole("menuitem");
        //  Where the lesson's and the course's exits stand, so it never
        //  sits by the app's Leave game at the menu's foot.
        expect(item).toHaveAttribute("data-placement", "top");
        expect(item).toHaveAttribute("data-order", "0");
    },
);

describe("Leave match in a Quick Play or Ranked match", () => {
    afterEach(() => void cancels.splice(0));

    /** A queue match under way, whose leave asks first. */
    function playing(change: Partial<LobbyMenuModel> = {}) {
        return model({
            screen: MenuScreen.None,
            leaveMatch: menuWords.leaveRanked,
            leaveAsk: menuWords.leaveMatchAsk,
            ...change,
        });
    }

    /** Presses the engine menu's Leave match, and reads the ask it opens. */
    function openAsk() {
        act(() => screen.getByRole("menuitem").click());
        return within(screen.getByTestId("pane"));
    }

    const stay = new RegExp(privateWords.leaveNo);

    it.each([
        { name: "Quick Play", cost: menuWords.leaveCasual },
        { name: "Ranked", cost: menuWords.leaveRanked },
    ])(
        "asks once in $name, saying what leaving costs, with Stay focused",
        ({ cost }) => {
            const shown = playing({ leaveMatch: cost });
            render(<LobbyMenuView home={idleHome} model={shown} />);
            const ask = openAsk();
            expect(shown.press).not.toHaveBeenCalled();
            expect(ask.getByText(menuWords.leaveMatchAsk)).toBeVisible();
            expect(ask.getByText(cost)).toBeVisible();
            expect(ask.getByRole("button", { name: stay })).toHaveFocus();
            act(() =>
                ask.getByRole("button", { name: menuWords.leaveMatch }).click(),
            );
            expect(shown.press).toHaveBeenCalledExactlyOnceWith(
                MenuAction.LeaveMatch,
            );
        },
    );

    it("keeps the player in the match on Stay, and on Escape, Backspace or a pad's B", () => {
        const shown = playing();
        render(<LobbyMenuView home={idleHome} model={shown} />);
        const ask = openAsk();
        act(() => ask.getByRole("button", { name: stay }).click());
        expect(screen.queryByTestId("pane")).toBeNull();
        openAsk();
        act(() => cancels.at(-1)?.());
        expect(screen.queryByTestId("pane")).toBeNull();
        expect(shown.press).not.toHaveBeenCalled();
    });

    it("closes the ask unanswered when the match ends while it is open, and never brings it back", () => {
        const shown = playing();
        const { rerender } = render(
            <LobbyMenuView home={idleHome} model={shown} />,
        );
        openAsk();
        //  The result is written: Leave match is no longer offered.
        rerender(
            <LobbyMenuView
                home={idleHome}
                model={{ ...shown, leaveMatch: null }}
            />,
        );
        expect(screen.queryByTestId("pane")).toBeNull();
        expect(screen.queryByRole("menuitem")).toBeNull();
        //  The next match offers the leave again, with no ask open.
        rerender(<LobbyMenuView home={idleHome} model={shown} />);
        expect(screen.queryByTestId("pane")).toBeNull();
        expect(shown.press).not.toHaveBeenCalled();
    });
});

describe("readLeaveAsk", () => {
    it.each([
        [
            "a Quick Play match",
            { mode: MatchMode.Casual, isInPlace: false },
            false,
            2,
            menuWords.leaveMatchAsk,
        ],
        [
            "a Ranked match",
            { mode: MatchMode.Ranked, isInPlace: false },
            false,
            2,
            menuWords.leaveMatchAsk,
        ],
        [
            "a private match",
            { mode: MatchMode.Private, isInPlace: false },
            true,
            2,
            menuWords.leaveMatchAsk,
        ],
        [
            "a private match on the lobby's court",
            { mode: MatchMode.Private, isInPlace: true },
            true,
            2,
            menuWords.leaveMatchAsk,
        ],
        [
            "the lobby court's match, its leader with a friend",
            { mode: MatchMode.Casual, isInPlace: true },
            true,
            2,
            menuWords.endMatchAsk,
        ],
        [
            "the lobby court's match, its leader alone",
            { mode: MatchMode.Casual, isInPlace: true },
            true,
            1,
            menuWords.leaveMatchAsk,
        ],
        [
            "the lobby court's match, a member",
            { mode: MatchMode.Casual, isInPlace: true },
            false,
            2,
            menuWords.leaveMatchAsk,
        ],
    ] as const)(
        "asks once before leaving %s",
        (_, room, isLeader, partySize, title) => {
            expect(readLeaveAsk(room, { isLeader, partySize })).toBe(title);
        },
    );

    it("asks nothing with no match", () => {
        expect(readLeaveAsk(undefined, { isLeader: true, partySize: 1 })).toBe(
            null,
        );
    });
});

it("mounts practice's screen, which holds the drill keys, on the practice screen alone", () => {
    const practice = {
        drill: DrillKind.Smash,
        resetByName: null,
        activity: PracticeActivity.Open,
    };
    const { rerender } = render(
        <LobbyMenuView
            home={idleHome}
            model={model({ screen: MenuScreen.Practice, practice })}
        />,
    );
    expect(practiceScreen()).not.toBeNull();
    rerender(
        <LobbyMenuView
            home={idleHome}
            model={model({ screen: MenuScreen.Menu })}
        />,
    );
    expect(practiceScreen()).toBeNull();
    rerender(
        <LobbyMenuView
            home={idleHome}
            model={model({ screen: MenuScreen.None })}
        />,
    );
    expect(practiceScreen()).toBeNull();
});

it("draws nothing while a match plays", () => {
    const { container } = render(
        <LobbyMenuView
            home={idleHome}
            model={model({ screen: MenuScreen.None })}
        />,
    );
    expect(container).toBeEmptyDOMElement();
});

it("offers the way home again where the platform refused it, and names the menu's Leave", () => {
    const shown = model({
        screen: MenuScreen.GoingHome,
        isHomeRefused: true,
        notice: menuWords.homeFailed,
    });
    render(<LobbyMenuView home={idleHome} model={shown} />);
    expect(screen.getByText(menuWords.homeFailed)).toBeVisible();
    button(menuWords.goHomeAgain).click();
    expect(shown.press).toHaveBeenCalledWith(MenuAction.GoHome);
    expect(screen.getByText(/leave from the menu/)).toBeVisible();
});

describe("useArrivals", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("marks each friend for the mark's own time, however the party changes meanwhile, and again on a return", async () => {
        const { result, rerender } = renderHook(
            ({ ids }: { ids: string[] }) => useArrivals(ids),
            { initialProps: { ids: ["Ada"] } },
        );
        expect([...result.current]).toEqual([]);
        rerender({ ids: ["Ada", "Bo"] });
        expect([...result.current]).toEqual(["Bo"]);
        await act(async () => {
            vi.advanceTimersByTime((arrivalMarkSeconds * 1000) / 2);
        });
        rerender({ ids: ["Ada", "Bo", "Cy"] });
        expect([...result.current].sort()).toEqual(["Bo", "Cy"]);
        await act(async () => {
            vi.advanceTimersByTime((arrivalMarkSeconds * 1000) / 2);
        });
        expect([...result.current]).toEqual(["Cy"]);
        await act(async () => {
            vi.advanceTimersByTime((arrivalMarkSeconds * 1000) / 2);
        });
        expect([...result.current]).toEqual([]);
        //  Bo leaves and comes back.
        rerender({ ids: ["Ada", "Cy"] });
        rerender({ ids: ["Ada", "Cy", "Bo"] });
        expect([...result.current]).toEqual(["Bo"]);
    });

    it("marks nobody already in the party when the page's first draw had none yet", () => {
        const { result, rerender } = renderHook(
            ({ ids }: { ids: string[] }) => useArrivals(ids),
            { initialProps: { ids: [] as string[] } },
        );
        rerender({ ids: ["Ada", "Bo"] });
        expect([...result.current]).toEqual([]);
        rerender({ ids: ["Ada", "Bo", "Cy"] });
        expect([...result.current]).toEqual(["Cy"]);
    });
});

it("stands the plates aside while an overlay covers the home", () => {
    render(<LobbyMenuView model={model()} home={idleHome} />);
    expect(screen.getByTestId("plates")).toBeInTheDocument();
    act(() => useHomeOverlay.getState().setOpen(true));
    expect(screen.queryByTestId("plates")).toBeNull();
    act(() => useHomeOverlay.getState().setOpen(false));
    expect(screen.getByTestId("plates")).toBeInTheDocument();
});
