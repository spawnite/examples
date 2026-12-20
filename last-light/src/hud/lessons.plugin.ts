import {
    defineCommand,
    definePlugin,
    defineSystem,
    oneOf,
    Phase,
    readCommands,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import { Lesson, lessonsSave, markLessonSeen } from "./lessons";

/** Marks each lesson a page says it showed. */
function answerSeen(step: AuthoritativeStep) {
    for (const command of readCommands(step, lessons.commands.see)) {
        markLessonSeen(step, command.player, command.payload.lesson);
        command.accept();
    }
}

/** The lessons: the page shows each line at its moment and tells the room,
 *  which keeps the mark in the player's record. */
export const lessons = definePlugin(() => ({
    name: "lessons",
    description:
        "The lessons: one line at the first moment each is useful, once for a player, whose record keeps what was taught.",
    saves: { seen: lessonsSave },
    commands: {
        /** "I was shown this lesson." */
        see: defineCommand(
            { lesson: oneOf(Lesson) },
            { refusals: [], perSecond: 2, burst: 8 },
        ),
    },
    systems: [
        defineSystem({
            name: "lessons",
            phase: Phase.Rules,
            description: "Marks each lesson a player's page showed.",
            answers: ["see"],
            run: answerSeen,
        }),
    ],
}));
