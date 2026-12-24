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
import { useHud } from "./hudStore";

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
    const offset = useRef({ x: 0, y: 0 });
    useFrame(({ camera, size }) => {
        const button = arrow.current;
        if (!button) {
            offset.current.x = 0;
            offset.current.y = 0;
            return;
        }
        const mounted = holes.get(world);
        let covered = false;
        let shift = 0;
        const goal = useHud.getState().goalPanel;
        let down = 0;
        if (mounted?.size || goal) {
            const box = button.getBoundingClientRect();
            // Test the unshifted position so an arrow stays clear on later frames.
            const left = box.left - offset.current.x;
            const right = left + box.width;
            const start = box.top - offset.current.y;
            const card = goal?.getBoundingClientRect();
            if (
                card &&
                left < card.right &&
                right > card.left &&
                start < card.bottom &&
                start + box.height > card.top
            )
                down = Math.ceil(card.bottom - start) + 8;
            // At the dock the orchard's Buy tag can sit over the press.
            // Leave both targets usable when they meet at the top edge.
            const markers = goal
                ? button.ownerDocument.getElementsByClassName("island-prompt")
                : [];
            for (const marker of markers) {
                const tag = marker.getBoundingClientRect();
                if (
                    left < tag.right &&
                    right > tag.left &&
                    start + down < tag.bottom + 8 &&
                    start + down + box.height > tag.top - 8
                ) {
                    const below = Math.ceil(tag.bottom - start) + 12;
                    down =
                        start + below + box.height <= size.top + size.height
                            ? below
                            : Math.floor(tag.top - start - box.height) - 8;
                }
            }
            const top = start + down;
            const bottom = top + box.height;
            let inView = false;
            for (const hole of mounted ?? []) {
                const point = projectTutorialHole(hole, { camera, size });
                if (!point) continue;
                inView = true;
                const x = point.x + size.left;
                const y = point.y + size.top;
                if (
                    x + point.radius > left &&
                    x - point.radius < right &&
                    y + point.radius > top &&
                    y - point.radius < bottom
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
                mounted?.size &&
                !inView &&
                left <= middleX &&
                right >= middleX &&
                top <= middleY &&
                bottom >= middleY
            )
                shift = Math.ceil(middleX - left) + 4;
        }
        offset.current.x = shift;
        offset.current.y = down;
        const translate = shift || down ? `${shift}px ${down}px` : "";
        if (button.style.translate !== translate)
            button.style.translate = translate;
        const visibility = covered ? "hidden" : "";
        if (button.style.visibility !== visibility)
            button.style.visibility = visibility;
    });
    return arrow;
}
