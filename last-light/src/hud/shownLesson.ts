import { create } from "zustand";
import type { Lesson } from "./lessons";

/** The lesson on screen now, or null: the lesson line draws its own, and
 *  the quick item's card the heal's. */
export const useShownLesson = create(() => ({
    lesson: null as Lesson | null,
}));
