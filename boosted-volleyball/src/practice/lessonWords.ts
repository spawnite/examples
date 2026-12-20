import { AxisDirection, type AxisInputHandle } from "@spawnite/engine/core";
import { balls } from "../ball/balls";
import { driving } from "../car/inputs";
import { LessonId, RepOutcome, RepReason } from "./activity";
import { ControlItem } from "./lessonChecklist";

//  The lesson's words, as data, so a look pass replaces the layout in
//  `hud/LessonHud.tsx` and keeps them. Rocket League's first launch is the
//  model for how little is said: each press a step asks for, in order and
//  at one size, with its key where it is used, and one smaller line only
//  while it is needed.

/** A button a line draws as its glyph, for the device in hand. */
export const lessonGlyphs = {
    boost: driving.inputs.boost,
    jump: driving.inputs.jump,
    lift: driving.inputs.lift,
    set: balls.actions.set,
} as const;

/** An axis a line draws: the keys' input, the pad's where a pad reads
 *  another input for the same push, and the one end it names, or none for
 *  both ends, such as A and D. */
export interface LessonAxisGlyph {
    input: AxisInputHandle;
    padInput?: AxisInputHandle;
    direction?: AxisDirection;
}

/** The axes a line draws: the throttle's forward end, W and the right
 *  trigger, never the S that reverses; the steering both ways; and the
 *  forward push a flip reads, W on the keys and the left stick forward on
 *  a pad. */
export const lessonAxisGlyphs = {
    drive: {
        input: driving.inputs.throttle,
        direction: AxisDirection.Positive,
    },
    steer: { input: driving.inputs.steer },
    forward: {
        input: driving.inputs.pitch,
        padInput: driving.inputs.stickPitch,
        direction: AxisDirection.Positive,
    },
} as const satisfies Readonly<Record<string, LessonAxisGlyph>>;

/** A button glyph's name in `lessonGlyphs`. */
export type LessonGlyph = keyof typeof lessonGlyphs;

/** An axis glyph's name in `lessonAxisGlyphs`. */
export type LessonAxis = keyof typeof lessonAxisGlyphs;

/** One line: plain words with a glyph between them, such as
 *  `["Press ", { glyph: "jump" }, " to jump."]`, or an axis, such as
 *  `{ axis: "drive" }`. */
export type LessonLine = readonly (
    string | { glyph: LessonGlyph } | { axis: LessonAxis }
)[];

/** One part of a step: everything the player presses for it, in order, all
 *  of it on the screen before the first press. */
export interface StepPart {
    steps: readonly [LessonLine, ...LessonLine[]];
    /** The same where the player's flip is Classic or Manual, whose second
     *  press needs a direction, or none where the two ask the same. */
    unassistedSteps?: readonly [LessonLine, ...LessonLine[]];
    /** What each way to miss this part says, over the step's own. */
    missed?: MissLines;
}

/** What a miss for each reason says. */
type MissLines = Partial<Record<RepReason, LessonLine>>;

/** What one step says. */
export interface StepWords {
    title: string;
    /** What it asks, by the step's parts done: the last one shown holds for
     *  every part after it. */
    parts: readonly [StepPart, ...StepPart[]];
    /** A smaller line once the player has waited `afterSeconds` with the
     *  step under way, or none. */
    help?: { line: LessonLine; afterSeconds: number };
    /** The result line for a part done, where the step has one. */
    milestone?: string;
    /** The result line for a clear, and for one that fell short of the
     *  whole, such as a ball that stayed on the player's side. */
    cleared: string;
    clearedShort?: string;
    /** What each way to miss says, as the try ends and through the next. */
    missed: MissLines & { default: LessonLine };
    /** The same where the player's flip is Classic or Manual. */
    unassistedMissed?: MissLines & { default: LessonLine };
}

const jump = { glyph: "jump" } as const;
const lift = { glyph: "lift" } as const;
const boost = { glyph: "boost" } as const;
const forward = { axis: "forward" } as const;
const drive = { axis: "drive" } as const;

/** The flip's own presses, the same on open sand and into the ball. */
const flipSteps = [
    ["Press ", jump, " to jump"],
    ["Hold ", forward, " + press ", jump, " again"],
] as const;

/** The words of the steps Learn to play runs, and the earlier
 *  tutorials', kept with the ids a save may still name. */
export const stepWords: Readonly<Record<LessonId, StepWords>> = {
    [LessonId.Drive]: {
        title: "Drive",
        parts: [
            {
                steps: [
                    ["Hold ", drive, " to drive"],
                    ["Steer with ", { axis: "steer" }, " through the rings"],
                ],
            },
        ],
        help: { line: ["Drive through the lit ring."], afterSeconds: 20 },
        cleared: "You drove through all three rings.",
        missed: {
            default: ["Steer with ", { axis: "steer" }, " toward the light."],
        },
    },
    [LessonId.Boost]: {
        title: "Boost",
        parts: [{ steps: [["Hold ", boost, " through the gate"]] }],
        cleared: "Through the gate! Boost refills on its own.",
        missed: {
            [RepReason.Crossed]: [
                "No boost there. Hold ",
                boost,
                " before the gate.",
            ],
            default: ["Boost between the two posts."],
        },
    },
    [LessonId.Flip]: {
        title: "Jump and flip",
        parts: [
            {
                steps: flipSteps,
                missed: {
                    [RepReason.None]: [
                        "Press ",
                        jump,
                        " to jump before you reach the net.",
                    ],
                },
            },
            {
                steps: [
                    ["Hold ", drive, " to drive at the ball"],
                    ...flipSteps,
                ],
            },
        ],
        help: {
            line: [
                "In the air, hold ",
                forward,
                " and press ",
                jump,
                " again.",
            ],
            afterSeconds: 10,
        },
        milestone: "Good flip! Now flip into the ball.",
        cleared: "Over the net.",
        clearedShort: "Good flip! Hit lower to lift the ball.",
        missed: {
            [RepReason.Contact]: ["Flip before you touch the ball."],
            [RepReason.Press]: [
                "Hold ",
                forward,
                " while you press ",
                jump,
                " again.",
            ],
            default: ["Jump a little before the ball, then flip."],
        },
    },
    [LessonId.Lift]: {
        title: "Fly",
        parts: [
            {
                steps: [
                    ["Hold ", lift, " to fly up"],
                    ["Add ", boost, " to fly into the ball"],
                ],
            },
        ],
        cleared: "You hit the ball in midair!",
        clearedShort: "You flew up and hit the ball.",
        missed: {
            [RepReason.Press]: [
                "You flew under it. Add ",
                boost,
                " a little later.",
            ],
            default: ["Hold ", lift, " and add ", boost, " sooner."],
        },
    },
    [LessonId.Set]: {
        title: "Set",
        parts: [
            {
                steps: [
                    ["Hold ", drive, " to drive under the ball"],
                    ["Press ", { glyph: "set" }, " to set it for Kai"],
                ],
            },
            { steps: [["Watch your teammate Kai smash it!"]] },
        ],
        help: {
            line: ["Press ", { glyph: "set" }, " inside the gold ring."],
            afterSeconds: 15,
        },
        cleared: "Kai smashed your set for a point!",
        clearedShort: "Good set! That's how you feed a teammate.",
        missed: {
            [RepReason.Contact]: [
                "Stay on the sand and press ",
                { glyph: "set" },
                " underneath.",
            ],
            default: [
                "Press ",
                { glyph: "set" },
                " as you pass under the ball.",
            ],
        },
    },
    [LessonId.Smash]: {
        title: "Smash",
        parts: [
            {
                steps: [
                    ["Hold ", lift, " to rise"],
                    ["Boost with ", boost],
                    ["Press ", jump, " on green"],
                ],
                unassistedSteps: [
                    ["Hold ", lift, " to rise"],
                    ["Boost with ", boost],
                    [
                        "Hold ",
                        forward,
                        " + press ",
                        jump,
                        " level with the ball",
                    ],
                ],
            },
        ],
        cleared: "Point! You smashed it over the net!",
        missed: {
            [RepReason.Press]: [
                "Hold ",
                lift,
                " to take off, then press ",
                jump,
                " on green.",
            ],
            [RepReason.Contact]: ["Flip with ", jump, " on the green ring."],
            [RepReason.Landed]: [
                "So close! Press ",
                jump,
                " on the green ring.",
            ],
            default: [
                "Hold ",
                lift,
                ", add ",
                boost,
                ", and press ",
                jump,
                " on green.",
            ],
        },
        unassistedMissed: {
            [RepReason.Press]: [
                "Hold ",
                forward,
                " while you press ",
                jump,
                " to flip.",
            ],
            [RepReason.Contact]: ["Flip before you bump the ball."],
            [RepReason.Landed]: ["So close! Flip level with the ball."],
            default: [
                "Hold ",
                lift,
                ", add ",
                boost,
                ", then flip level with the ball.",
            ],
        },
    },
    [LessonId.Rally]: {
        title: "Teammate",
        parts: [{ steps: [["Hit Kai's pass over the net"]] }],
        cleared: "Kai set it. You sent it over!",
        missed: { default: ["Try again."] },
    },
    [LessonId.Serve]: {
        title: "Serve",
        parts: [{ steps: [["Drive into the ball to serve it"]] }],
        cleared: "That's a serve.",
        missed: { default: ["Try again."] },
    },
    [LessonId.Receive]: {
        title: "Receive",
        parts: [{ steps: [["Drive into the ball as it drops"]] }],
        cleared: "Sent back over.",
        missed: { default: ["Try again."] },
    },
};

/** The lesson's other words. */
export const lessonWords = {
    controls: "Controls",
    partner: "Kai",
    step: (index: number, count: number) => `Lesson ${index} / ${count}`,
    reset: "Reset",
    skipStep: "Skip step",
    leave: "Leave lesson",
    ready: "You're ready to play!",
    play: "Play a match against bots",
    practice: "Practice",
    home: "Home",
};

/** Each control's name on the checklist. */
export const controlNames: Readonly<Record<ControlItem, string>> = {
    [ControlItem.Drive]: "Drive",
    [ControlItem.Steer]: "Steer",
    [ControlItem.Boost]: "Boost",
    [ControlItem.Jump]: "Jump",
    [ControlItem.Flip]: "Flip",
    [ControlItem.Lift]: "Fly",
    [ControlItem.Set]: "Set",
    [ControlItem.Smash]: "Smash",
};

/** The reasons of a clear that fell short of the whole: a ball met that
 *  stayed on the player's side, and a set Kai sent nowhere. */
const shortReasons: ReadonlySet<RepReason> = new Set([
    RepReason.Contact,
    RepReason.Set,
]);

/** The result line for a step's clear, or its part's. */
export function readClearLine(
    lessonId: LessonId,
    outcome: RepOutcome,
    reason: RepReason,
) {
    const words = stepWords[lessonId];
    if (outcome === RepOutcome.Milestone && words.milestone)
        return words.milestone;
    return shortReasons.has(reason) && words.clearedShort
        ? words.clearedShort
        : words.cleared;
}

/** The miss a line is for: its step's parts done and the player's flip. */
interface MissedTry {
    beat?: number;
    isAssisted?: boolean;
}

/** What a miss for `reason` says. */
export function readMissLine(
    lessonId: LessonId,
    reason: RepReason,
    { beat = 0, isAssisted = true }: MissedTry = {},
): LessonLine {
    const { parts, missed, unassistedMissed } = stepWords[lessonId];
    const lines = (!isAssisted && unassistedMissed) || missed;
    return parts[beat]?.missed?.[reason] ?? lines[reason] ?? lines.default;
}
