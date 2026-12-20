// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { createGameWorld, sendCommand } from "@spawnite/engine/core";
import { useMenu, WorldProvider } from "@spawnite/engine";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { game } from "../../../src/game";
import {
    PracticeScreen,
    readIsPracticeShown,
} from "../../../src/hud/practice/PracticeScreen";
import { practiceWords } from "../../../src/hud/practice/practiceWords";
import { HomePage, useHomePage } from "../../../src/lobby/homePage";
import { drillWords, MenuAction } from "../../../src/lobby/menuContent";
import {
    MenuScreen,
    type LobbyMenuModel,
} from "../../../src/lobby/useLobbyMenu";
import {
    PracticeActivity,
    RepOutcome,
    RepReason,
} from "../../../src/practice/activity";
import { DrillKind, DrillRefusal, drills } from "../../../src/practice/drills";
import { readPackShots } from "../../../src/practice/drillShots";
import {
    MatchPhase,
    MatchTrait,
    RefereeTrait,
} from "../../../src/rules/matchState";

//  Practice's screens over the room: shown in open play with no match on,
//  the Training key and rows back to the lobby's page, the shot and reset
//  keys, the reps it hears, and practice's Escape rows.
const listened = vi.hoisted(
    () =>
        [] as {
            action: unknown;
            enabled: boolean;
            onPress?: () => void;
        }[],
);
//  The handler each mounted component gave `useEvent`.
const heard = vi.hoisted(() => [] as ((event: unknown) => void)[]);
//  Each hold on the player's input, and each give back.
const taken = vi.hoisted(() => ({
    holds: 0,
    gives: 0,
    keeps: [] as unknown[][],
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    InputPrompt: () => <kbd>key</kbd>,
    useFreeCursor: () => undefined,
    takeInput: (options?: { keepInputs?: unknown[] }) => {
        taken.holds++;
        taken.keeps.push(options?.keepInputs ?? []);
        return () => {
            taken.gives++;
        };
    },
    //  An item of the engine's menu draws in place as a menu item.
    MenuItem: ({ label, onPress }: { label: string; onPress: () => void }) => (
        <button type="button" role="menuitem" onClick={onPress}>
            {label}
        </button>
    ),
    useAction: (
        action: unknown,
        options: { onPress?: () => void; enabled?: boolean },
    ) => {
        listened.push({
            action,
            enabled: options.enabled ?? true,
            onPress: options.onPress,
        });
    },
    useEvent: (_event: unknown, handler: (event: unknown) => void) => {
        heard.push(handler);
    },
}));
vi.mock("@spawnite/engine/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine/core")>()),
    sendCommand: vi.fn(() => Promise.resolve({ status: "accepted" })),
}));
//  The activity the page holds when a key is pressed.
const stamp = vi.hoisted(() => ({ expectedActivityId: 7 }));
//  The page holds its court's record, so its keys send.
const held = vi.hoisted(() => ({}));
vi.mock("../../../src/practice/activity", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../../src/practice/activity")
    >()),
    readActivityStamp: () => stamp,
    findPracticeActivity: () => held,
}));
//  The court the page's player stands on: the shared court unless a test
//  puts the player on one of their own.
const local = vi.hoisted(() => ({ court: 0 }));
vi.mock("../../../src/arena/courts", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../src/arena/courts")>()),
    isOnPrivateCourt: () => local.court !== 0,
}));

//  The court holds its one player, so the flight course is open.
vi.mock("../../../src/practice/activityRoom", async (importOriginal) => ({
    ...(await importOriginal<
        typeof import("../../../src/practice/activityRoom")
    >()),
    isSolo: () => true,
}));

let world: ReturnType<typeof createGameWorld>;
beforeEach(() => {
    world = createGameWorld(game);
});
afterEach(() => {
    cleanup();
    world.destroy();
    listened.length = 0;
    heard.length = 0;
    taken.holds = 0;
    taken.gives = 0;
    taken.keeps.length = 0;
    vi.mocked(sendCommand).mockClear();
    local.court = 0;
    useMenu.setState({ open: false, settingsOpen: false });
    useHomePage.setState({ page: HomePage.Modes, returnDrill: null });
});

function renderInWorld(view: ReactNode) {
    return render(view, {
        wrapper: ({ children }) => (
            <WorldProvider world={world}>{children}</WorldProvider>
        ),
    });
}

/** The lobby's model for Ada, the leader, in practice's `drill`. */
function model(
    drill = DrillKind.Dig,
    change: Partial<LobbyMenuModel> = {},
): LobbyMenuModel {
    return {
        screen: MenuScreen.Practice,
        slots: [],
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
        rating: "",
        ratingChange: null,
        leaveMatch: null,
        leaveAsk: null,
        hasQueueService: true,
        leftEarly: null,
        practice: {
            drill,
            resetByName: null,
            activity: PracticeActivity.Open,
        },
        press: vi.fn(),
        ...change,
    };
}

/** The last listener the screen gave `action`. */
const key = (action: unknown) =>
    listened.filter((each) => each.action === action).at(-1);

describe("when practice's screen shows", () => {
    it.each([
        { phase: null, isShown: true },
        { phase: MatchPhase.Off, isShown: true },
        { phase: MatchPhase.Countdown, isShown: false },
        { phase: MatchPhase.Playing, isShown: false },
        { phase: MatchPhase.Point, isShown: false },
        { phase: MatchPhase.Over, isShown: false },
    ])(
        "reads shown $isShown with the match at $phase",
        ({ phase, isShown }) => {
            if (phase) world.spawn(RefereeTrait, MatchTrait({ phase }));
            expect(readIsPracticeShown(world)).toBe(isShown);
        },
    );

    it("draws nothing over a match on the practice court", () => {
        world.spawn(RefereeTrait, MatchTrait({ phase: MatchPhase.Playing }));
        const { container } = renderInWorld(<PracticeScreen model={model()} />);
        expect(container).toBeEmptyDOMElement();
    });
});

describe("the way back to the Training page", () => {
    it("takes the party's leader back to the lobby's Training page on the Training key", () => {
        const shown = model(DrillKind.Dig);
        renderInWorld(<PracticeScreen model={shown} />);
        //  No card over the court: the pack plays.
        expect(document.querySelector(".ss-practice-card")).toBeNull();
        expect(key(drills.actions.lessonMenu)?.enabled).toBe(true);
        act(() => key(drills.actions.lessonMenu)?.onPress?.());
        expect(useHomePage.getState()).toMatchObject({
            page: HomePage.Training,
            returnDrill: DrillKind.Dig,
        });
        expect(shown.press).toHaveBeenCalledWith(MenuAction.Back);
    });

    it("takes the leader back from the keys' Training press too", () => {
        const shown = model(DrillKind.FreePlay);
        renderInWorld(<PracticeScreen model={shown} />);
        act(() =>
            screen
                .getByRole("button", {
                    name: new RegExp(practiceWords.trainingMenuRow),
                })
                .click(),
        );
        expect(useHomePage.getState().page).toBe(HomePage.Training);
        expect(shown.press).toHaveBeenCalledWith(MenuAction.Back);
    });

    it.each([true, false])(
        "leaves only the local court on Training (leader %s)",
        (isLeader) => {
            local.court = 1;
            const shown = model(DrillKind.FreePlay, { isLeader });
            renderInWorld(<PracticeScreen model={shown} />);
            expect(key(drills.actions.lessonMenu)?.enabled).toBe(true);
            act(() => key(drills.actions.lessonMenu)?.onPress?.());
            expect(sendCommand).toHaveBeenCalledWith(
                world,
                drills.commands.leavePrivateCourt,
                stamp,
            );
            expect(shown.press).not.toHaveBeenCalled();
            expect(useHomePage.getState().page).toBe(HomePage.Training);
        },
    );

    it.each([{ court: 0 }])(
        "gives a member no Training key or press on court $court",
        ({ court }) => {
            local.court = court;
            renderInWorld(
                <PracticeScreen
                    model={model(DrillKind.Dig, { isLeader: false })}
                />,
            );
            expect(key(drills.actions.lessonMenu)?.enabled).toBe(false);
            expect(
                screen.queryByRole("button", {
                    name: new RegExp(practiceWords.trainingMenuRow),
                }),
            ).toBeNull();
        },
    );

    it.each([
        { name: "the engine's menu", state: { open: true } },
        { name: "Settings", state: { settingsOpen: true } },
    ])("listens to no Training key under $name", ({ state }) => {
        renderInWorld(<PracticeScreen model={model()} />);
        expect(key(drills.actions.lessonMenu)?.enabled).toBe(true);
        act(() => useMenu.setState(state));
        expect(key(drills.actions.lessonMenu)?.enabled).toBe(false);
    });
});

describe("the keys in play", () => {
    it("steps the pack's shot on the arrows and resets the shot, the leader's alone", () => {
        const shown = model(DrillKind.Dig);
        renderInWorld(<PracticeScreen model={shown} />);
        expect(key(drills.actions.nextDrill)?.enabled).toBe(true);
        act(() => key(drills.actions.nextDrill)?.onPress?.());
        expect(sendCommand).toHaveBeenLastCalledWith(
            world,
            drills.commands.stepShot,
            { direction: "next", expectedEpoch: 0, ...stamp },
        );
        act(() => key(drills.actions.previousDrill)?.onPress?.());
        expect(sendCommand).toHaveBeenLastCalledWith(
            world,
            drills.commands.stepShot,
            { direction: "previous", expectedEpoch: 0, ...stamp },
        );
        act(() => key(drills.actions.resetDrill)?.onPress?.());
        expect(shown.press).toHaveBeenCalledWith(MenuAction.ResetDrill);
    });

    it("steps no shot in free play", () => {
        renderInWorld(<PracticeScreen model={model(DrillKind.FreePlay)} />);
        expect(key(drills.actions.nextDrill)?.enabled).toBe(false);
        expect(key(drills.actions.resetDrill)?.enabled).toBe(true);
    });

    it("listens to no shot or reset key on a member's page on the shared court", () => {
        renderInWorld(
            <PracticeScreen
                model={model(DrillKind.Dig, { isLeader: false })}
            />,
        );
        for (const action of [
            drills.actions.nextDrill,
            drills.actions.previousDrill,
            drills.actions.resetDrill,
        ])
            expect(key(action)?.enabled).toBe(false);
    });
});

describe("the reps the screen hears", () => {
    const hear = (
        repEpoch: number,
        outcome: RepOutcome,
        shotId = "",
        drillId = DrillKind.Dig,
    ) =>
        act(() => {
            for (const handler of heard)
                handler({
                    record: {
                        drillId,
                        repEpoch,
                        outcome,
                        reason: RepReason.None,
                        shotId,
                    },
                });
        });
    const madePips = () =>
        [...document.querySelectorAll(".ss-pack-pip")].map((pip) =>
            pip.classList.contains("is-made"),
        );

    it("credits the shot the room judged, though its record already shows the next", () => {
        renderInWorld(<PracticeScreen model={model(DrillKind.Dig)} />);
        const [, second] = readPackShots(DrillKind.Dig);
        hear(1, RepOutcome.Clear, `${second.id}:easy`);
        expect(madePips()).toEqual(
            readPackShots(DrillKind.Dig).map((_, index) => index === 1),
        );
    });

    it("keeps the pack's run when a result of another pack arrives late", () => {
        renderInWorld(<PracticeScreen model={model(DrillKind.Dig)} />);
        const [first] = readPackShots(DrillKind.Dig);
        const [smash] = readPackShots(DrillKind.Smash);
        hear(1, RepOutcome.Clear, `${first.id}:easy`);
        hear(2, RepOutcome.Clear, `${smash.id}:easy`, DrillKind.Smash);
        expect(madePips()[0]).toBe(true);
    });

    it("drops a result from before the pack started again", async () => {
        renderInWorld(<PracticeScreen model={model(DrillKind.Dig)} />);
        readPackShots(DrillKind.Dig).forEach((entry, index) =>
            hear(index + 1, RepOutcome.Clear, `${entry.id}:easy`),
        );
        await act(async () =>
            screen.getByRole("button", { name: practiceWords.again }).click(),
        );
        const [, second] = readPackShots(DrillKind.Dig);
        hear(0, RepOutcome.Clear, `${second.id}:easy`);
        expect(madePips().some(Boolean)).toBe(false);
        hear(1, RepOutcome.Clear, `${second.id}:easy`);
        expect(madePips()[1]).toBe(true);
    });

    it("keeps Pack done with the reason when the room refuses the next pack", async () => {
        renderInWorld(<PracticeScreen model={model(DrillKind.Dig)} />);
        readPackShots(DrillKind.Dig).forEach((entry, index) =>
            hear(index + 1, RepOutcome.Clear, `${entry.id}:easy`),
        );
        vi.mocked(sendCommand).mockResolvedValueOnce({
            status: "refused",
            reason: DrillRefusal.NotAlone,
        } as never);
        await act(async () =>
            screen
                .getByRole("button", {
                    name: practiceWords.nextPackTo(
                        drillWords[DrillKind.Smash].label,
                    ),
                })
                .click(),
        );
        const end = document.querySelector(".ss-pack-end");
        expect(end).toHaveTextContent(practiceWords.soloOnly);
    });

    it("says the court is busy, not to cancel the search, when the room refuses a pack start during a search", async () => {
        const searching = model(DrillKind.Dig, {
            search: { ...model().search, isActive: true, canCancel: true },
        });
        renderInWorld(<PracticeScreen model={searching} />);
        readPackShots(DrillKind.Dig).forEach((entry, index) =>
            hear(index + 1, RepOutcome.Clear, `${entry.id}:easy`),
        );
        //  The room starts a pack through a search, so its busy is a found
        //  match's, which Cancel search cannot answer.
        vi.mocked(sendCommand).mockResolvedValueOnce({
            status: "refused",
            reason: DrillRefusal.Busy,
        } as never);
        await act(async () =>
            screen
                .getByRole("button", {
                    name: practiceWords.nextPackTo(
                        drillWords[DrillKind.Smash].label,
                    ),
                })
                .click(),
        );
        const end = document.querySelector(".ss-pack-end");
        expect(end).toHaveTextContent(practiceWords.busy ?? "");
        expect(end).not.toHaveTextContent(practiceWords.searchFirst);
    });

    it("starts the pack again from the Escape menu's one restart on the end plate", async () => {
        const shown = model(DrillKind.Dig);
        renderInWorld(<PracticeScreen model={shown} />);
        readPackShots(DrillKind.Dig).forEach((entry, index) =>
            hear(index + 1, RepOutcome.Clear, `${entry.id}:easy`),
        );
        expect(document.querySelector(".ss-pack-end")).not.toBeNull();
        expect(
            screen.getAllByRole("menuitem").map((item) => item.textContent),
        ).toEqual([
            practiceWords.trainingMenuRow,
            practiceWords.restartPack,
            practiceWords.leave,
        ]);
        await act(async () =>
            screen
                .getByRole("menuitem", { name: practiceWords.restartPack })
                .click(),
        );
        expect(shown.press).not.toHaveBeenCalledWith(MenuAction.ResetDrill);
        expect(sendCommand).toHaveBeenLastCalledWith(
            world,
            drills.commands.startDrill,
            { drill: DrillKind.Dig, ...stamp },
        );
        expect(document.querySelector(".ss-pack-end")).toBeNull();
    });

    it("keeps the end plate whatever the ball placed after the pack does", () => {
        renderInWorld(<PracticeScreen model={model(DrillKind.Dig)} />);
        const entries = readPackShots(DrillKind.Dig);
        entries.forEach((entry, index) =>
            hear(index + 1, RepOutcome.Clear, `${entry.id}:easy`),
        );
        expect(document.querySelector(".ss-pack-end")).not.toBeNull();
        const [first] = entries;
        hear(entries.length + 1, RepOutcome.Miss, `${first.id}:easy`);
        expect(document.querySelector(".ss-pack-end")).not.toBeNull();
    });

    it("takes the player's input as the last shot is made, so a key held through the beat launches no next ball", () => {
        renderInWorld(<PracticeScreen model={model(DrillKind.Dig)} />);
        const entries = readPackShots(DrillKind.Dig);
        //  The room's epoch stays on the last rep: its beat runs.
        entries
            .slice(0, -1)
            .forEach((entry, index) =>
                hear(
                    index + 1 - entries.length,
                    RepOutcome.Clear,
                    `${entry.id}:easy`,
                ),
            );
        expect(taken.holds).toBe(0);
        hear(0, RepOutcome.Clear, `${entries.at(-1)?.id}:easy`);
        expect(document.querySelector(".ss-pack-end")).toBeNull();
        expect(taken.holds).toBeGreaterThan(taken.gives);
        //  The end plate's own keys still reach the game: the Training
        //  key, and X to cancel a search.
        for (const kept of taken.keeps)
            expect(kept).toEqual(
                expect.arrayContaining([
                    drills.actions.lessonMenu,
                    drills.actions.cancelSearch,
                ]),
            );
    });

    it("gives the input back when a pick starts the pack again", async () => {
        renderInWorld(<PracticeScreen model={model(DrillKind.Dig)} />);
        readPackShots(DrillKind.Dig).forEach((entry, index) =>
            hear(index + 1, RepOutcome.Clear, `${entry.id}:easy`),
        );
        await act(async () =>
            screen.getByRole("button", { name: practiceWords.again }).click(),
        );
        expect(document.querySelector(".ss-pack-end")).toBeNull();
        expect(taken.gives).toBe(taken.holds);
    });

    it("takes the party's leader home from the end plate's Leave practice", async () => {
        const shown = model(DrillKind.Dig);
        renderInWorld(<PracticeScreen model={shown} />);
        readPackShots(DrillKind.Dig).forEach((entry, index) =>
            hear(index + 1, RepOutcome.Clear, `${entry.id}:easy`),
        );
        useHomePage.setState({ page: HomePage.Training });
        const end = document.querySelector<HTMLElement>(".ss-pack-end");
        if (!end) throw new Error("No end plate.");
        act(() =>
            within(end)
                .getByRole("button", { name: practiceWords.leave })
                .click(),
        );
        expect(shown.press).toHaveBeenCalledWith(MenuAction.Back);
        expect(useHomePage.getState().page).toBe(HomePage.Modes);
    });

    it("leaves the reset key to the end plate, whose card reads it", () => {
        renderInWorld(<PracticeScreen model={model(DrillKind.Dig)} />);
        readPackShots(DrillKind.Dig).forEach((entry, index) =>
            hear(index + 1, RepOutcome.Clear, `${entry.id}:easy`),
        );
        expect(document.querySelector(".ss-pack-end")).not.toBeNull();
        expect(key(drills.actions.resetDrill)?.enabled).toBe(false);
    });

    it("calls the rep just judged and fills the made shot's pip", () => {
        renderInWorld(<PracticeScreen model={model(DrillKind.Dig)} />);
        expect(document.querySelectorAll(".ss-pack-pip.is-made")).toHaveLength(
            0,
        );
        hear(0, RepOutcome.Clear);
        expect(
            document.querySelector(".ss-practice-callout"),
        ).toHaveTextContent(practiceWords.made);
        expect(document.querySelectorAll(".ss-pack-pip.is-made")).toHaveLength(
            1,
        );
    });

    it("starts the run again on a pack left and come back to", () => {
        const shown = renderInWorld(
            <PracticeScreen model={model(DrillKind.Dig)} />,
        );
        hear(0, RepOutcome.Clear);
        shown.rerender(<PracticeScreen model={model(DrillKind.Smash)} />);
        shown.rerender(<PracticeScreen model={model(DrillKind.Dig)} />);
        expect(document.querySelectorAll(".ss-pack-pip.is-made")).toHaveLength(
            0,
        );
    });
});

describe("practice's Escape rows", () => {
    it("gives the leader the Training page, the reset and the way home", () => {
        const shown = model(DrillKind.FreePlay);
        renderInWorld(<PracticeScreen model={shown} />);
        expect(
            screen.getAllByRole("menuitem").map((item) => item.textContent),
        ).toEqual([
            practiceWords.trainingMenuRow,
            practiceWords.reset,
            practiceWords.leave,
        ]);
        useHomePage.setState({ page: HomePage.Training });
        act(() =>
            screen.getByRole("menuitem", { name: practiceWords.leave }).click(),
        );
        expect(shown.press).toHaveBeenCalledWith(MenuAction.Back);
        expect(useHomePage.getState().page).toBe(HomePage.Modes);
        act(() =>
            screen
                .getByRole("menuitem", { name: practiceWords.trainingMenuRow })
                .click(),
        );
        expect(useHomePage.getState().page).toBe(HomePage.Training);
    });

    it("gives the leader of a pack a restart from its first shot", async () => {
        renderInWorld(<PracticeScreen model={model(DrillKind.Smash)} />);
        expect(
            screen.getAllByRole("menuitem").map((item) => item.textContent),
        ).toEqual([
            practiceWords.trainingMenuRow,
            practiceWords.restartPack,
            practiceWords.reset,
            practiceWords.leave,
        ]);
        await act(async () =>
            screen
                .getByRole("menuitem", { name: practiceWords.restartPack })
                .click(),
        );
        expect(sendCommand).toHaveBeenLastCalledWith(
            world,
            drills.commands.startDrill,
            { drill: DrillKind.Smash, ...stamp },
        );
    });

    it("gives a member no rows, the leader picking", () => {
        renderInWorld(
            <PracticeScreen
                model={model(DrillKind.Dig, { isLeader: false })}
            />,
        );
        expect(screen.queryAllByRole("menuitem")).toEqual([]);
    });
});
