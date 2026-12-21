import type { ActionHint } from "./ActionHints";
import type { StepCount, StepIcon, StepLine } from "./StepTracker";
import type { MapPoint } from "../map/mapMarks";
import type { StepPlace } from "./stepPlace";
import type { BenchItem } from "../lantern/bench";
import type { HomePiece } from "../home/pieces";

/** A starter step, with the action whose key does it where a key does,
 *  so the step's line shows the key a rebind gives, the place it names
 *  where it names one, and where a site place stands. */
export interface StarterStep {
    /** Stays the same while the step's words or count change, and is
     *  unique among its card's steps. */
    key: string;
    /** What to do, the verb first, at most five words, such as "Make the
     *  rifle": an item reads by its own name. */
    label: string;
    /** How to do it, with the step's key drawn inside the words. */
    line?: StepLine;
    /** A quieter line under it that is no part of the step, such as where
     *  to look before doing it, with the key it names. */
    tip?: StepTip;
    /** An item id or a `thingPictures` key, which `readItemIcon` resolves
     *  to the Tab picture the tracker draws beside the step's label. */
    item?: string;
    icon?: StepIcon;
    /** How far the step stands, such as 8 of 24 wood. */
    progress?: StepCount;
    /** Whether it is done: a count can stand below its target on a step
     *  done another way. */
    isComplete: boolean;
    /** Whether it leads the step after it, such as a pick made before the
     *  sulfur it mines: the tracker draws the two as that step's section,
     *  with this one's line while it is not done. */
    isLead?: boolean;
    input?: ActionHint["input"];
    /** What the bench's hint at the lantern says while this step leads,
     *  for a step made at the bench, such as "Make the rifle". */
    benchHint?: string;
    /** The recipe a step made at the bench asks for, which the crafting
     *  list opens on while the step leads. */
    benchItem?: BenchItem;
    /** The piece the HUD walks the player to while the step leads, lighting
     *  each press on the way to it in hand. */
    guidedPiece?: HomePiece;
    place?: StepPlace;
    /** Where a camp's or a fort's place stands, in metres: its site's
     *  middle, which the step chose. */
    at?: MapPoint;
}

/** A step's quieter line and the key drawn inside it, where it names one. */
export interface StepTip {
    line: StepLine;
    input?: ActionHint["input"];
}

/** A line under a card's steps that is no step: no check mark, never
 *  leading, with the key it names drawn inside its words. */
export interface StarterNote {
    line: StepLine;
    input?: ActionHint["input"];
}

/** A run of a card's steps the tracker draws as one section, ticked
 *  when every step in it is done. */
export interface StarterSection {
    key: string;
    title: string;
    /** Its steps' keys, in order. */
    steps: readonly string[];
    /** Whether the night's own display carries it, so the tracker draws
     *  nothing while it leads. */
    isNight?: boolean;
}

/** One part of a multi-part card, shown on its own under its name so a
 *  player never reads a long list at once. Kept as data so swapping a
 *  part is a data change. */
export interface StarterPart {
    key: string;
    /** The part's name drawn over its sections, such as "Better rounds". */
    title: string;
    /** Optional short line under the part's name. */
    line?: string;
    /** The sections in this part, in order. */
    sections: readonly StarterSection[];
}

/** A starter objective, its steps done in order, which the tracker draws
 *  as a small group of sections shown together. */
export interface StarterObjective {
    key: string;
    /** What a screen reader names its group, such as "First night". */
    title: string;
    steps: readonly StarterStep[];
    /** Its sections, in order; each step a section of its own where left
     *  out. */
    sections?: readonly StarterSection[];
    /** Its parts, shown one at a time under the part's name where set. */
    parts?: readonly StarterPart[];
    note?: StarterNote;
    /** What the card works toward, over its sections, and what it gives. */
    goal?: StarterGoal;
}

/** A card's goal or active part's heading: its title, such as "Better
 *  rounds", and an optional short line under it. */
export interface StarterGoal {
    title: string;
    line?: string;
}

/** One part's data specification, naming its section keys in order. */
export interface StarterPartSpec {
    key: string;
    title: string;
    line?: string;
    sectionKeys: readonly string[];
}

/** Selects the sections named by `specs` and the steps those sections use
 *  from `sectionCatalog` and `stepCatalog`, then validates and orders them
 *  through `buildObjectiveParts`. */
export function selectObjectiveParts(
    specs: readonly StarterPartSpec[],
    sectionCatalog: readonly StarterSection[],
    stepCatalog: readonly StarterStep[],
): { parts: readonly StarterPart[]; steps: readonly StarterStep[] } {
    const wantedSections = new Set(specs.flatMap((spec) => spec.sectionKeys));
    const sections = sectionCatalog.filter((section) =>
        wantedSections.has(section.key),
    );
    const wantedSteps = new Set(sections.flatMap((section) => section.steps));
    const steps = stepCatalog.filter((step) => wantedSteps.has(step.key));
    return buildObjectiveParts(specs, sections, steps);
}

/** Resolves `specs` into `parts` and the canonical ordered `steps` list so
 *  the tracker, `findCurrentStep` and map guidance share one membership and
 *  order. Throws on unknown or unplaced section or step keys instead of
 *  dropping them silently. */
export function buildObjectiveParts(
    specs: readonly StarterPartSpec[],
    allSections: readonly StarterSection[],
    allSteps: readonly StarterStep[],
): { parts: readonly StarterPart[]; steps: readonly StarterStep[] } {
    const sectionsByKey = new Map(
        allSections.map((section) => [section.key, section]),
    );
    const stepsByKey = new Map(allSteps.map((step) => [step.key, step]));
    const parts: StarterPart[] = [];
    const steps: StarterStep[] = [];
    const placedSections = new Set<string>();
    const included = new Set<string>();
    for (const { key, title, line, sectionKeys } of specs) {
        const sections: StarterSection[] = [];
        for (const sectionKey of sectionKeys) {
            const section = sectionsByKey.get(sectionKey);
            if (!section)
                throw new Error(
                    `Part "${key}" references unknown section "${sectionKey}".`,
                );
            placedSections.add(sectionKey);
            sections.push(section);
            for (const stepKey of section.steps) {
                if (included.has(stepKey)) continue;
                const step = stepsByKey.get(stepKey);
                if (!step)
                    throw new Error(
                        `Section "${sectionKey}" references unknown step "${stepKey}".`,
                    );
                included.add(stepKey);
                steps.push(step);
            }
        }
        parts.push({
            key,
            title,
            ...(line !== undefined && { line }),
            sections,
        });
    }
    for (const section of allSections) {
        if (!placedSections.has(section.key))
            throw new Error(
                `Section "${section.key}" is not placed in any part.`,
            );
    }
    for (const step of allSteps) {
        if (!included.has(step.key))
            throw new Error(`Step "${step.key}" is not placed in any part.`);
    }
    return { parts, steps };
}
