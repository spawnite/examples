// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import {
    GamepadButton,
    trackMovementKeys,
    useLoading,
    type TakeInputOptions,
} from "@spawnite/engine";
import { createGameWorld } from "@spawnite/engine/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { game } from "../../../src/game";
import {
    isStudioOpening,
    LeavingPageContext,
    openStudio,
} from "../../../src/hud/carPreview/studioOpening";
import { practiceWords } from "../../../src/hud/practice/practiceWords";
import { TileExtra } from "../../../src/hud/practice/tileKind";
import {
    TrainingFrame,
    TrainingPage,
    type TrainingPageProps,
} from "../../../src/hud/practice/TrainingPage";
import {
    readTrainingTiles,
    type TrainingMenuInput,
} from "../../../src/hud/practice/trainingTiles";
import { hintWords } from "../../../src/lobby/homeContent";
import { drillWords } from "../../../src/lobby/menuContent";
import { HomeMode } from "../../../src/lobby/homeModes";
import type { StripView } from "../../../src/lobby/searchStrip";
import { HomeLink } from "../../../src/lobby/useHome";
import { courseWords } from "../../../src/practice/courseWords";
import { DrillKind, drills } from "../../../src/practice/drills";

//  The Practice page as the lobby draws it: its Modes over its Drills,
//  a poster and a title each, a drill's shot count under its title, the
//  spoken description of each tile, and its own input. What a pick
//  sends is `trainingPick.test.ts`.

//  The pad's takers, the one taken last first.
const pads = vi.hoisted(() => ({ taken: [] as TakeInputOptions[] }));
//  A player's own keys for an action, by its name, over the game's.
const bound = vi.hoisted(() => ({ keys: new Map<string, string[]>() }));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        InputPrompt: ({ input }: { input: { name: string } }) => (
            <kbd data-prompt={input.name}>key</kbd>
        ),
        useFreeCursor: () => undefined,
        readBoundKeys: (action: Parameters<typeof engine.readBoundKeys>[0]) =>
            bound.keys.get(action.name) ?? engine.readBoundKeys(action),
        takeInput: (options: TakeInputOptions = {}) => {
            pads.taken.push(options);
            const give = engine.takeInput(options);
            return () => {
                pads.taken.splice(pads.taken.indexOf(options), 1);
                give();
            };
        },
    };
});

afterEach(() => {
    cleanup();
    bound.keys.clear();
});

/** The pad's `button`, offered to the takers last first. */
const pressPad = (button: GamepadButton) =>
    [...pads.taken]
        .reverse()
        .some((taker) => taker.onGamepad?.(button) === true);

const solo: TrainingMenuInput = {
    isLeader: true,
    learnRefusal: null,
    isCourseStarting: false,
};

function page(
    input: Partial<TrainingMenuInput> = {},
    change: Partial<TrainingPageProps> = {},
) {
    const props: TrainingPageProps = {
        tiles: readTrainingTiles({ ...solo, ...input }),
        onPick: vi.fn(),
        onBack: vi.fn(),
        notice: null,
        ...change,
    };
    const shown = render(<TrainingPage {...props} />);
    return Object.assign(props, {
        rerender: (more: Partial<TrainingMenuInput>) =>
            shown.rerender(
                <TrainingPage
                    {...props}
                    tiles={readTrainingTiles({ ...solo, ...input, ...more })}
                />,
            ),
    });
}

function part(selector: string) {
    const found = document.querySelector<HTMLElement>(selector);
    if (!found) throw new Error(`Nothing matches ${selector}.`);
    return found;
}

const tile = (name: string) =>
    screen.getByRole("button", { name: new RegExp(name) });

describe("the Training page", () => {
    it("takes its key and does nothing while another page opens over it", () => {
        const onPick = vi.fn();
        const onBack = vi.fn();
        render(
            <LeavingPageContext value>
                <TrainingPage
                    tiles={readTrainingTiles(solo)}
                    onPick={onPick}
                    onBack={onBack}
                    notice={null}
                    returnTo={DrillKind.FreePlay}
                />
            </LeavingPageContext>,
        );
        const press = new KeyboardEvent("keydown", {
            code: "Tab",
            key: "Tab",
            bubbles: true,
            cancelable: true,
        });
        document.body.dispatchEvent(press);
        expect(press.defaultPrevented).toBe(true);
        pressPad(GamepadButton.Select);
        expect(onPick).not.toHaveBeenCalled();
        // Back gives up the page on its way, and this one stays.
        useLoading.setState({ mountedScene: "court", isChanging: true });
        try {
            openStudio(
                () => undefined,
                () => undefined,
            );
            for (const { onCancel } of pads.taken) onCancel?.();
            expect(isStudioOpening()).toBe(false);
            expect(onBack).not.toHaveBeenCalled();
        } finally {
            useLoading.setState(useLoading.getInitialState());
        }
    });

    it("keeps all eight tiles in one group that stops every pad direction", () => {
        page();
        const group = part('[data-focus-edge-right="stop"]');
        for (const side of ["left", "up", "down"])
            expect(group).toHaveAttribute(`data-focus-edge-${side}`, "stop");
        const buttons = document.querySelectorAll<HTMLButtonElement>(
            ".ss-train-row button",
        );
        expect(buttons).toHaveLength(8);
        for (const button of buttons) expect(group).toContainElement(button);
    });

    it("shows each mode and drill over its own poster, with a shot count for each drill", () => {
        const shown = page();
        expect(part(".ss-train-title")).toHaveTextContent(
            practiceWords.trainingMenu,
        );
        expect(
            [...document.querySelectorAll(".ss-train-head")].map(
                (each) => each.textContent,
            ),
        ).toEqual([practiceWords.modesHead, practiceWords.packsHead]);
        const first = within(part(".ss-train-row.is-first"));
        const read = (each: HTMLElement, selector: string) =>
            each.querySelector(selector)?.textContent;
        expect(
            first
                .getAllByRole("button")
                .map((each) => read(each, ".ss-k-title")),
        ).toEqual([
            drillWords[DrillKind.FreePlay].label,
            practiceWords.learnToPlay,
            courseWords.entry,
        ]);
        const packs = within(part(".ss-train-row.is-packs")).getAllByRole(
            "button",
        );
        expect(packs).toHaveLength(5);
        expect(
            read(tile(drillWords[DrillKind.Dig].label), ".ss-k-line"),
        ).toMatch(/^\d+ shots?$/);
        const posters = [...first.getAllByRole("button"), ...packs].map(
            (button) => {
                expect(button).toHaveClass("is-poster");
                const image = button.querySelector("img");
                expect(image).toHaveAttribute("alt", "");
                return image?.getAttribute("src");
            },
        );
        expect(posters).toEqual([
            "assets/practice/free-play.webp",
            "assets/practice/learn-to-play.webp",
            "assets/practice/flight-course.webp",
            "assets/practice/dig.webp",
            "assets/practice/smash.webp",
            "assets/practice/hanging-ball.webp",
            "assets/practice/wall-read.webp",
            "assets/practice/serve.webp",
        ]);
        //  A mode's name says what it is, so it stands alone.
        for (const each of first.getAllByRole("button"))
            expect(each.querySelector(".ss-k-line")).toBeNull();
        for (const each of packs)
            expect(read(each, ".ss-k-line")).toMatch(/^\d+ shots?$/);
        tile(practiceWords.learnToPlay).click();
        expect(shown.onPick).toHaveBeenCalledWith(TileExtra.Learn);
    });

    it("reads out each tile's teaching line after its name, and draws it nowhere", () => {
        page();
        expect(tile(courseWords.entry).getAttribute("aria-label")).toBe(
            `${courseWords.entry}, ${practiceWords.about[TileExtra.Course]}`,
        );
        //  A drill's shot count is read between its name and its teaching.
        expect(
            tile(drillWords[DrillKind.Dig].label).getAttribute("aria-label"),
        ).toMatch(/^Dig, \d+ shots?, /);
        for (const teaching of Object.values(practiceWords.about))
            expect(document.body.textContent).not.toContain(teaching);
    });

    it("focuses Free play first", () => {
        page();
        expect(document.activeElement).toBe(
            tile(drillWords[DrillKind.FreePlay].label),
        );
    });

    it("focuses the pack last played on the return from the court", () => {
        page({ lastDrill: DrillKind.Dig });
        expect(document.activeElement).toBe(
            tile(drillWords[DrillKind.Dig].label),
        );
    });

    it("lands a player new to the game on Learn to play", () => {
        page({ isNewPlayer: true });
        expect(document.activeElement).toBe(tile(practiceWords.learnToPlay));
    });

    it("moves the focus with the pointer", () => {
        page();
        const smash = tile(drillWords[DrillKind.Smash].label);
        act(() => {
            smash.dispatchEvent(
                new MouseEvent("pointermove", { bubbles: true }),
            );
        });
        expect(document.activeElement).toBe(smash);
    });

    it("gives a focus on nothing back to the page's lead as the page draws again", () => {
        const shown = page();
        act(() => tile(drillWords[DrillKind.Dig].label).focus());
        act(() => tile(drillWords[DrillKind.Dig].label).blur());
        shown.rerender({});
        expect(document.activeElement).toBe(
            tile(drillWords[DrillKind.FreePlay].label),
        );
    });

    it("opens every tile to a party's member, each pick their own, with no Solo only", () => {
        const onPick = vi.fn();
        page(
            { isLeader: false, isPartyOfMany: true, lastDrill: DrillKind.Dig },
            { onPick },
        );
        const heads = [...document.querySelectorAll(".ss-train-head")];
        expect(heads[1]).toHaveTextContent(practiceWords.packsHead);
        for (const each of screen.getAllByRole("button")) {
            expect(each).toBeEnabled();
            expect(each.getAttribute("aria-label") ?? "").not.toContain(
                practiceWords.soloOnly,
            );
        }
        //  The member's last pack takes the focus, as a player's alone.
        expect(document.activeElement).toBe(
            tile(drillWords[DrillKind.Dig].label),
        );
        for (const name of [
            drillWords[DrillKind.FreePlay].label,
            practiceWords.learnToPlay,
            courseWords.entry,
            drillWords[DrillKind.Dig].label,
        ])
            act(() => tile(name).click());
        expect(onPick.mock.calls.map(([kind]) => kind)).toEqual([
            DrillKind.FreePlay,
            TileExtra.Learn,
            TileExtra.Course,
            DrillKind.Dig,
        ]);
    });

    it("moves the focus to an open tile when the one in hand closes", () => {
        const shown = page();
        act(() => tile(courseWords.entry).focus());
        shown.rerender({ isCourseStarting: true });
        expect(tile(courseWords.entry)).toBeDisabled();
        expect(document.activeElement).toBe(
            tile(drillWords[DrillKind.FreePlay].label),
        );
    });

    it("leaves the pad to the home's route, which steps the rail and cancels the search, and takes its Select back", () => {
        const shown = page();
        //  No taker scopes the pad to the grid, so the home's own taker,
        //  which has no root, stays in front.
        expect(pads.taken.some((taker) => taker.root)).toBe(false);
        act(() => {
            expect(pressPad(GamepadButton.Select)).toBe(true);
        });
        expect(shown.onBack).toHaveBeenCalledOnce();
        expect(pressPad(GamepadButton.RightShoulder)).toBe(false);
        expect(pressPad(GamepadButton.West)).toBe(false);
    });

    it("leaves all four d-pad directions to the engine on both rows", () => {
        const shown = page();
        for (const button of [
            tile(practiceWords.learnToPlay),
            tile(drillWords[DrillKind.Dig].label),
        ]) {
            act(() => button.focus());
            for (const direction of [
                GamepadButton.DpadUp,
                GamepadButton.DpadDown,
                GamepadButton.DpadLeft,
                GamepadButton.DpadRight,
            ]) {
                expect(pressPad(direction)).toBe(false);
                expect(document.activeElement).toBe(button);
            }
        }
        expect(shown.onPick).not.toHaveBeenCalled();
        expect(shown.onBack).not.toHaveBeenCalled();
    });

    it("says why the last pick did not start", () => {
        page({}, { notice: practiceWords.busy ?? null });
        expect(part(".ss-train-notice")).toHaveTextContent(
            practiceWords.busy ?? "",
        );
    });

    it("goes back to the modes on the engine's cancel, with nothing picked, and leaves the pad's B to it", () => {
        const shown = page();
        const back = [...pads.taken].reverse().find((taker) => taker.onCancel);
        act(() => {
            expect(pressPad(GamepadButton.East)).toBe(false);
            back?.onCancel?.();
        });
        expect(shown.onBack).toHaveBeenCalledOnce();
        expect(shown.onPick).not.toHaveBeenCalled();
    });
});

describe("the Training page's own input", () => {
    //  The game's key table on the page, so Tab is the menu's key as it
    //  is in play.
    let stopKeys: () => void = () => undefined;
    let world: ReturnType<typeof createGameWorld>;
    beforeEach(() => {
        world = createGameWorld(game);
        stopKeys = trackMovementKeys(window, world);
    });
    afterEach(() => {
        stopKeys();
        world.destroy();
    });

    function press(code: string, shiftKey = false) {
        const target = document.activeElement ?? document.body;
        const event = new KeyboardEvent("keydown", {
            code,
            key: code,
            shiftKey,
            bubbles: true,
            cancelable: true,
        });
        target.dispatchEvent(event);
        return event;
    }

    it("goes back to the modes on the menus' Back key, Backspace", () => {
        const shown = page();
        expect(press("Backspace").defaultPrevented).toBe(true);
        expect(shown.onBack).toHaveBeenCalledOnce();
        expect(shown.onPick).not.toHaveBeenCalled();
    });

    it("goes back to the modes on the Training key, as the court's key came here", () => {
        const shown = page();
        expect(press("Tab").defaultPrevented).toBe(true);
        expect(shown.onBack).toHaveBeenCalledOnce();
    });

    it("goes back on Backspace and the Practice key with the focus off the grid, as on the search strip's Cancel", () => {
        const shown = page();
        const cancel = document.createElement("button");
        document.body.append(cancel);
        try {
            cancel.focus();
            expect(press("Backspace").defaultPrevented).toBe(true);
            expect(press("Tab").defaultPrevented).toBe(true);
            expect(shown.onBack).toHaveBeenCalledTimes(2);
        } finally {
            cancel.remove();
        }
    });

    it("leaves Shift+Tab to the browser, so the focus can leave the grid for the top bar and the search strip", () => {
        const shown = page();
        expect(press("Tab", true).defaultPrevented).toBe(false);
        expect(shown.onBack).not.toHaveBeenCalled();
    });

    it("returns to the drill the court's Practice key left on that key again, and goes back to the modes on Backspace", () => {
        const shown = page({}, { returnTo: DrillKind.FreePlay });
        expect(press("Tab").defaultPrevented).toBe(true);
        expect(shown.onPick).toHaveBeenCalledWith(DrillKind.FreePlay);
        expect(shown.onBack).not.toHaveBeenCalled();
        expect(press("Backspace").defaultPrevented).toBe(true);
        expect(shown.onBack).toHaveBeenCalledOnce();
    });

    it("goes back to the modes on the Practice key where the drill it would return to has closed", () => {
        //  A friend's join closes the packs, and a member's page closes
        //  every tile: the key never presses a tile a click cannot.
        const shown = page({ isLeader: false }, { returnTo: DrillKind.Dig });
        expect(press("Tab").defaultPrevented).toBe(true);
        expect(shown.onPick).not.toHaveBeenCalled();
        expect(shown.onBack).toHaveBeenCalledOnce();
    });

    it("goes back on the Practice key the player rebound to a letter", () => {
        bound.keys.set(drills.actions.lessonMenu.name, ["KeyP"]);
        const shown = page();
        expect(press("KeyP").defaultPrevented).toBe(true);
        expect(shown.onBack).toHaveBeenCalledOnce();
    });

    /** The page with its foot, as the home draws it. */
    function frame({
        strip = null,
        isLeaving = false,
    }: { strip?: StripView | null; isLeaving?: boolean } = {}) {
        const props: TrainingPageProps = {
            tiles: readTrainingTiles(solo),
            onPick: vi.fn(),
            onBack: vi.fn(),
            notice: null,
        };
        render(
            <LeavingPageContext value={isLeaving}>
                <TrainingFrame
                    home={{ link: HomeLink.Connected, strip }}
                    {...props}
                />
            </LeavingPageContext>,
        );
        return props;
    }
    const back = () => screen.getByRole("button", { name: hintWords.back });

    it("goes back to the modes on a click of Back, once, with nothing picked", () => {
        const shown = frame();
        act(() => back().click());
        expect(shown.onBack).toHaveBeenCalledOnce();
        expect(shown.onPick).not.toHaveBeenCalled();
    });

    it("marks Back alone under the pointer, keeps its key and the Practice key, and gives the arrows back to the tiles", () => {
        const shown = frame();
        act(() => {
            back().dispatchEvent(
                new MouseEvent("pointerover", { bubbles: true }),
            );
        });
        expect(document.activeElement).toBe(back());
        expect(press("Backspace").defaultPrevented).toBe(true);
        expect(press("Tab").defaultPrevented).toBe(true);
        expect(shown.onBack).toHaveBeenCalledTimes(2);
        press("ArrowUp");
        expect(document.activeElement).toBe(
            tile(drillWords[DrillKind.FreePlay].label),
        );
    });

    it("keeps Cancel search beside Back while a search may be cancelled", () => {
        frame({
            strip: {
                title: "Searching",
                line: null,
                clock: null,
                canCancel: true,
                isWorking: true,
                nextMode: HomeMode.Casual,
            },
        });
        expect(screen.getByText(hintWords.cancelSearch)).toBeVisible();
        expect(back()).toBeVisible();
    });

    it("gives up the page on its way on a click of Back, and stays", () => {
        const shown = frame({ isLeaving: true });
        useLoading.setState({ mountedScene: "court", isChanging: true });
        try {
            openStudio(
                () => undefined,
                () => undefined,
            );
            act(() => back().click());
            expect(isStudioOpening()).toBe(false);
            expect(shown.onBack).not.toHaveBeenCalled();
        } finally {
            useLoading.setState(useLoading.getInitialState());
        }
    });

    //  The grid's geometry is `cardFocus`'s own tests: the page has no
    //  layout under jsdom, so this reads the walk's hand-off alone.
    it("walks the tiles on the arrows", () => {
        page();
        expect(press("ArrowRight").defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(tile(practiceWords.learnToPlay));
    });
});
