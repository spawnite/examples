import { useEffect, useReducer } from "react";
import { CommandStatus, sendCommand } from "@spawnite/engine";
import type { World } from "@spawnite/engine/core";
import type { Lesson } from "./lessons";
import { lessons } from "./lessons.plugin";

/** Milliseconds before a mark the room did not answer is sent again. */
export const lessonResendMs = 5_000;

/** Sends the room a mark for each lesson in `pendingKey`, comma-joined,
 *  and sends them again every `lessonResendMs` until the room keeps each.
 *  The lesson line and the place titles mark what they teach this way. */
export function useLessonMarks(world: World, pendingKey: string) {
    const [attempt, retry] = useReducer((count: number) => count + 1, 0);
    useEffect(() => {
        if (pendingKey === "") return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let isDone = false;
        void Promise.all(
            pendingKey.split(",").map((lesson) =>
                sendCommand(world, lessons.commands.see, {
                    lesson: lesson as Lesson,
                }),
            ),
        ).then((results) => {
            const isKept = results.every(
                ({ status }) => status === CommandStatus.Accepted,
            );
            if (!isDone && !isKept) timer = setTimeout(retry, lessonResendMs);
        });
        return () => {
            isDone = true;
            clearTimeout(timer);
        };
    }, [pendingKey, attempt, world]);
}
