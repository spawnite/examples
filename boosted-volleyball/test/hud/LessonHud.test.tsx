// @vitest-environment jsdom
import { InputType, type TakeInputOptions } from "@spawnite/engine";
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi, onTestFinished } from "vitest";
import { LessonHudView, type LessonView } from "../../src/hud/LessonHud";
import {
    readIsBallCam,
    useCameraSettings,
} from "../../src/settings/cameraSettings";
import { HomePage } from "../../src/lobby/homePage";
import { LessonFinishView } from "../../src/hud/lesson/LessonFinish";
import { useLessonProgress } from "../../src/hud/lessonProgress";
import { driving } from "../../src/car/inputs";
import {
    LessonAction,
    LessonId,
    PracticePhase,
    RepOutcome,
    RepReason,
} from "../../src/practice/activity";
import { drills } from "../../src/practice/drills";
import {
    emptyChecklist,
    ControlItem,
} from "../../src/practice/lessonChecklist";
import {
    atStart,
    noMisses,
    type LessonSight,
} from "../../src/practice/lessonScreen";
import {
    controlNames,
    lessonWords,
    stepWords,
} from "../../src/practice/lessonWords";

//  The lesson's screen for each moment of a step: the title, then its
//  presses with their keys, at the top centre; the checklist in the left
//  column and the lesson's one menu item. An input's prompt draws as a
//  key cap that names nothing, its input kept. The HUD layer lives in the
//  canvas, so a Panel draws its children in place here.
const prompted = vi.hoisted(() => [] as unknown[]);
//  The inputs drawn with every binding, as the checklist draws them.
const promptedAll = vi.hoisted(() => [] as unknown[]);
const preferred = vi.hoisted(() => ({ isGamepad: false }));
const taken = vi.hoisted(() => [] as TakeInputOptions[]);
const listened = vi.hoisted(
    () => [] as { action: unknown; onPress?: () => void }[],
);
vi.mock("@spawnite/engine", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...actual,
        takeInput: (options: TakeInputOptions = {}) => {
            taken.push(options);
            return actual.takeInput(options);
        },
        ...(await import("@spawnite/testing/hud")).fakeHud(),
        MenuItem: ({
            label,
            onPress,
        }: {
            label: string;
            onPress: () => void;
        }) => (
            <button type="button" role="menuitem" onClick={onPress}>
                {label}
            </button>
        ),
        InputPrompt: ({
            input,
            bindings,
            separator,
        }: {
            input: { name: string };
            bindings?: string;
            separator?: unknown;
        }) => {
            prompted.push(input);
            if (bindings === "all") promptedAll.push(input);
            return (
                <kbd
                    data-input={input.name}
                    data-bindings={bindings ?? "first"}
                    data-separator={
                        typeof separator === "string" ? separator : "or"
                    }
                >
                    key
                </kbd>
            );
        },
        useAction: (
            action: unknown,
            options: { enabled?: boolean; onPress?: () => void },
        ) => {
            if (options.enabled !== false)
                listened.push({ action, onPress: options.onPress });
        },
        usePreferredInput: () =>
            preferred.isGamepad
                ? InputType.Gamepad
                : InputType.KeyboardAndMouse,
    };
});

afterEach(() => {
    cleanup();
    preferred.isGamepad = false;
    taken.length = 0;
    listened.length = 0;
    prompted.length = 0;
    promptedAll.length = 0;
    useLessonProgress.setState({
        checklist: emptyChecklist,
        misses: noMisses,
    });
});

function lesson(change: Partial<LessonView> = {}): LessonView {
    return {
        lessonId: LessonId.Flip,
        phase: PracticePhase.Running,
        attempt: 1,
        beat: 0,
        endsAtTick: null,
        repEpoch: 4,
        activityId: 2,
        outcome: RepOutcome.None,
        reason: RepReason.None,
        ...change,
    };
}

function show(
    view: LessonView,
    secondsInRep = 3,
    {
        isAssisted = true,
        sight = atStart,
    }: { isAssisted?: boolean; sight?: LessonSight } = {},
) {
    const pressed: LessonAction[] = [];
    render(
        <LessonHudView
            view={view}
            secondsInRep={secondsInRep}
            isAssisted={isAssisted}
            sight={sight}
            onPress={(action) => pressed.push(action)}
        />,
    );
    return { pressed };
}

it("keeps the player's camera choice through the next ball step", () => {
    const { isBallCam } = useCameraSettings.getState();
    onTestFinished(() => useCameraSettings.setState({ isBallCam }));
    useCameraSettings.setState({ isBallCam: false });
    show(lesson({ lessonId: LessonId.Lift }));
    expect(readIsBallCam()).toBe(false);
});

describe("the top plate", () => {
    //  The step's place stands once, at the head of the checklist on the
    //  left. The top holds the presses alone.
    it.each([0, 0.4, 2])(
        "holds one plate of presses at the top and the step's place on the left only, %s s in",
        (secondsInRep) => {
            show(lesson(), secondsInRep);
            const top = document.querySelector(".ss-lesson-top");
            expect(top?.querySelectorAll(".ss-lesson-prompt")).toHaveLength(1);
            expect(top?.textContent).toContain("to jump");
            expect(top?.textContent).not.toContain("Lesson");
            expect(top?.textContent).not.toContain(
                stepWords[LessonId.Flip].title,
            );
            expect(screen.getAllByText(lessonWords.step(3, 6))).toHaveLength(1);
            expect(
                screen
                    .getByText(lessonWords.step(3, 6))
                    .closest(".ss-lesson-checklist"),
            ).not.toBeNull();
            expect(prompted).toContain(driving.inputs.jump);
        },
    );

    it("keeps the same presses up, none lit, while the ball flies after contact", () => {
        const props = { secondsInRep: 4, isAssisted: true, onPress: vi.fn() };
        const { rerender } = render(
            <LessonHudView view={lesson({ beat: 1 })} {...props} />,
        );
        const before = document.querySelector(".ss-lesson-steps")?.textContent;
        rerender(
            <LessonHudView
                view={lesson({ beat: 1 })}
                {...props}
                sight={{ ...atStart, isBallReleased: true }}
            />,
        );
        const steps = document.querySelector(".ss-lesson-steps");
        expect(steps?.textContent).toBe(before);
        expect(steps?.classList.contains("is-spent")).toBe(true);
        expect(document.querySelector(".ss-lesson-step.is-now")).toBeNull();
        expect(screen.queryByText("Watch the ball")).toBeNull();
        expect(document.querySelector(".ss-lesson-checklist")).not.toBeNull();
    });

    //  The placed car drops onto the sand, so it reads airborne, then
    //  grounded, in the step's first second.
    it("never takes a fresh step's presses down while the placed car settles", () => {
        const props = { isAssisted: true, onPress: vi.fn() };
        const view = lesson({ lessonId: LessonId.Drive, repEpoch: 6 });
        const { rerender } = render(
            <LessonHudView
                view={view}
                secondsInRep={0}
                sight={{ ...atStart, isAirborne: true }}
                {...props}
            />,
        );
        for (const secondsInRep of [0.2, 0.4, 0.8, 1.4]) {
            expect(screen.getByText(/to drive/)).toBeTruthy();
            rerender(
                <LessonHudView
                    view={view}
                    secondsInRep={secondsInRep}
                    sight={atStart}
                    {...props}
                />,
            );
        }
        expect(screen.getByText(/to drive/)).toBeTruthy();
        expect(screen.queryByText("Learn to play")).toBeNull();
    });

    it("opens the tutorial on its first press with no dip from dark, then dips each placement after", () => {
        const props = { secondsInRep: 0, isAssisted: true, onPress: vi.fn() };
        const { rerender } = render(
            <LessonHudView
                view={lesson({ lessonId: LessonId.Drive })}
                {...props}
            />,
        );
        expect(screen.getByText(/to drive/)).toBeTruthy();
        expect(screen.queryAllByRole("menuitem")).toHaveLength(1);
        expect(document.querySelector(".ss-lesson-dip")).toBeNull();
        rerender(
            <LessonHudView
                view={lesson({ lessonId: LessonId.Boost, repEpoch: 5 })}
                {...props}
            />,
        );
        expect(document.querySelector(".ss-lesson-dip")).not.toBeNull();
        //  A new entry opens in view again.
        rerender(
            <LessonHudView
                view={lesson({
                    lessonId: LessonId.Drive,
                    activityId: 3,
                    repEpoch: 9,
                })}
                {...props}
            />,
        );
        expect(document.querySelector(".ss-lesson-dip")).toBeNull();
    });

    //  The court's HUD unmounts under the Escape menu, so closing the menu
    //  mounts the lesson again on a rep it has not placed.
    it("comes back from the menu with no dip and no title", () => {
        show(lesson({ repEpoch: 12, attempt: 1 }), 0);
        expect(document.querySelector(".ss-lesson-dip")).toBeNull();
        expect(screen.getByText(/to jump/)).toBeTruthy();
    });

    it.each([
        { isGamepad: false, isAssisted: true },
        { isGamepad: true, isAssisted: true },
        { isGamepad: false, isAssisted: false },
        { isGamepad: true, isAssisted: false },
    ])(
        "shows Smash's three presses at once and at one size: $isGamepad pad, $isAssisted assisted",
        ({ isGamepad, isAssisted }) => {
            preferred.isGamepad = isGamepad;
            show(lesson({ lessonId: LessonId.Smash }), 3, { isAssisted });
            const steps = [...document.querySelectorAll(".ss-lesson-step")];
            expect(
                steps.map((step) =>
                    [...step.querySelectorAll("kbd")].map((cap) =>
                        cap.getAttribute("data-input"),
                    ),
                ),
            ).toEqual([
                [driving.inputs.lift.name],
                [driving.inputs.boost.name],
                isAssisted
                    ? [driving.inputs.jump.name]
                    : [
                          isGamepad
                              ? driving.inputs.stickPitch.name
                              : driving.inputs.pitch.name,
                          driving.inputs.jump.name,
                      ],
            ]);
            //  Nothing the shot needs is in the smaller line.
            expect(document.querySelector(".ss-lesson-second")).toBeNull();
        },
    );

    it("lights the smash's boost as the car rises, and its press as the strike comes within reach", () => {
        const lit = () =>
            [...document.querySelectorAll(".ss-lesson-step")].map((step) =>
                step.classList.contains("is-now"),
            );
        show(lesson({ lessonId: LessonId.Smash }));
        expect(lit()).toEqual([true, false, false]);
        cleanup();
        show(lesson({ lessonId: LessonId.Smash }), 3, {
            sight: { ...atStart, isAirborne: true, height: 2 },
        });
        expect(lit()).toEqual([false, true, false]);
        cleanup();
        show(lesson({ lessonId: LessonId.Smash }), 3, {
            sight: { ...atStart, isAirborne: true, isStrikeReady: true },
        });
        expect(lit()).toEqual([false, false, true]);
    });

    it("keeps a miss's line and its key up on the next try", () => {
        useLessonProgress.setState({
            misses: {
                activityId: 2,
                lessonId: LessonId.Boost,
                count: 1,
                countedEpoch: 3,
                reason: RepReason.Crossed,
            },
        });
        show(lesson({ lessonId: LessonId.Boost, attempt: 2 }));
        const hint = document.querySelector(".ss-lesson-second");
        expect(hint?.textContent).toContain("before the gate");
        expect(hint?.querySelector("kbd")?.getAttribute("data-input")).toBe(
            driving.inputs.boost.name,
        );
    });

    it("shows a step's success with its name and result line", () => {
        show(
            lesson({
                phase: PracticePhase.Result,
                outcome: RepOutcome.Clear,
                reason: RepReason.Crossed,
            }),
        );
        expect(screen.getByText("Over the net.")).toBeTruthy();
    });

    it("takes no input while a rep runs or shows its result, so the car keeps driving", () => {
        show(lesson());
        show(lesson({ phase: PracticePhase.Result, outcome: RepOutcome.Miss }));
        expect(taken).toEqual([]);
    });
});

describe("the checklist", () => {
    it("starts Boost with only the boost row, clear even after earlier boosting", () => {
        const props = { secondsInRep: 3, isAssisted: true, onPress: vi.fn() };
        const { rerender } = render(
            <LessonHudView
                view={lesson({ lessonId: LessonId.Drive })}
                {...props}
            />,
        );
        act(() => useLessonProgress.getState().mark(ControlItem.Boost));
        rerender(
            <LessonHudView
                view={lesson({ lessonId: LessonId.Boost, repEpoch: 5 })}
                {...props}
            />,
        );
        expect(screen.getByText(lessonWords.step(2, 6))).toBeTruthy();
        expect(
            [...document.querySelectorAll(".ss-lesson-name")].map(
                (row) => row.textContent,
            ),
        ).toEqual(["Boost"]);
        expect(document.querySelector(".ss-lesson-row.is-done")).toBeNull();
    });

    it("draws every binding of each row's input, where the plate draws one", () => {
        show(lesson(), 2);
        expect(promptedAll).not.toContain(driving.inputs.boost);
        expect(promptedAll).toContain(driving.inputs.jump);
        //  The plate's jump draws its one binding: the rows add the rest.
        expect(prompted.length).toBeGreaterThan(promptedAll.length);
    });

    it.each([
        {
            device: "keys",
            isGamepad: false,
            item: ControlItem.Flip,
            parts: [
                driving.inputs.jump.name,
                "then",
                driving.inputs.pitch.name,
                "+",
                driving.inputs.jump.name,
            ],
        },
        {
            device: "a pad",
            isGamepad: true,
            item: ControlItem.Flip,
            parts: [
                driving.inputs.jump.name,
                "then",
                driving.inputs.stickPitch.name,
                "+",
                driving.inputs.jump.name,
            ],
        },
    ])(
        "draws the $item row on $device with every binding at each place, alternates joined by a slash",
        ({ isGamepad, item, parts }) => {
            preferred.isGamepad = isGamepad;
            show(lesson());
            const row = screen
                .getByText(controlNames[item])
                .closest(".ss-lesson-row");
            if (!row) throw new Error("No row.");
            const drawn = [...row.querySelectorAll("kbd, .ss-glyph-or")].map(
                (part) => part.getAttribute("data-input") ?? part.textContent,
            );
            expect(drawn).toEqual(parts);
            for (const cap of row.querySelectorAll("kbd")) {
                expect(cap.getAttribute("data-bindings")).toBe("all");
                expect(cap.getAttribute("data-separator")).toBe("/");
            }
        },
    );

    it("ticks the current row when the control is used", () => {
        show(lesson());
        act(() => useLessonProgress.getState().mark(ControlItem.Jump));
        expect(
            screen
                .getByText("Jump")
                .closest(".ss-lesson-row")
                ?.classList.contains("is-done"),
        ).toBe(true);
    });

    it("shows Reset only after a miss, and the reset retries", () => {
        show(lesson());
        expect(screen.queryByText(lessonWords.reset)).toBeNull();
        cleanup();
        //  A restart the player pressed is no miss.
        show(lesson({ attempt: 2 }));
        expect(screen.queryByText(lessonWords.reset)).toBeNull();
        cleanup();
        const { pressed } = show(
            lesson({ phase: PracticePhase.Result, outcome: RepOutcome.Miss }),
        );
        expect(screen.getByText(lessonWords.reset)).toBeTruthy();
        [...listened]
            .reverse()
            .find(({ action }) => action === drills.actions.resetDrill)
            ?.onPress?.();
        expect(pressed).toEqual([LessonAction.Retry]);
    });

    it("offers a working skip after four misses", () => {
        useLessonProgress.setState({
            misses: {
                activityId: 2,
                lessonId: LessonId.Flip,
                count: 4,
                countedEpoch: 3,
                reason: RepReason.None,
            },
        });
        const { pressed } = show(lesson());
        expect(screen.getByText("Skip step")).toBeTruthy();
        listened
            .find(({ action }) => action === drills.actions.nextDrill)
            ?.onPress?.();
        expect(pressed).toEqual([LessonAction.Skip]);
    });
});

it("leaves the tutorial directly from the only lesson menu item", () => {
    const { pressed } = show(lesson());
    const leave = screen.getByRole("menuitem");
    expect(leave.textContent).toBe("Leave lesson");
    fireEvent.click(leave);
    expect(pressed).toEqual([LessonAction.Exit]);
});

it("offers a bot match first, then Practice and Home, until the player chooses", () => {
    const onPlay = vi.fn(),
        onLeave = vi.fn();
    render(
        <LessonFinishView
            isSolo
            isStarting={false}
            refusal={null}
            onPlay={onPlay}
            onLeave={onLeave}
        />,
    );
    expect(screen.getByText("You're ready to play!")).toBeTruthy();
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
        "Play a match against bots",
        "Practice",
        "Home",
    ]);
    for (const button of buttons) fireEvent.click(button);
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(onLeave.mock.calls).toEqual([[HomePage.Training], [HomePage.Modes]]);
});

it.each([true, false])(
    "keeps the first action when the lesson ends under a still pointer (solo %s)",
    (isSolo) => {
        render(
            <LessonFinishView
                isSolo={isSolo}
                isStarting={false}
                refusal={null}
                onPlay={vi.fn()}
                onLeave={vi.fn()}
            />,
        );
        const first = screen.getByRole("button", {
            name: isSolo ? lessonWords.play : lessonWords.practice,
        });
        const home = screen.getByRole("button", { name: lessonWords.home });
        expect(document.activeElement).toBe(first);
        fireEvent.pointerOver(home, { pointerType: "mouse", clientX: 320 });
        expect(document.activeElement).toBe(first);
        fireEvent.pointerMove(home, { pointerType: "touch", clientX: 321 });
        expect(document.activeElement).toBe(first);
        fireEvent.pointerMove(home, { pointerType: "mouse", clientX: 321 });
        expect(document.activeElement).toBe(home);
    },
);

it.each([
    {
        lessonId: LessonId.Drive,
        phase: PracticePhase.Result,
        outcome: RepOutcome.Clear,
        beat: 3,
    },
    {
        lessonId: LessonId.Set,
        phase: PracticePhase.Running,
        outcome: RepOutcome.None,
        beat: 1,
    },
])("puts the controls away after the last input on $lessonId", (state) => {
    show(lesson(state));
    expect(screen.queryByText(lessonWords.controls)).toBeNull();
});
