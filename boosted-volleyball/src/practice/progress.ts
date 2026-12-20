import {
    addOrSetTrait,
    defineCommand,
    definePlugin,
    defineSave,
    defineSystem,
    defineTrait,
    Phase,
    Reach,
    readCommands,
    setTrait,
    type AuthoritativeStep,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { z } from "@spawnite/schema";
import { CourseId, LessonId } from "./activity";
import { DrillKind } from "./drillKind";

export enum Onboarding {
    None = "none",
    Skipped = "skipped",
    Done = "done",
}

export interface CourseProgress {
    isCleared: boolean;
    bestTicks: number | null;
}

export interface PracticeProgress {
    onboarding: Onboarding;
    clearedLessons: LessonId[];
    lastDrill: DrillKind | null;
    courses: Partial<Record<CourseId, CourseProgress>>;
}

export function newPracticeProgress(): PracticeProgress {
    return {
        onboarding: Onboarding.None,
        clearedLessons: [],
        lastDrill: null,
        courses: {},
    };
}

export const PracticeProgressTrait = defineTrait(
    "courtPracticeProgress",
    newPracticeProgress,
    { reach: Reach.Owner },
);

function readProgress(player: PlayerEntity): PracticeProgress {
    const progress = player.get(PracticeProgressTrait);
    return progress
        ? {
              ...progress,
              clearedLessons: [...progress.clearedLessons],
              courses: { ...progress.courses },
          }
        : newPracticeProgress();
}

interface ProgressWrite {
    player: PlayerEntity;
    change: Partial<PracticeProgress>;
}

export function writePracticeProgress(
    step: AuthoritativeStep,
    { player, change }: ProgressWrite,
) {
    const progress = readProgress(player);
    addOrSetTrait(step, player, PracticeProgressTrait, {
        ...progress,
        ...change,
    });
}

export function dismissOnboarding(
    step: AuthoritativeStep,
    player: PlayerEntity,
) {
    if (readProgress(player).onboarding === Onboarding.None)
        writePracticeProgress(step, {
            player,
            change: { onboarding: Onboarding.Skipped },
        });
}

interface CourseClear {
    player: PlayerEntity;
    courseId: CourseId;
    ticks: number;
}

/** Records a completed circuit and its personal best. */
export function keepCourseClear(step: AuthoritativeStep, clear: CourseClear) {
    const { player } = clear;
    const courses = readProgress(player).courses;
    const previous = courses[clear.courseId];
    const bestTicks = Math.min(previous?.bestTicks ?? Infinity, clear.ticks);
    writePracticeProgress(step, {
        player,
        change: {
            courses: {
                ...courses,
                [clear.courseId]: { isCleared: true, bestTicks },
            },
        },
    });
}

interface LessonClear {
    player: PlayerEntity;
    id: LessonId;
}

export function keepLessonClear(
    step: AuthoritativeStep,
    { player, id }: LessonClear,
) {
    const clearedLessons = readProgress(player).clearedLessons;
    if (!clearedLessons.includes(id))
        writePracticeProgress(step, {
            player,
            change: { clearedLessons: [...clearedLessons, id] },
        });
}

/** The saved progress's shape. A course key it does not know refuses the
 *  record, so an id leaves the game through a version's step, never by
 *  being skipped. */
export const savedProgressSchema = z.object({
    onboarding: z.enum(Onboarding),
    clearedLessons: z.array(z.enum(LessonId)),
    lastDrill: z.nullable(z.enum(DrillKind)),
    courses: z.partialRecord(
        z.enum(CourseId),
        z.object({
            isCleared: z.boolean(),
            bestTicks: z.nullable(z.int().check(z.nonnegative())),
        }),
    ),
});

/** The court's circuits, which no build flies: a version 1 record may
 *  hold their bests. */
const retiredCourseIds = [
    "first-flight",
    "steps",
    "hairpin",
    "dive",
    "weave",
    "lighthouse",
];

interface SavedCourses {
    courses: Partial<Record<string, unknown>>;
}

/** Version 1 progress as version 2: the retired circuits' bests dropped and
 *  everything else as it was. They never opened a bay circuit or gave its
 *  stars, which read the bay's own ids. */
export function dropRetiredCourses<Saved extends SavedCourses>(
    saved: Saved,
): Omit<Saved, "courses"> & SavedCourses {
    const courses = Object.fromEntries(
        Object.entries(saved.courses).filter(
            ([id]) => !retiredCourseIds.includes(id),
        ),
    );
    return { ...saved, courses };
}

/** The drills no build has: a version 2 record's last drill may name
 *  one. */
const retiredDrills = ["set"];

interface SavedDrill {
    lastDrill: unknown;
}

/** Version 2 progress as version 3: a last drill no build has, the set
 *  drill, cleared, so the court opens on free play as for a new player. */
export function dropRetiredDrills<Saved extends SavedDrill>(
    saved: Saved,
): Saved | (Omit<Saved, "lastDrill"> & { lastDrill: null }) {
    return typeof saved.lastDrill === "string" &&
        retiredDrills.includes(saved.lastDrill)
        ? { ...saved, lastDrill: null }
        : saved;
}

const progressSave = defineSave({
    scopes: ["player"],
    version: 3,
    migrations: { 2: dropRetiredCourses, 3: dropRetiredDrills },
    schema: savedProgressSchema,
    read: ({ player }) => readProgress(player),
    restore: ({ writer, player }, saved) =>
        addOrSetTrait(writer, player, PracticeProgressTrait, saved),
});

function takeProgressCommands(step: AuthoritativeStep) {
    for (const command of readCommands(step, [
        practiceProgress.commands.dismissOnboarding,
        practiceProgress.commands.resetPracticeProgress,
    ])) {
        if (command.key === "dismissOnboarding")
            dismissOnboarding(step, command.player);
        else
            setTrait(
                step,
                command.player,
                PracticeProgressTrait,
                newPracticeProgress(),
            );
        command.accept();
    }
}

export const practiceProgress = definePlugin(() => ({
    name: "practice-progress",
    saves: { progress: progressSave },
    commands: {
        dismissOnboarding: defineCommand({}),
        resetPracticeProgress: defineCommand({}),
    },
    onPlayerJoin: ({ step, player }) =>
        addOrSetTrait(
            step,
            player,
            PracticeProgressTrait,
            newPracticeProgress(),
        ),
    systems: [
        defineSystem({
            name: "practiceProgress",
            phase: Phase.Rules,
            answers: ["dismissOnboarding", "resetPracticeProgress"],
            run: takeProgressCommands,
        }),
    ],
}));
