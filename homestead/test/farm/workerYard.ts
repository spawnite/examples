import { readGameSeconds, stepUntil, type Entity } from "@spawnite/engine/core";
import { OrderTrait } from "@spawnite/engine/orders";
import { findStationPlace } from "../../src/farm/jobs";
import { readPosition, standOnFloorAt, type Farmyard } from "./farmyard";

//  A villager's job stepped without its walks, for a case that reads what
//  the work does. bakeryJob.test's carrot cake walks every walk of the
//  baker's live.

/** Where `worker`'s order sends it now, as the orders plugin walks it:
 *  the stage's stand, or its station, or null with no order. */
function findOrderPlace(worker: Entity) {
    const order = worker.get(OrderTrait);
    if (!order) return null;
    const at = order.stand ?? findStationPlace(order.stageStation ?? undefined);
    if (!at) return null;
    return {
        x: at[0],
        y: readPosition(worker).y,
        z: at[2] ?? at[1],
    };
}

/** Steps until `isDone`, standing `worker` at each place its orders send
 *  it on the step they do, in place of the walk there. What it works, and
 *  how long each act takes, stay live. */
export function stepAtStations(
    yard: Pick<Farmyard, "farm">,
    worker: Entity,
    isDone: () => boolean,
    maxSeconds = 120,
) {
    let stoodFor: string | null = null;
    stepUntil(
        yard.farm,
        () => {
            const order = worker.get(OrderTrait);
            const place = findOrderPlace(worker);
            //  A stage begins once, so its start and name tell two apart.
            const stage = order && `${order.stage} ${order.stageAtSeconds}`;
            if (place && stage && stage !== stoodFor) {
                stoodFor = stage;
                standOnFloorAt(yard, worker, place, `the walk to ${stage}`);
            }
            return isDone();
        },
        { maxSeconds },
    );
}

/** Steps `seconds`, `worker` stood at each of its stations as
 *  `stepAtStations` stands it, so work it should leave alone is a press
 *  away rather than a walk. */
export function stepSecondsAtStations(
    yard: Pick<Farmyard, "farm">,
    worker: Entity,
    seconds: number,
) {
    const { world } = yard.farm;
    const endAtSeconds = readGameSeconds(world) + seconds;
    stepAtStations(
        yard,
        worker,
        () => readGameSeconds(world) >= endAtSeconds,
        seconds + 1,
    );
}
