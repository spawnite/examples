import { MenuItem, MenuItemPlacement, Text } from "@spawnite/engine";
import type { ReactNode } from "react";
import type { CourseId } from "../../practice/activity";
import { courseWords } from "../../practice/courseWords";
import { useHudClass } from "../hudClass";
import { CircuitList, CourseHints, type CircuitRow } from "./CoursePlates";

//  The flight course's screen for its props, so a look pass replaces this
//  alone: the clock or the result at the top centre, the hint plate or
//  the circuits in the left column, and the course's two rows at the top
//  of the engine's Escape and Start menu, Leave course first. The rows
//  stand whatever the screen shows, so the menu keeps them with the
//  circuits open.

export interface CourseHudViewProps {
    /** The top centre: the running clock or the result. */
    top: ReactNode;
    /** The circuit's name and how it flies, while its clock waits. */
    waiting: { title: string; hint: string } | undefined;
    isPicking: boolean;
    /** Whether the course's rows stand in the Escape menu: while a
     *  circuit runs, and never for the list a refused pick opened from
     *  free play. */
    hasMenuRows: boolean;
    circuits: readonly CircuitRow[];
    /** Why the last pick did not start, or null. */
    notice: string | null;
    onExit: () => void;
    onOpenCircuits: () => void;
    onCloseCircuits: () => void;
    onPick: (id: CourseId) => void;
}

export function CourseHudView({
    top,
    waiting,
    isPicking,
    hasMenuRows,
    circuits,
    notice,
    onExit,
    onOpenCircuits,
    onCloseCircuits,
    onPick,
}: CourseHudViewProps) {
    const hudClass = useHudClass();
    return (
        <>
            {hasMenuRows ? (
                <>
                    <MenuItem
                        label={courseWords.exit}
                        placement={MenuItemPlacement.Top}
                        order={0}
                        onPress={onExit}
                    />
                    <MenuItem
                        label={courseWords.circuits}
                        placement={MenuItemPlacement.Top}
                        order={1}
                        onPress={onOpenCircuits}
                    />
                </>
            ) : null}
            <Text as="div" className={`${hudClass} ss-match-frame`}>
                {top}
                {isPicking ? (
                    <CircuitList
                        circuits={circuits}
                        notice={notice}
                        onPick={onPick}
                        onClose={onCloseCircuits}
                    />
                ) : (
                    <CourseHints waiting={waiting} />
                )}
            </Text>
        </>
    );
}
