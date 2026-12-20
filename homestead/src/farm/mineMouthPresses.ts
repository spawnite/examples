import {
    InteractedEvent,
    readEvents,
    setTrait,
    type AuthoritativeStep,
} from "@spawnite/engine/core";
import { isFoundryOpen } from "./foundry";
import { raiseRepairStage } from "./houses";
import { settleKeptMapAt } from "./keptRun";
import { FarmMap, FarmMapTrait } from "./maps";
import { isMouthOpen, MineMouthTrait, mouthRules } from "./mineDoors";
import { MineDoor } from "./mineRooms";
import { readFarmHours } from "./farmHours";

//  The mouths' presses, apart from the inside's nodes in mineInside.ts:
//  a press can settle the harbour's kept jobs, and the jobs' runs read the
//  inside's nodes, so the two in one module made an import loop.

/** Takes down a board of a mouth at each press that pays its stage; a
 *  press short of it is refused to the presser's page. The last stage
 *  opens the inside's map, so the route and the guide count it. */
export function takeMouthPresses(step: AuthoritativeStep) {
    for (const { entity, record } of readEvents(step, InteractedEvent)) {
        const door = entity?.get(MineMouthTrait)?.door;
        const presser = record.by;
        if (!entity || !door || !presser || !mouthRules[door]) continue;
        //  The gallery's door may open the foundry, which changes the
        //  order a docking ship brings and the goods the harbour sells, so
        //  a harbour the player left runs to now under the rules it had.
        //  The harbour alone: the farm's and the village's rules stay,
        //  and the cart settles them at its own hours. A press short of
        //  the stage only settles it early.
        if (door === MineDoor.Ledge && !isFoundryOpen(step.world))
            settleKeptMapAt(step, {
                map: FarmMap.Harbour,
                atHours: readFarmHours(step.world),
            });
        raiseRepairStage(step, entity, presser);
        const at = step.world.get(FarmMapTrait);
        if (
            at &&
            isMouthOpen(step.world, door) &&
            !at.opened.includes(FarmMap.MineInside)
        )
            setTrait(step, step.world, FarmMapTrait, {
                opened: [...at.opened, FarmMap.MineInside],
            });
    }
}
