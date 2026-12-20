import { create } from "zustand";
import {
    emptyChecklist,
    markDone,
    sampleChecklist,
    type CarSample,
    type ChecklistState,
    type ControlItem,
} from "../practice/lessonChecklist";
import {
    countMisses,
    noMisses,
    type MissCount,
    type MissedRep,
} from "../practice/lessonScreen";

// The page remembers this step's inputs across retries. Only the room judges the result.
interface LessonProgressState {
    checklist: ChecklistState;
    /** The misses of the step under way, which Reset and the pointer to
     *  Skip read. */
    misses: MissCount;
    sample: (sample: CarSample) => void;
    mark: (item: ControlItem) => void;
    /** Counts `rep`'s miss, once. */
    noteRep: (rep: MissedRep) => void;
}

export const useLessonProgress = create<LessonProgressState>((set, get) => ({
    checklist: emptyChecklist,
    misses: noMisses,
    sample: (sample) => {
        const { checklist } = get();
        const next = sampleChecklist(checklist, sample);
        if (next !== checklist) set({ checklist: next });
    },
    mark: (item) => {
        const { checklist } = get();
        const next = markDone(checklist, item);
        if (next !== checklist) set({ checklist: next });
    },
    noteRep: (rep) => {
        const { misses } = get();
        const next = countMisses(misses, rep);
        if (
            next.activityId !== misses.activityId ||
            next.lessonId !== misses.lessonId
        )
            set({ misses: next, checklist: emptyChecklist });
        else if (next !== misses) set({ misses: next });
    },
}));
