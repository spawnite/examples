import {
    createQuery,
    findCharacter,
    readEach,
    usePlayer,
    useWorldRead,
    type Entity,
    type World,
} from "@spawnite/engine";
import { readWorkerOrder } from "../workers/orderState";
import { IslandWorkerTrait, OrderKind } from "../workers/helpers";
import { findSeated, readSenderColour } from "./crew";
import { WorkersTally } from "./WorkersTally";
import { jobPictures } from "./QueuedBadge";

/** What each order's worker is doing, as a screen reader hears it. */
const jobWords: Record<OrderKind, string> = {
    [OrderKind.Pick]: "picking",
    [OrderKind.Carry]: "carrying bottles",
    [OrderKind.Hold]: "on a handle",
    [OrderKind.Load]: "loading the boat",
    [OrderKind.Deliver]: "at the pavilion",
    [OrderKind.Serve]: "serving the stand",
    [OrderKind.Crate]: "emptying the crate",
    [OrderKind.Search]: "on the trail",
    [OrderKind.Deposit]: "dropping off fruit",
};

export interface BusyWorker {
    name: string;
    /** What it is doing, for a screen reader. */
    job: string;
    picture: string;
    colour: string;
}

export interface WorkersCount {
    workers: number;
    busyWorkers: number;
    busy: BusyWorker[];
}

const islandWorkerQuery = /*#__PURE__*/ createQuery(IslandWorkerTrait);

/** The island's workers, free and busy, and the page's own player's
 *  islander first among the busy while it works. */
function countWorkers(world: World, self: Entity | undefined): WorkersCount {
    const count: WorkersCount = { workers: 0, busyWorkers: 0, busy: [] };
    const player = findSeated(world, self);
    const own = player && findCharacter(world, player);
    const ownOrder = own && readWorkerOrder(own);
    if (own && ownOrder)
        count.busy.push({
            name: "You",
            job: jobWords[ownOrder.kind],
            picture: jobPictures[ownOrder.kind],
            colour: readSenderColour(world, own),
        });
    readEach(world, islandWorkerQuery, ([{ index }], worker) => {
        count.workers++;
        const order = readWorkerOrder(worker);
        if (!order) return;
        count.busyWorkers++;
        count.busy.push({
            name: `Worker ${index + 1}`,
            job: jobWords[order.kind],
            picture: jobPictures[order.kind],
            colour: readSenderColour(world, worker),
        });
    });
    count.busy.sort(
        (first, second) =>
            Number(second.name === "You") - Number(first.name === "You") ||
            first.name.localeCompare(second.name),
    );
    return count;
}

/** The island's workers as the stack's last piece, under the order. */
export function WorkersChip() {
    const self = usePlayer();
    const count = useWorldRead((world) => countWorkers(world, self));
    if (count.workers === 0) return null;
    return <WorkersTally count={count} />;
}
