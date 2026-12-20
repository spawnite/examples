// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
    useCoursePicker,
    useClosePickerOffCourse,
} from "../../src/hud/coursePicker";

//  The circuit picker belongs to the course: leaving it, by Leave course,
//  a match or a rebuild that ends it, closes the list, so it takes no
//  input on the court. A refused pick from free play keeps its list.

afterEach(() => {
    cleanup();
    act(() => useCoursePicker.getState().close());
});

describe("useClosePickerOffCourse", () => {
    it("closes the list the course had open when the course ends", () => {
        const view = renderHook(
            ({ isOnCourse }) => useClosePickerOffCourse(isOnCourse),
            { initialProps: { isOnCourse: true } },
        );
        act(() => useCoursePicker.getState().open());
        view.rerender({ isOnCourse: false });
        expect(useCoursePicker.getState().isOpen).toBe(false);
    });

    it("keeps the list a refused pick opened from free play", () => {
        const view = renderHook(
            ({ isOnCourse }) => useClosePickerOffCourse(isOnCourse),
            { initialProps: { isOnCourse: false } },
        );
        act(() =>
            useCoursePicker.getState().reopen("That circuit did not start."),
        );
        view.rerender({ isOnCourse: false });
        expect(useCoursePicker.getState()).toMatchObject({
            isOpen: true,
            notice: "That circuit did not start.",
        });
    });

    it("closes the list the course had open when the screen goes with it", () => {
        //  The lobby's menu ends the course and hides the HUD on one tick.
        const view = renderHook(() => useClosePickerOffCourse(true));
        act(() => useCoursePicker.getState().open());
        view.unmount();
        expect(useCoursePicker.getState().isOpen).toBe(false);
    });

    it("keeps the list open from one circuit to the next", () => {
        const view = renderHook(
            ({ isOnCourse }) => useClosePickerOffCourse(isOnCourse),
            { initialProps: { isOnCourse: true } },
        );
        act(() => useCoursePicker.getState().open());
        view.rerender({ isOnCourse: true });
        expect(useCoursePicker.getState().isOpen).toBe(true);
    });
});
