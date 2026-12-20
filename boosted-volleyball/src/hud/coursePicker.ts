import { useEffect, useRef } from "react";
import { create } from "zustand";

//  Whether the flight course's circuit picker is open, why it opened
//  again when the room refused a pick, and whether a pick waits: the page's own state, which the
//  room never sees.

interface CoursePickerState {
    isOpen: boolean;
    /** Why the last pick did not start, shown at the picker's top. */
    notice: string | null;
    /** Whether a start the page sent waits for the room's answer, so a
     *  second press sends none. */
    isStarting: boolean;
    setStarting: (isStarting: boolean) => void;
    open: () => void;
    /** Opens the picker again with why a pick did not start. */
    reopen: (notice: string) => void;
    close: () => void;
}

export const useCoursePicker = create<CoursePickerState>((set) => ({
    isOpen: false,
    notice: null,
    isStarting: false,
    setStarting: (isStarting) => set({ isStarting }),
    open: () => set({ isOpen: true, notice: null }),
    reopen: (notice) => set({ isOpen: true, notice }),
    close: () => set({ isOpen: false, notice: null }),
}));

/** Closes the picker when the course it was opened on ends, by Leave
 *  course, a match or a rebuild, or when the screen goes with it, as the
 *  lobby's menu ends a course and hides the HUD on one tick, so its list
 *  takes no input on the court. A list a refused pick opened from free
 *  play stays while its screen does. */
export function useClosePickerOffCourse(isOnCourse: boolean) {
    const wasOnCourse = useRef(isOnCourse);
    useEffect(() => {
        if (wasOnCourse.current && !isOnCourse)
            useCoursePicker.getState().close();
        wasOnCourse.current = isOnCourse;
    }, [isOnCourse]);
    useEffect(
        () => () => {
            if (wasOnCourse.current) useCoursePicker.getState().close();
        },
        [],
    );
}
