import { readTrait, useWorldRead } from "@spawnite/engine";
import {
    findStand,
    isRushOn,
    RushTrait,
    rushTerms,
    tipStepPercent,
    tipSteps,
} from "../juice/stand";
import { RushChip } from "./RushChip";
import type { World } from "@spawnite/engine/core";

/** What the chip shows of the rush running: the customers served of all,
 *  and the next customer's tip, or none once a miss ended them. */
export interface RushView {
    served: number;
    customers: number;
    nextTipPercent: number | null;
}

export function readRushView(world: World): RushView | null {
    const stand = findStand(world);
    const rush = stand && readTrait(stand, RushTrait);
    if (!rush || !isRushOn(rush)) return null;
    return {
        served: rush.served,
        customers: rushTerms[rush.size].customers,
        nextTipPercent: rush.isTipping
            ? Math.min(rush.run + 1, tipSteps) * tipStepPercent
            : null,
    };
}

/** In the boat order's sheet while a rush runs at the tasting stand. */
export function RushCard() {
    const rush = useWorldRead(readRushView);
    if (!rush) return null;
    return <RushChip rush={rush} />;
}
