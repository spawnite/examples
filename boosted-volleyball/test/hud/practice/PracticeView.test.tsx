// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import {
    InputType,
    isInputTaken,
    listenToAction,
    trackMovementKeys,
    type TakeInputOptions,
} from "@spawnite/engine";
import { createGameWorld } from "@spawnite/engine/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MachineFeedLimit } from "../../../src/bots/machine";
import { game } from "../../../src/game";
import {
    RepResult,
    type PracticeShown,
} from "../../../src/hud/practice/packRun";
import {
    PracticeView,
    readPracticeNotices,
    type PracticeViewProps,
} from "../../../src/hud/practice/PracticeView";
import { practiceWords } from "../../../src/hud/practice/practiceWords";
import { drillWords, menuWords } from "../../../src/lobby/menuContent";
import { DrillKind, drills } from "../../../src/practice/drills";
import { readPackShots } from "../../../src/practice/drillShots";

//  Practice's screens in each state: free play's clean court, a pack's
//  plate and its callout, and the end plate with its own input. The
//  Training page is the lobby's, `TrainingPage.test.tsx`. An input's glyph draws as a key cap that names its input.
const preferred = vi.hoisted(() => ({ input: "keyboard-and-mouse" }));
//  The engine's own `takeInput` holds the input, so a key event reaches
//  a card as it does on a page; the test reads what the card gave it.
const inputTaken = vi.hoisted(() => ({
    options: null as TakeInputOptions | null,
}));
//  The menu key's binding where a test remaps it.
const bound = vi.hoisted(() => ({ keys: null as readonly string[] | null }));
vi.mock("@spawnite/engine", async (importOriginal) => {
    const engine = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...engine,
        InputPrompt: ({ input }: { input: { name: string } }) => (
            <kbd data-prompt={input.name}>key</kbd>
        ),
        usePreferredInput: () => preferred.input,
        useFreeCursor: () => undefined,
        readBoundKeys: (action: Parameters<typeof engine.readBoundKeys>[0]) =>
            bound.keys ?? engine.readBoundKeys(action),
        takeInput: (options: TakeInputOptions) => {
            inputTaken.options = options;
            return engine.takeInput(options);
        },
    };
});

afterEach(() => {
    cleanup();
    preferred.input = InputType.KeyboardAndMouse;
    bound.keys = null;
    inputTaken.options = null;
});

const pack = (change: Partial<PracticeShown & { kind: "pack" }> = {}) =>
    ({
        kind: "pack",
        drill: DrillKind.Dig,
        shot: 1,
        made: [true, false, false, false],
        missed: [false, false, false, false],
        result: null,
        isRetry: false,
        end: null,
        ...change,
    }) satisfies PracticeShown;

function view(change: Partial<PracticeViewProps> = {}) {
    const props: PracticeViewProps = {
        shown: pack(),
        isLeader: true,
        leaderName: "Ada",
        resetByName: null,
        notice: null,
        hintsKey: "a",
        onTraining: vi.fn(),
        onLeave: vi.fn(),
        onCancelSearch: null,
        onAgain: vi.fn(),
        onNextPack: vi.fn(),
        ...change,
    };
    const shown = render(<PracticeView {...props} />);
    return Object.assign(props, {
        rerender: (more: Partial<PracticeViewProps>) =>
            shown.rerender(<PracticeView {...props} {...more} />),
    });
}

function part(selector: string) {
    const found = document.querySelector<HTMLElement>(selector);
    if (!found) throw new Error(`Nothing matches ${selector}.`);
    return found;
}

const card = () => within(part(".ss-practice-card"));

/** The actions whose key caps the page shows, in page order. */
const prompted = () =>
    [...document.querySelectorAll<HTMLElement>("kbd[data-prompt]")].map(
        (cap) => cap.dataset.prompt,
    );

describe("free play", () => {
    it("leaves the court clean: no plate, and the reset and the menu's key on one row that fades", () => {
        view({ shown: { kind: "free" } });
        expect(document.querySelector(".ss-pack-plate")).toBeNull();
        const keys = part(".ss-practice-keys");
        expect(keys).toHaveClass("is-fading");
        expect(prompted()).toEqual([
            drills.actions.resetDrill.name,
            drills.actions.lessonMenu.name,
        ]);
        expect(keys.querySelectorAll(".ss-hint")).toHaveLength(2);
    });

    it("keeps a touch player's menu press, with no key caps and no fade", () => {
        preferred.input = InputType.Touch;
        const shown = view({ shown: { kind: "free" } });
        expect(prompted()).toEqual([]);
        expect(part(".ss-practice-keys")).not.toHaveClass("is-fading");
        screen
            .getByRole("button", { name: practiceWords.trainingMenuRow })
            .click();
        expect(shown.onTraining).toHaveBeenCalledOnce();
    });

    it("offers a member no Training press and no keys, the leader picking", () => {
        view({
            shown: { kind: "free" },
            isLeader: false,
            onTraining: null,
        });
        expect(document.querySelector(".ss-practice-keys")).toBeNull();
        expect(
            screen.queryByRole("button", {
                name: practiceWords.trainingMenuRow,
            }),
        ).toBeNull();
    });
});

describe("a pack's plate", () => {
    it("names the pack, fills a pip a made shot, outlines the one under way and counts it", () => {
        view();
        expect(part(".ss-pack-name")).toHaveTextContent(
            drillWords[DrillKind.Dig].label,
        );
        const pips = [...document.querySelectorAll(".ss-pack-pip")];
        expect(
            pips.map((pip) =>
                ["is-made", "is-now"].filter((mark) =>
                    pip.classList.contains(mark),
                ),
            ),
        ).toEqual([["is-made"], ["is-now"], [], []]);
        expect(screen.getByLabelText(practiceWords.shotOf(2, 4))).toBeVisible();
        expect(part(".ss-pack-count")).toHaveTextContent(
            `${practiceWords.shot} 2 / 4`,
        );
    });

    it("tints a shot that had a miss apart from one made first try and one not yet played", () => {
        view({
            shown: pack({
                shot: 3,
                made: [true, true, false, false],
                missed: [false, true, true, false],
            }),
        });
        const pips = [...document.querySelectorAll(".ss-pack-pip")];
        expect(
            pips.map((pip) =>
                ["is-made", "is-missed"].filter((mark) =>
                    pip.classList.contains(mark),
                ),
            ),
        ).toEqual([["is-made"], ["is-made", "is-missed"], ["is-missed"], []]);
    });

    it("keeps the leader's reset and menu key on a quiet line through the pack, and the shot step while the ball waits", () => {
        const shown = view({ isBallWaiting: true });
        const keys = part(".ss-practice-keys");
        expect(keys).not.toHaveClass("is-fading");
        expect(prompted()).toEqual([
            drills.actions.resetDrill.name,
            drills.actions.lessonMenu.name,
            drills.actions.previousDrill.name,
            drills.actions.nextDrill.name,
        ]);
        const step = part(".ss-practice-step");
        expect(step).toHaveTextContent(practiceWords.shot);
        expect(step).not.toHaveClass("is-hidden");
        //  The ball launched: the step leaves and keeps its slot.
        shown.rerender({ isBallWaiting: false });
        expect(part(".ss-practice-step")).toBe(step);
        expect(step).toHaveClass("is-hidden");
        expect(keys).not.toHaveClass("is-hidden");
        //  A blocked feed holds the ball for no one, and the step is how
        //  the leader tries another shot, so it stays with the deck gone.
        shown.rerender({
            isBallWaiting: false,
            isBallHeld: true,
            feedBlock: MachineFeedLimit.SideWall,
        });
        expect(step).not.toHaveClass("is-hidden");
        expect(part(".ss-pack-deck")).toHaveClass("is-hidden");
        //  Hit into flight, the blocked ball needs no step.
        shown.rerender({
            isBallWaiting: false,
            isBallHeld: false,
            feedBlock: MachineFeedLimit.SideWall,
        });
        expect(step).toHaveClass("is-hidden");
        //  A drill's member who leads the party, on a court of their own
        //  in a party: the Training key alone.
        shown.rerender({ isLeader: false, isBallWaiting: true });
        expect(prompted()).toEqual([drills.actions.lessonMenu.name]);
        expect(document.querySelector(".ss-practice-step")).toBeNull();
        shown.rerender({
            isLeader: false,
            onTraining: null,
            isBallWaiting: true,
        });
        expect(prompted()).toEqual([]);
    });

    it("shows the launch cue and the make rule under the plate while the ball waits, and neither once it flies or a callout shows", () => {
        const shown = view({ isBallWaiting: true });
        const deck = part(".ss-practice-top .ss-pack-deck");
        expect(deck).not.toHaveClass("is-hidden");
        expect(part(".ss-pack-cue")).toHaveTextContent(practiceWords.launchCue);
        expect(part(".ss-pack-goal")).toHaveTextContent(
            practiceWords.packGoal[DrillKind.Dig],
        );
        shown.rerender({ isBallWaiting: false });
        expect(part(".ss-pack-deck")).toBe(deck);
        expect(deck).toHaveClass("is-hidden");
        shown.rerender({
            isBallWaiting: true,
            shown: pack({ result: RepResult.Made }),
        });
        expect(deck).toHaveClass("is-hidden");
        //  A touch player's lines follow the ball as a key player's do.
        cleanup();
        preferred.input = InputType.Touch;
        view({ isBallWaiting: true });
        expect(part(".ss-pack-deck")).not.toHaveClass("is-hidden");
    });

    it("states the make rule with no launch cue in a pack the player hits from rest", () => {
        view({
            isBallWaiting: true,
            shown: pack({
                drill: DrillKind.Serve,
                shot: 0,
                made: [false],
                missed: [false],
            }),
        });
        expect(part(".ss-pack-goal")).toHaveTextContent(
            practiceWords.packGoal[DrillKind.Serve],
        );
        expect(document.querySelector(".ss-pack-cue")).toBeNull();
        cleanup();
        view({ shown: { kind: "free" }, isBallWaiting: true });
        expect(document.querySelector(".ss-pack-deck")).toBeNull();
    });

    it("says the shot comes again after a miss, as the count holds on it", () => {
        const shown = view({
            isBallWaiting: true,
            shown: pack({ isRetry: true }),
        });
        expect(part(".ss-pack-cue")).toHaveTextContent(practiceWords.retryCue);
        shown.rerender({ isBallWaiting: true, shown: pack() });
        expect(part(".ss-pack-cue")).toHaveTextContent(practiceWords.launchCue);
        cleanup();
        view({
            isBallWaiting: true,
            shown: pack({
                isRetry: true,
                drill: DrillKind.Serve,
                shot: 0,
                made: [false],
                missed: [true],
            }),
        });
        expect(part(".ss-pack-cue")).toHaveTextContent(practiceWords.retry);
    });

    it("names the hanging ball's move for the shot under way over the make rule, and again after a miss", () => {
        const hang = (change: Partial<PracticeShown & { kind: "pack" }>) =>
            pack({
                drill: DrillKind.Hang,
                made: [false, false, false, false],
                missed: [false, false, false, false],
                ...change,
            });
        const shown = view({ isBallWaiting: true, shown: hang({ shot: 0 }) });
        expect(part(".ss-pack-cue")).toHaveTextContent(
            /^Lift up, boost in, flip into it$/,
        );
        expect(part(".ss-pack-goal")).toHaveTextContent(
            practiceWords.packGoal[DrillKind.Hang],
        );
        //  The mirrored wide shot is the wide shot's move.
        shown.rerender({ isBallWaiting: true, shown: hang({ shot: 3 }) });
        expect(part(".ss-pack-cue")).toHaveTextContent(
            /^Turn in, lift, then flip into it$/,
        );
        shown.rerender({
            isBallWaiting: true,
            shown: hang({ shot: 1, isRetry: true }),
        });
        expect(part(".ss-pack-cue")).toHaveTextContent(
            /^Again: boost, jump, lift, flip into it$/,
        );
    });

    it("tells the player to flip into the Smash pack's still first ball, and launches the sets after it on a move", () => {
        const smash = (shot: number) =>
            pack({
                drill: DrillKind.Smash,
                shot,
                made: readPackShots(DrillKind.Smash).map(() => false),
                missed: readPackShots(DrillKind.Smash).map(() => false),
            });
        const shown = view({ isBallWaiting: true, shown: smash(0) });
        expect(part(".ss-pack-cue")).toHaveTextContent(
            /^Jump, then jump again to flip into it$/,
        );
        shown.rerender({ isBallWaiting: true, shown: smash(1) });
        expect(part(".ss-pack-cue")).toHaveTextContent(practiceWords.launchCue);
    });

    it("shows a member the deck while the ball waits, since any player's input launches it", () => {
        view({ isLeader: false, isBallWaiting: true });
        expect(part(".ss-pack-deck")).not.toHaveClass("is-hidden");
        expect(part(".ss-pack-cue")).toHaveTextContent(practiceWords.launchCue);
        expect(part(".ss-pack-goal")).toHaveTextContent(
            practiceWords.packGoal[DrillKind.Dig],
        );
    });

    it("leaves the shot step off for a pack of one shot", () => {
        view({
            isBallWaiting: true,
            shown: pack({ shot: 0, made: [false], missed: [false] }),
        });
        expect(prompted()).toEqual([
            drills.actions.resetDrill.name,
            drills.actions.lessonMenu.name,
        ]);
        expect(document.querySelector(".ss-practice-step")).toBeNull();
    });

    it.each([
        { result: RepResult.Made, words: practiceWords.made, slab: "is-mint" },
        {
            result: RepResult.Missed,
            words: practiceWords.missed,
            slab: "is-miss",
        },
    ])(
        "hangs the $result callout under the plate during the beat",
        ({ result, words, slab }) => {
            const shown = view({ shown: pack({ result }) });
            const callout = part(".ss-practice-top .ss-practice-callout");
            expect(callout).toHaveTextContent(words);
            expect(callout.querySelector(".ss-slab")).toHaveClass(slab);
            shown.rerender({ shown: pack() });
            expect(document.querySelector(".ss-practice-callout")).toBeNull();
        },
    );
});

describe("the notices", () => {
    it("lists the lobby's notice, who reset the shot and a held feed, in order", () => {
        expect(
            readPracticeNotices({
                notice: "Search again.",
                resetByName: "Ada",
                feedBlock: MachineFeedLimit.Net,
            }),
        ).toEqual([
            "Search again.",
            menuWords.drillResetBy("Ada"),
            practiceWords.feedBlocked,
        ]);
        expect(
            readPracticeNotices({ notice: null, resetByName: null }),
        ).toEqual([]);
    });
});

describe("the pack's end", () => {
    const done = pack({
        shot: 0,
        made: [true, true, true, true],
        missed: [false, true, false, false],
        end: { firstTry: 3, length: 4 },
    });

    it("names the pack, says how it went and offers Again, the next pack by name and the Training page, Again first", () => {
        const shown = view({ shown: done });
        //  The pack's name leads, over Pack done.
        expect(part(".ss-pack-end-title")).toHaveTextContent(
            drillWords[DrillKind.Dig].label,
        );
        expect(part(".ss-pack-end-done")).toHaveTextContent(
            practiceWords.packDone,
        );
        expect(part(".ss-pack-end-digits")).toHaveTextContent("3 / 4");
        expect(document.querySelector(".ss-practice-keys")).toBeNull();
        expect(document.activeElement).toHaveTextContent(practiceWords.again);
        card().getByRole("button", { name: practiceWords.again }).click();
        expect(shown.onAgain).toHaveBeenCalledOnce();
        card()
            .getByRole("button", {
                name: practiceWords.nextPackTo(
                    drillWords[DrillKind.Smash].label,
                ),
            })
            .click();
        expect(shown.onNextPack).toHaveBeenCalledOnce();
        card()
            .getByRole("button", { name: practiceWords.trainingMenuRow })
            .click();
        expect(shown.onTraining).toHaveBeenCalledOnce();
    });

    it("offers the way home last, under the Training page, for the party's leader alone", () => {
        const shown = view({ shown: done });
        expect(
            card()
                .getAllByRole("button")
                .map((press) => press.textContent),
        ).toEqual([
            practiceWords.again,
            practiceWords.nextPackTo(drillWords[DrillKind.Smash].label),
            practiceWords.trainingMenuRow,
            practiceWords.leave,
        ]);
        card().getByRole("button", { name: practiceWords.leave }).click();
        expect(shown.onLeave).toHaveBeenCalledOnce();
        cleanup();
        view({ shown: done, isLeader: false, onTraining: null, onLeave: null });
        expect(
            card().queryByRole("button", { name: practiceWords.leave }),
        ).toBeNull();
    });

    it("says the last pack's next press goes back to the first pack", () => {
        view({ shown: { ...done, drill: DrillKind.Serve } });
        expect(
            card().getByRole("button", {
                name: practiceWords.firstPackTo(
                    drillWords[DrillKind.Dig].label,
                ),
            }),
        ).toBeVisible();
    });

    it("hides the pack's strip and shows the pack's pips large on the plate, no shot under way", () => {
        view({ shown: done });
        expect(document.querySelector(".ss-practice-top")).toBeNull();
        const pips = [...part(".ss-pack-end-pips").children];
        expect(
            pips.map((pip) =>
                ["is-made", "is-missed", "is-now"].filter((mark) =>
                    pip.classList.contains(mark),
                ),
            ),
        ).toEqual([
            ["is-made"],
            ["is-made", "is-missed"],
            ["is-made"],
            ["is-made"],
        ]);
    });

    it("names no key on its rows, and says how to move and pick on one foot line, on keys and on a pad, not on touch", () => {
        view({ shown: done, onCancelSearch: vi.fn() });
        for (const press of card().getAllByRole("button"))
            expect(press.querySelector("kbd")).toBeNull();
        const foot = part(".ss-pack-end-foot");
        expect(foot).toHaveTextContent(practiceWords.move);
        expect(foot).toHaveTextContent(practiceWords.select);
        expect(
            [...foot.querySelectorAll("kbd")].map((cap) => cap.textContent),
        ).toEqual(["↑", "↓", "Enter"]);
        cleanup();
        preferred.input = InputType.Gamepad;
        view({ shown: done });
        const caps = [...part(".ss-pack-end-foot").querySelectorAll("kbd")];
        expect(caps).toHaveLength(3);
        for (const cap of caps) expect(cap).toHaveClass("ss-glyph-pad");
        cleanup();
        preferred.input = InputType.Touch;
        view({ shown: done });
        expect(document.querySelector(".ss-pack-end-foot")).toBeNull();
        expect(
            card().queryAllByText((_, node) => node?.tagName === "KBD"),
        ).toEqual([]);
    });

    it("keeps its foot out of the part that scrolls, so a short screen never hides how to move", () => {
        view({ shown: done, onCancelSearch: vi.fn() });
        const scroll = part(".ss-pack-end > .ss-card-scroll");
        expect(scroll).toContainElement(
            card().getByRole("button", { name: menuWords.cancelSearch }),
        );
        expect(scroll).toContainElement(part(".ss-pack-end-status"));
        expect(part(".ss-pack-end-foot").parentElement).toHaveClass(
            "ss-pack-end",
        );
    });

    it("gives a member no presses and no keys at its foot, and names the leader who picks", () => {
        view({
            shown: done,
            isLeader: false,
            onTraining: null,
            onLeave: null,
        });
        expect(card().queryAllByRole("button")).toEqual([]);
        expect(document.querySelector(".ss-pack-end-foot")).toBeNull();
        expect(
            card().getByText(practiceWords.leaderPicks("Ada")),
        ).toBeVisible();
    });

    it("offers Cancel search on the plate while the leader's search runs, under the refusal it answers", () => {
        const onCancelSearch = vi.fn();
        view({
            shown: done,
            onCancelSearch,
            pickNotice: practiceWords.searchFirst,
        });
        expect(part(".ss-pack-end-status")).toHaveTextContent(
            practiceWords.searchFirst,
        );
        card().getByRole("button", { name: menuWords.cancelSearch }).click();
        expect(onCancelSearch).toHaveBeenCalledOnce();
    });

    it("keeps a line for a pick's refusal, so the plate never grows, and puts it before the lobby's notice", () => {
        const shown = view({ shown: done });
        const status = part(".ss-pack-end-status");
        expect(status).toBeEmptyDOMElement();
        shown.rerender({
            shown: done,
            notice: "Search ended.",
            pickNotice: practiceWords.soloOnly,
        });
        expect(part(".ss-pack-end-status")).toBe(status);
        expect(status).toHaveTextContent(practiceWords.soloOnly);
    });
});

describe("a card's own input", () => {
    //  The game's key table on the page, so Tab is the menu's key as it
    //  is in play, and a focused control takes it as it does there.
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

    /** A done pack, its end plate showing. */
    const ended = () =>
        pack({
            shot: 0,
            made: [true, true, true, true],
            end: { firstTry: 4, length: 4 },
        });

    /** Presses and lets go of `code` on the focused control, as the
     *  browser sends it, and returns the press. */
    function press(code: string, change: KeyboardEventInit = {}) {
        const target = document.activeElement ?? document.body;
        const init = { code, key: code, bubbles: true, cancelable: true };
        const event = new KeyboardEvent("keydown", { ...init, ...change });
        target.dispatchEvent(event);
        target.dispatchEvent(new KeyboardEvent("keyup", init));
        return event;
    }

    it("goes back to the Training page from the end plate on its key", () => {
        const shown = view({
            shown: pack({
                made: [true, true, true, true],
                end: { firstTry: 4, length: 4 },
            }),
        });
        const event = press("Tab");
        expect(shown.onTraining).toHaveBeenCalledOnce();
        //  The browser's focus traversal does not run beside it.
        expect(event.defaultPrevented).toBe(true);
    });

    it("keeps Tab among the presses where the player bound the menu elsewhere", () => {
        bound.keys = ["KeyM"];
        const shown = view({ shown: ended() });
        const before = document.activeElement;
        expect(press("Tab").defaultPrevented).toBe(true);
        expect(shown.onTraining).not.toHaveBeenCalled();
        expect(document.activeElement).not.toBe(before);
        expect(part(".ss-practice-card")).toContainElement(
            document.activeElement as HTMLElement,
        );
    });

    it("names no arrow at a card's foot that the player bound to the menu's key", () => {
        bound.keys = ["ArrowDown"];
        view({
            shown: pack({
                made: [true, true, true, true],
                end: { firstTry: 4, length: 4 },
            }),
        });
        expect(
            [...part(".ss-pack-end-foot").querySelectorAll("kbd")].map(
                (cap) => cap.textContent,
            ),
        ).toEqual(["↑", "Enter"]);
    });

    it("leaves an arrow the player bound to the menu to the menu's binding", () => {
        bound.keys = ["ArrowDown"];
        view({ shown: ended() });
        const before = document.activeElement;
        expect(press("ArrowDown").defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(before);
    });

    it("walks the end plate's presses on the arrows, as the pad's d-pad does", () => {
        view({
            shown: pack({
                shot: 0,
                made: [true, true, true, true],
                end: { firstTry: 4, length: 4 },
            }),
        });
        expect(document.activeElement).toHaveTextContent(practiceWords.again);
        expect(press("ArrowDown").defaultPrevented).toBe(true);
        expect(document.activeElement).toHaveTextContent(
            practiceWords.nextPackTo(drillWords[DrillKind.Smash].label),
        );
        press("ArrowUp");
        expect(document.activeElement).toHaveTextContent(practiceWords.again);
    });

    it("starts the pack again on the end plate's reset key, held to keys the walk leaves", () => {
        const shown = view({ shown: ended() });
        expect(press("Backspace").defaultPrevented).toBe(true);
        expect(shown.onAgain).toHaveBeenCalledOnce();
        press("Backspace", { repeat: true });
        press("ArrowDown");
        expect(shown.onAgain).toHaveBeenCalledOnce();
        expect(document.activeElement).toHaveTextContent(
            practiceWords.nextPackTo(drillWords[DrillKind.Smash].label),
        );
    });

    it("leaves the reset key alone on a member's end plate", () => {
        const shown = view({ shown: ended(), isLeader: false });
        press("Backspace");
        expect(shown.onAgain).not.toHaveBeenCalled();
    });

    it("keeps no game binding but the menu's on the end plate, so the pad's d-pad walks it", () => {
        view({ shown: ended() });
        expect(inputTaken.options?.keepInputs).toEqual([
            drills.actions.lessonMenu,
        ]);
    });

    it("keeps the search's cancel key for the game while a card offers Cancel search", () => {
        const onCancelSearch = vi.fn();
        view({ shown: ended(), onCancelSearch });
        expect(inputTaken.options?.keepInputs).toEqual([
            drills.actions.lessonMenu,
            drills.actions.cancelSearch,
        ]);
    });

    it("lets a held key's repeats leave nothing", () => {
        const shown = view({ shown: ended() });
        expect(press("Tab", { repeat: true }).defaultPrevented).toBe(true);
        expect(shown.onTraining).not.toHaveBeenCalled();
    });

    it("keeps its own binding alone for the game, with the pad's focus inside the card", () => {
        view({ shown: ended() });
        expect(inputTaken.options?.root).toBe(part(".ss-practice-card"));
        expect(inputTaken.options?.keepInputs).toEqual([
            drills.actions.lessonMenu,
        ]);
    });

    it("gives the input back as it closes, so the next press reaches the game", () => {
        const opened = vi.fn();
        const stopListening = listenToAction(drills.actions.lessonMenu, {
            onPress: opened,
        });
        const shown = view({ shown: ended() });
        expect(isInputTaken()).toBe(true);
        press("Tab");
        expect(opened).not.toHaveBeenCalled();
        shown.rerender({ shown: pack() });
        expect(isInputTaken()).toBe(false);
        (document.activeElement as HTMLElement | null)?.blur();
        press("Tab");
        expect(opened).toHaveBeenCalledOnce();
        stopListening();
    });
});
