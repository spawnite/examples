import type { ActionHint } from "./ActionHints";
import type {
    StarterGoal,
    StarterObjective,
    StarterPart,
    StarterSection,
    StarterStep,
    StepTip,
} from "./objectiveParts";
import type { StepCount, StepIcon, StepLine } from "./StepTracker";
import type { StepPlace } from "./stepPlace";

//  The tracker's group: the leading card's sections shown together, the
//  one to do now with its line of help. Apart from the chain's data and
//  from its view, so another look can draw the same group.

/** Where a section stands. */
export enum SectionState {
    Done = "done",
    /** The section to do now: the first with a step not done. */
    Now = "now",
    Ahead = "ahead",
}

/** One check line of a section of several steps. */
export interface TrackerCheck {
    key: string;
    label: string;
    /** An item id or `thingPictures` key resolved by `readItemIcon`. */
    item?: string;
    icon?: StepIcon;
    count?: StepCount;
    isComplete: boolean;
}

/** One section as the tracker draws it. */
export interface TrackerSection {
    key: string;
    title: string;
    state: SectionState;
    /** The leading step's stable key while this section is active, so a
     *  ticking text change on the same step never remounts its help line. */
    stepKey?: string;
    /** An item id or `thingPictures` key resolved by `readItemIcon` for a
     *  single-step section, if any. */
    item?: string;
    /** Flat glyph fallback for `item` while its picture loads. */
    itemFlatIcon?: StepIcon;
    /** A section of one step's count, beside its title. */
    count?: StepCount;
    /** The check lines of a section of several steps, none for one. */
    checks: readonly TrackerCheck[];
    /** The section to do now's line of help, from its first step not
     *  done, with the key the line names. */
    line?: StepLine;
    input?: ActionHint["input"];
    /** The quieter line under the help, from the same step. */
    tip?: StepTip;
    icon?: StepIcon;
    place?: StepPlace;
}

/** The leading card's sections, drawn together. */
export interface TrackerGroup {
    key: string;
    /** What a screen reader names the group. */
    title: string;
    /** The card's goal or active part's heading, drawn over its sections,
     *  where it has one. */
    goal?: StarterGoal;
    sections: readonly TrackerSection[];
}

/** The active part of a multi-part `objective`: the first part whose
 *  sections still hold an incomplete step, or null when the objective is
 *  not split into parts. */
export function findActivePart(
    objective: StarterObjective,
    byKey: ReadonlyMap<string, StarterStep>,
): StarterPart | null {
    if (!objective.parts || objective.parts.length === 0) return null;
    for (const part of objective.parts) {
        const hasPending = part.sections.some((section) =>
            section.steps.some((key) => {
                const step = byKey.get(key);
                return step !== undefined && !step.isComplete;
            }),
        );
        if (hasPending) return part;
    }
    return objective.parts[objective.parts.length - 1];
}

/** `objective`'s sections, its own or one a step, a step that leads the
 *  next in that step's section, and one with none after it in its own. */
export function listSections(
    objective: StarterObjective,
): readonly StarterSection[] {
    if (objective.parts && objective.parts.length > 0)
        return objective.parts.flatMap((part) => part.sections);
    if (objective.sections) return objective.sections;
    const sections: StarterSection[] = [];
    let leads: StarterStep[] = [];
    for (const step of objective.steps) {
        if (step.isLead) {
            leads.push(step);
            continue;
        }
        sections.push({
            key: step.key,
            title: step.label,
            steps: [...leads.map(({ key }) => key), step.key],
        });
        leads = [];
    }
    for (const lead of leads)
        sections.push({ key: lead.key, title: lead.label, steps: [lead.key] });
    return sections;
}

/** `step`'s count where it says how far the step stands: none for a step
 *  done another way short of its target, such as by the group's level. */
const readShownCount = (step: StarterStep) =>
    step.progress &&
    !(step.isComplete && step.progress.count < step.progress.target)
        ? step.progress
        : undefined;

/** The group the tracker draws of `objectives`: the first card with a
 *  step not done, as sections, or null where every card is done or the
 *  section to do now is the night's, which the night's own display
 *  carries. */
export function readTrackerGroup(
    objectives: readonly StarterObjective[],
): TrackerGroup | null {
    const objective = objectives.find((each) =>
        each.steps.some((step) => !step.isComplete),
    );
    if (!objective) return null;
    const byKey = new Map(objective.steps.map((step) => [step.key, step]));
    const activePart = findActivePart(objective, byKey);
    const shownSections = activePart
        ? activePart.sections
        : listSections(objective);
    let hasNow = false;
    const sections: TrackerSection[] = [];
    for (const section of shownSections) {
        const steps = section.steps.flatMap((key) => byKey.get(key) ?? []);
        const leading = steps.find((step) => !step.isComplete);
        const isNow = !hasNow && leading !== undefined;
        if (isNow) {
            hasNow = true;
            if (section.isNight) return null;
        }
        if (section.isNight) continue;
        const state = isNow
            ? SectionState.Now
            : leading === undefined
              ? SectionState.Done
              : SectionState.Ahead;
        //  A step that leads another draws no line of its own, unless
        //  the section is its own.
        const drawn = steps.filter(
            (step) => !step.isLead || step.key === section.key,
        );
        const only = drawn.length === 1 ? drawn[0] : undefined;
        //  A leading step with a count of its own, such as the wood a
        //  chest or a shelter takes, shows it beside the section's title
        //  while it leads; one with none, such as a pick to make, leaves
        //  the section's own, and a section of several steps none.
        const leadCount =
            leading?.isLead && isNow ? readShownCount(leading) : undefined;
        const onlyCount = only ? leadCount || readShownCount(only) : leadCount;
        sections.push({
            key: section.key,
            title: section.title,
            state,
            ...(only?.item && {
                item: only.item,
                ...(only.icon && { itemFlatIcon: only.icon }),
            }),
            ...(onlyCount && { count: onlyCount }),
            checks: only
                ? []
                : drawn.map((step) => {
                      const count = readShownCount(step);
                      return {
                          key: step.key,
                          label: step.label,
                          ...(step.item && { item: step.item }),
                          ...(step.icon && { icon: step.icon }),
                          ...(count && { count }),
                          isComplete: step.isComplete,
                      };
                  }),
            ...(isNow &&
                leading && {
                    stepKey: leading.key,
                    //  A key with no line of its own still shows.
                    line:
                        leading.line ?? (leading.input && { before: "Press " }),
                    input: leading.input,
                    ...(leading.tip && { tip: leading.tip }),
                    icon: leading.icon,
                    place: leading.place,
                }),
        });
    }
    const goal: StarterGoal | undefined = activePart
        ? {
              title: activePart.title,
              ...(activePart.line !== undefined && { line: activePart.line }),
          }
        : objective.goal;
    return {
        key: objective.key,
        title: objective.title,
        ...(goal && { goal }),
        sections,
    };
}
