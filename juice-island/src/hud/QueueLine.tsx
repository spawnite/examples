import {
    Text,
    usePlayer,
    useWorldRead,
    type Entity,
    type World,
} from "@spawnite/engine";
import { readQueuedOrders } from "../workers/workers";
import { readOrderTarget, type TapTarget } from "../controls/tap";
import { findSeated } from "./crew";
import { isSameTarget } from "./hudStore";
import { QueuedBadge } from "./QueuedBadge";
import { SpokenAs } from "./SpokenAs";

interface QueueLineProps {
    target: TapTarget;
}

/** The bubble's line for an order the player queued on `target`: its
 *  mark with its place, while its mark hides under the bubble. A tap on
 *  the thing takes the order back. None while nothing waits there. */
export function QueueLine({ target }: QueueLineProps) {
    const self = usePlayer();
    const queued = useWorldRead((read) => findQueued(read, self, target));
    if (!queued) return null;
    return (
        <Text
            as="output"
            aria-label={`Number ${queued.place} in your queue`}
            className="island-parchment self-center px-3 py-1"
        >
            <SpokenAs words={`Number ${queued.place} in your queue`}>
                <QueuedBadge kind={queued.kind} place={queued.place} />
            </SpokenAs>
        </Text>
    );
}

/** The place, from 1, the id and the kind of the order the player queued on
 *  `target`, or null. */
export function findQueued(
    world: World,
    self: Entity | undefined,
    target: TapTarget,
) {
    const orders = readQueuedOrders(findSeated(world, self) ?? null);
    const place = orders.findIndex((order) =>
        isSameTarget(readOrderTarget(order.kind, order.index), target),
    );
    if (place < 0) return null;
    const { id, kind } = orders[place];
    return { place: place + 1, id, kind };
}
