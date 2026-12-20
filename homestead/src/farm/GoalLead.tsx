import { useFrame } from "@react-three/fiber";
import {
    isInputTaken,
    useCharacter,
    useMenu,
    useWorld,
} from "@spawnite/engine";
import { useRef } from "react";
import type { GoalArrowProps } from "../kits/diorama-village/guide";
import { useIsBagOpen } from "./BagPanel";
import { useBook } from "./bookStore";
import { useGoalWay, type GoalWay } from "./goalWay";
import { LightTrail } from "./LightTrail";
import { GoalHint, isPlayerBusy, startLost, stepLost } from "./lostPlayer";
import { WindTrail } from "./WindTrail";

/** Seconds a hint takes to fade in or out. */
const fadeSeconds = 0.6;

/** What `GoalLead` takes. */
type GoalLeadProps = Pick<GoalArrowProps, "target" | "near">;

/** What leads the player to the guide's goal beside the dog: the wind
 *  along the way once they stop getting nearer, the light in its place
 *  once they are long lost, and neither while they are on their way. */
export function GoalLead({ target, near = 5 }: GoalLeadProps) {
    const world = useWorld();
    const character = useCharacter();
    const readWay = useGoalWay(target);
    const isBagOpen = useIsBagOpen();
    const isBookOpen = useBook((state) => state.isOpen);
    const isMenuOpen = useMenu((state) => state.open);
    const lost = useRef(startLost());
    const way = useRef<GoalWay | undefined>(undefined);
    const wind = useRef(0);
    const light = useRef(0);
    useFrame(() => {
        const now = readWay();
        way.current = now;
        if (!now || !character) return;
        const { length: metresLeft, goalShift, deltaSeconds } = now;
        const isPanelOpen =
            isBagOpen || isBookOpen || isMenuOpen || isInputTaken();
        const isBusy =
            isPanelOpen || isPlayerBusy(world, character, metresLeft);
        lost.current = stepLost(now.isNewGoal ? startLost() : lost.current, {
            metresLeft,
            goalShift,
            isBusy,
            deltaSeconds,
        });
        //  At once, since the menu stops the seconds a fade runs on.
        if (isPanelOpen) wind.current = light.current = 0;
        const fade = deltaSeconds / fadeSeconds;
        for (const [strength, own] of [
            [wind, GoalHint.Wind],
            [light, GoalHint.Light],
        ] as const)
            strength.current =
                lost.current.hint === own
                    ? Math.min(strength.current + fade, 1)
                    : Math.max(strength.current - fade, 0);
    });
    return (
        <>
            <WindTrail way={way} strength={wind} near={near} />
            <LightTrail way={way} strength={light} near={near} />
        </>
    );
}
