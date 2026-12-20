// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    CircuitList,
    CourseClockPlate,
    CourseHints,
    CourseResultPlates,
    readCourseSegments,
    SegmentState,
    type CircuitRow,
} from "../../../src/hud/course/CoursePlates";
import { CourseHudView } from "../../../src/hud/course/CourseHudView";
import { CourseId } from "../../../src/practice/activity";
import { drills } from "../../../src/practice/drills";

//  The course HUD's plates from their states: the clock with one segment
//  for each ring and one for the landing, and the restart on the hint
//  plate. The engine's prompt draws as a cap that names its input.
vi.mock("@spawnite/engine", async (importOriginal) => {
    const actual = await importOriginal<typeof import("@spawnite/engine")>();
    return {
        ...actual,
        InputPrompt: ({ input }: { input: { name: string } }) => (
            <kbd>{input.name}</kbd>
        ),
        //  The engine's Escape and Start menu row, drawn where it mounts
        //  with where it asks to stand.
        MenuItem: ({
            label,
            placement,
            order,
            onPress,
        }: {
            label: string;
            placement?: string;
            order?: number;
            onPress: () => void;
        }) => (
            <button
                type="button"
                role="menuitem"
                data-placement={placement ?? "bottom"}
                data-order={order ?? ""}
                onClick={onPress}
            >
                {label}
            </button>
        ),
        takeInput: () => () => undefined,
        useFreeCursor: () => undefined,
    };
});

afterEach(cleanup);

const { Done, Now, Next } = SegmentState;

describe("readCourseSegments", () => {
    it.each([
        { passed: 0, rings: 3, states: [Now, Next, Next, Next] },
        { passed: 2, rings: 3, states: [Done, Done, Now, Next] },
        { passed: 3, rings: 3, states: [Done, Done, Done, Now] },
        { passed: 1, rings: 4, states: [Done, Now, Next, Next, Next] },
        { passed: 0, rings: 0, states: [Now] },
    ])(
        "lights $passed of $rings rings passed as $states",
        ({ passed, rings, states }) => {
            expect(readCourseSegments(passed, rings)).toEqual(states);
        },
    );

    it("never lights past the landing", () => {
        expect(readCourseSegments(5, 3)).toEqual([Done, Done, Done, Now]);
    });
});

describe("CourseClockPlate", () => {
    it("sets the hundredths apart from the seconds, with a segment for each state", () => {
        const { container } = render(
            <CourseClockPlate
                time="1:13.62"
                segments={[Done, Now, Next]}
                label="Ring 2 of 2"
            />,
        );
        expect(
            container.querySelector(".ss-course-clock-whole")?.textContent,
        ).toBe("1:13");
        expect(
            container.querySelector(".ss-course-clock-part")?.textContent,
        ).toBe(".62");
        const segments = [
            ...container.querySelectorAll(".ss-course-segment"),
        ].map((each) =>
            ["is-done", "is-now"].filter((name) =>
                each.classList.contains(name),
            ),
        );
        expect(segments).toEqual([["is-done"], ["is-now"], []]);
        expect(
            container.querySelector(".ss-course-segments")?.textContent,
        ).toBe("Ring 2 of 2");
    });

    it("draws the landing's segment in its own finish shape, last", () => {
        const { container } = render(
            <CourseClockPlate
                time="0.00"
                segments={readCourseSegments(0, 3)}
                label="Ring 1 of 3"
            />,
        );
        const landing = [
            ...container.querySelectorAll(".ss-course-segment"),
        ].map((each) => each.classList.contains("is-landing"));
        expect(landing).toEqual([false, false, false, true]);
    });

    it("reads the landing out once every ring is passed", () => {
        const { container } = render(
            <CourseClockPlate
                time="9.40"
                segments={readCourseSegments(3, 3)}
                label="Land on the deck"
            />,
        );
        expect(
            container.querySelector(".ss-course-segments")?.textContent,
        ).toBe("Land on the deck");
    });
});

describe("a long circuit's ring count", () => {
    it("shows the ring to take as a count past ten rings, in place of the segments", () => {
        const { container } = render(
            <CourseClockPlate
                time="20.00"
                segments={readCourseSegments(3, 19)}
                label="Ring 4 of 19"
            />,
        );
        expect(container.querySelectorAll(".ss-course-segment").length).toBe(0);
        expect(container.querySelector(".ss-course-count")?.textContent).toBe(
            "4 / 19",
        );
    });

    it("says to land once every ring of a long circuit is passed", () => {
        const { container } = render(
            <CourseClockPlate
                time="99.00"
                segments={readCourseSegments(19, 19)}
                label="Land on the deck"
            />,
        );
        expect(container.querySelector(".ss-course-count")?.textContent).toBe(
            "Land",
        );
    });

    it("keeps the segments up to ten rings", () => {
        const { container } = render(
            <CourseClockPlate
                time="9.00"
                segments={readCourseSegments(3, 10)}
                label="Ring 4 of 10"
            />,
        );
        expect(container.querySelectorAll(".ss-course-segment").length).toBe(
            11,
        );
        expect(container.querySelector(".ss-course-count")).toBeNull();
    });
});

describe("CourseHints", () => {
    it("shows the restart's key and its word, and never a count, which reads as tries left", () => {
        const plate = render(<CourseHints />);
        expect(
            plate.container.querySelector(".ss-hints kbd")?.textContent,
        ).toBe(drills.actions.resetDrill.name);
        expect(plate.container.textContent).toContain("Retry");
        expect(plate.container.textContent).not.toMatch(/retries|\d/);
    });

    it("names the circuit above the restart only while the clock waits", () => {
        const waiting = render(
            <CourseHints
                waiting={{ title: "1. First flight", hint: "Land." }}
            />,
        );
        expect(
            waiting.container.querySelector(".ss-hints .ss-course-waiting")
                ?.textContent,
        ).toContain("1. First flight");
        //  The name is the card's heading, which a screen reader's heading
        //  keys reach, set larger than its line.
        const title = waiting.getByRole("heading", { name: "1. First flight" });
        expect(title.classList.contains("ss-course-waiting-title")).toBe(true);
        cleanup();
        const running = render(<CourseHints />);
        expect(
            running.container.querySelector(".ss-course-waiting"),
        ).toBeNull();
        expect(running.queryByRole("heading")).toBeNull();
    });
});

describe("CourseResultPlates", () => {
    it("shows the time, a new best and the run's stars on the kit's plates, with nothing to press", () => {
        const { container, getByLabelText } = render(
            <CourseResultPlates
                courseId={CourseId.BaySteps}
                time="6.04"
                ringCount={3}
                stars={3}
                best="6.04"
                isNewBest
            />,
        );
        expect(
            container.querySelector(".ss-course-clock-whole")?.textContent,
        ).toBe("6");
        expect(container.querySelector(".ss-slab.is-mint")?.textContent).toBe(
            "New best",
        );
        expect(getByLabelText("3 of 3 stars")).toBeTruthy();
        expect(container.querySelector(".ss-course-stage")?.textContent).toBe(
            "Circuit 2 of 6",
        );
        //  Every segment lit, the landing's too: the circuit is clear.
        expect(container.querySelectorAll(".ss-course-segment").length).toBe(4);
        expect(
            [...container.querySelectorAll(".ss-course-segment")].every(
                (each) => each.classList.contains("is-done"),
            ),
        ).toBe(true);
        expect(container.querySelector("button")).toBeNull();
        expect(container.textContent).not.toMatch(/retr|under/i);
    });

    it("says a clear without a new best, the saved best beside it", () => {
        const { container } = render(
            <CourseResultPlates
                courseId={CourseId.BaySteps}
                time="9.10"
                ringCount={3}
                stars={1}
                best="6.00"
                isNewBest={false}
            />,
        );
        expect(container.querySelector(".ss-slab.is-mint")?.textContent).toBe(
            "Clear",
        );
        expect(container.querySelector(".ss-course-best")?.textContent).toBe(
            "Best 6.00",
        );
    });

    it("shows no saved best beside a new best, which is the run's own time", () => {
        const { container } = render(
            <CourseResultPlates
                courseId={CourseId.BaySteps}
                time="5.10"
                ringCount={3}
                stars={2}
                best="5.10"
                isNewBest
            />,
        );
        expect(container.querySelector(".ss-course-best")).toBeNull();
    });

    it("names the next star's time beside a run that missed it", () => {
        const { container } = render(
            <CourseResultPlates
                courseId={CourseId.BaySteps}
                time="31.70"
                ringCount={6}
                stars={2}
                nextStar={{ stars: 3, time: "31.60" }}
                best={null}
                isNewBest
            />,
        );
        expect(
            container.querySelector(".ss-course-next-star")?.textContent,
        ).toBe("3 stars under 31.60");
    });

    it("counts a long circuit's rings on its result", () => {
        const { container } = render(
            <CourseResultPlates
                courseId={CourseId.BayGrandLap}
                time="1:47.16"
                ringCount={19}
                stars={2}
                best={null}
                isNewBest
            />,
        );
        expect(container.querySelector(".ss-course-stage")?.textContent).toBe(
            "Circuit 6 of 6 · Course complete",
        );
        expect(container.querySelector(".ss-course-count")?.textContent).toBe(
            "19 / 19",
        );
    });

    it("shows no stars with the stars switched off", () => {
        const { container } = render(
            <CourseResultPlates
                courseId={CourseId.BaySteps}
                time="9.10"
                ringCount={3}
                stars={null}
                best={null}
                isNewBest
            />,
        );
        expect(container.querySelector(".ss-course-stars")).toBeNull();
        expect(container.textContent).not.toMatch(/[★☆]/);
    });
});

const circuits: CircuitRow[] = [
    {
        id: CourseId.BayFirstFlight,
        label: "1. First flight",
        best: "4.51",
        stars: 3,
        note: null,
        isOffered: true,
        isCurrent: true,
    },
    {
        id: CourseId.BaySteps,
        label: "2. Steps",
        best: null,
        stars: 0,
        note: null,
        isOffered: true,
        isCurrent: false,
    },
    {
        id: CourseId.BayLongReach,
        label: "3. Long reach",
        best: null,
        stars: 0,
        note: "Locked",
        isOffered: false,
        isCurrent: false,
    },
];

describe("CircuitList", () => {
    it("lists the circuits as the kit's rows, a locked one shut, and picks one", () => {
        const picked: CourseId[] = [];
        const onClose = vi.fn();
        const list = render(
            <CircuitList
                circuits={circuits}
                notice={null}
                onPick={(id) => picked.push(id)}
                onClose={onClose}
            />,
        );
        const rows = [
            ...list.container.querySelectorAll<HTMLButtonElement>(
                "button.ss-course-row",
            ),
        ];
        expect(rows.map((row) => row.textContent)).toEqual([
            "1. First flight4.51★ ★ ★",
            "2. Steps☆ ☆ ☆",
            "3. Long reachLocked",
        ]);
        expect(rows.map((row) => row.disabled)).toEqual([false, false, true]);
        expect(rows.map((row) => row.getAttribute("aria-pressed"))).toEqual([
            "true",
            null,
            null,
        ]);
        //  On the kit's plate in the left column, never a rounded card.
        expect(list.container.querySelector(".ss-plate.ss-notch")).toBeTruthy();
        expect(list.container.querySelector(".ss-course-card")).toBeNull();
        fireEvent.click(rows[1]);
        expect(picked).toEqual([CourseId.BaySteps]);
        fireEvent.click(list.getByRole("button", { name: /Back/ }));
        expect(onClose).toHaveBeenCalledOnce();
    });

    it("marks a clear with a tick in place of stars with the stars switched off", () => {
        const list = render(
            <CircuitList
                circuits={circuits.map((circuit) => ({
                    ...circuit,
                    stars: null,
                }))}
                notice={null}
                onPick={vi.fn()}
                onClose={vi.fn()}
            />,
        );
        expect(
            [
                ...list.container.querySelectorAll<HTMLButtonElement>(
                    "button.ss-course-row",
                ),
            ].map((row) => row.textContent),
        ).toEqual(["1. First flight4.51✓", "2. Steps", "3. Long reachLocked"]);
    });

    it("walks its rows with Up and Down, past a shut one, to Back and round", () => {
        const list = render(
            <CircuitList
                circuits={circuits}
                notice={null}
                onPick={vi.fn()}
                onClose={vi.fn()}
            />,
        );
        const focused = () => document.activeElement?.textContent ?? "";
        //  The circuit under way takes the focus.
        expect(focused()).toMatch(/^1\. First flight/);
        const press = (key: string) =>
            fireEvent.keyDown(document.activeElement ?? document.body, {
                key,
            });
        press("ArrowDown");
        expect(focused()).toMatch(/^2\. Steps/);
        press("ArrowDown");
        expect(focused()).toBe("Back");
        press("ArrowDown");
        expect(focused()).toMatch(/^1\. First flight/);
        press("ArrowUp");
        expect(focused()).toBe("Back");
        list.unmount();
    });
});

describe("CourseHudView", () => {
    it("keeps no rows in the Escape menu for the list a refused pick opened from free play", () => {
        const view = render(
            <CourseHudView
                top={null}
                waiting={undefined}
                isPicking
                hasMenuRows={false}
                circuits={circuits}
                notice="That circuit did not start."
                onExit={vi.fn()}
                onOpenCircuits={vi.fn()}
                onCloseCircuits={vi.fn()}
                onPick={vi.fn()}
            />,
        );
        expect(view.queryAllByRole("menuitem")).toEqual([]);
        expect(view.container.querySelectorAll(".ss-course-row").length).toBe(
            3,
        );
    });

    it.each([false, true])(
        "keeps Leave course first and Circuits in the Escape menu, over Settings, with the list open: %s",
        (isPicking) => {
            const exits = vi.fn();
            const view = render(
                <CourseHudView
                    top={<div className="ss-course-top" />}
                    waiting={undefined}
                    isPicking={isPicking}
                    hasMenuRows
                    circuits={circuits}
                    notice={null}
                    onExit={exits}
                    onOpenCircuits={vi.fn()}
                    onCloseCircuits={vi.fn()}
                    onPick={vi.fn()}
                />,
            );
            const rows = view.getAllByRole("menuitem");
            expect(
                rows.map((row) => [
                    row.textContent,
                    row.dataset.placement,
                    row.dataset.order,
                ]),
            ).toEqual([
                ["Leave course", "top", "0"],
                ["Circuits", "top", "1"],
            ]);
            fireEvent.click(rows[0]);
            expect(exits).toHaveBeenCalledOnce();
            //  The list stands in the hint plate's place while it is open.
            expect(
                view.container.querySelectorAll(".ss-course-row").length,
            ).toBe(isPicking ? 3 : 0);
            expect(
                view.container.querySelector(".ss-hints .ss-hint kbd") !== null,
            ).toBe(!isPicking);
        },
    );
});
