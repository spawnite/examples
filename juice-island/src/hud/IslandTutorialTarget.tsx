import { useFrame } from "@react-three/fiber";
import {
    readTrait,
    usePlayer,
    useWorld,
    useWorldRead,
    type World,
} from "@spawnite/engine";
import {
    TutorialTarget,
    TutorialsTrait,
    useActiveTutorial,
    type TutorialTargetProps,
} from "@spawnite/engine/tutorials";
import { useLayoutEffect, useRef } from "react";
import {
    isTeaching,
    projectTutorialHole,
    type ChoreHole,
} from "../controls/tutorials";
import { findSeated } from "./crew";

// A button covering the target prevents the engine from drawing the
// pointer. Check mounted targets before the overlay picks its first one.
const holes = new WeakMap<World, Set<ChoreHole>>();

type IslandTutorialTargetProps = Omit<TutorialTargetProps, "position"> &
    ChoreHole;

export function IslandTutorialTarget(props: IslandTutorialTargetProps) {
    const world = useWorld();
    const self = usePlayer();
    const active = useActiveTutorial();
    const { tutorial, position, radius } = props;
    const isDue = useWorldRead((read) => {
        const player = findSeated(read, self);
        return (
            player &&
            isTeaching(player) &&
            readTrait(player, TutorialsTrait)?.eligible.includes(tutorial.name)
        );
    });
    useLayoutEffect(() => {
        if (!isDue || (active && active !== tutorial)) return;
        const mounted = holes.get(world) ?? new Set<ChoreHole>();
        holes.set(world, mounted);
        const hole = { position, radius };
        mounted.add(hole);
        return () => {
            mounted.delete(hole);
        };
    }, [world, isDue, active, tutorial, position, radius]);
    return <TutorialTarget {...props} />;
}

/** Keep a hidden button in layout to test it again as the camera moves. */
export function useUpgradeArrow() {
    const world = useWorld();
    const arrow = useRef<HTMLButtonElement>(null);
    useFrame(({ camera, size }) => {
        const button = arrow.current;
        if (!button) return;
        const mounted = holes.get(world);
        let covered = false;
        let shift = 0;
        if (mounted?.size) {
            const box = button.getBoundingClientRect();
            // Test the unshifted position so an arrow stays clear on later frames.
            const left = box.left - (parseFloat(button.style.translate) || 0);
            const right = left + box.width;
            let inView = false;
            for (const hole of mounted) {
                const point = projectTutorialHole(hole, { camera, size });
                if (!point) continue;
                inView = true;
                const x = point.x + size.left;
                const y = point.y + size.top;
                if (
                    x + point.radius > left &&
                    x - point.radius < right &&
                    y + point.radius > box.top &&
                    y - point.radius < box.bottom
                ) {
                    covered = true;
                    break;
                }
            }
            // The edge hand only appears if the canvas centre is clear.
            // Keep its upgrade available just beside the centre.
            const middleX = size.left + size.width / 2;
            const middleY = size.top + size.height / 2;
            if (
                !inView &&
                left <= middleX &&
                right >= middleX &&
                box.top <= middleY &&
                box.bottom >= middleY
            )
                shift = Math.ceil(middleX - left) + 4;
        }
        const translate = shift ? `${shift}px` : "";
        if (button.style.translate !== translate)
            button.style.translate = translate;
        const visibility = covered ? "hidden" : "";
        if (button.style.visibility !== visibility)
            button.style.visibility = visibility;
    });
    return arrow;
}
