// @vitest-environment jsdom
import { Activity } from "react";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CourseCue, type CourseSound } from "../../src/sound/courseCues";
import { CourseSounds } from "../../src/sound/CourseSounds";

/** The circuit the view reads, and what it played. */
const page = vi.hoisted(() => ({
    moment: { courseId: "loop", repEpoch: 1, gateIndex: 0, isFinished: false },
    played: [] as CourseSound[],
}));
vi.mock("@spawnite/engine", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@spawnite/engine")>()),
    useWorldRead: () => page.moment,
}));
vi.mock("../../src/sound/courtSounds", () => ({
    courseCueGap: 0.09,
    playCourseCue: (cue: CourseSound) => page.played.push(cue),
}));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("plays the rings that wait after its effects ran again, as an edit runs them", () => {
    const draw = (mode: "visible" | "hidden") => (
        <Activity mode={mode}>
            <CourseSounds />
        </Activity>
    );
    const view = render(draw("visible"));
    page.moment = { ...page.moment, gateIndex: 3 };
    view.rerender(draw("visible"));
    expect(page.played).toHaveLength(1);
    //  Activity cleans up each effect and runs it again, its state kept.
    view.rerender(draw("hidden"));
    view.rerender(draw("visible"));
    act(() => {
        vi.advanceTimersByTime(1000);
    });
    expect(page.played).toEqual(
        [0, 1, 2].map((ringIndex) => ({ cue: CourseCue.Ring, ringIndex })),
    );
    view.unmount();
});
