import { Html } from "@react-three/drei";
import {
    Button,
    ButtonVariant,
    createQuery,
    readEach,
    readPlayerId,
    sendCommand,
    Text,
    usePlayer,
    useWorld,
    useWorldRead,
    type PlayerEntity,
    type World,
} from "@spawnite/engine";
import { OrderTrait, WorkerTrait } from "@spawnite/engine/orders";
import { readQueuedOrders, workers } from "../workers/workers";
import {
    WorkerPhase,
    readWorkerOrder,
    readWorkerProgress,
} from "../workers/orderState";
import { findCreditedPlayer } from "../workers/helpers";
import { findSeated, readCrewColour, readSenderColour } from "../hud/crew";
import { isSameTarget, useHud } from "../hud/hudStore";
import { IslandPicture } from "../hud/IslandPicture";
import { JobBadge, readJobRing, readSecondsWords } from "../hud/JobBadge";
import { jobPictures } from "../hud/QueuedBadge";
import { readBubbleHeight } from "../hud/TapBubble";
import { readOrderTarget, readTapSpot, type TapTarget } from "../controls/tap";

//  A mark over each thing a worker works, in its sender's colour: a bobbing
//  job picture while the worker walks there, then a ring that fills as it
//  works, as Clash of Clans shows a hammer over a building its builder
//  walks to and a bar while it builds. The trail's find marks are its
//  shape. A thing the player queued waits under a still mark, ringed in
//  dashes, with its place in the queue, as a RimWorld colonist's queued
//  jobs are numbered, and a press on it takes the order back. While the
//  thing's bubble is open the bubble shows the mark or the place.

interface JobMark extends TapTarget {
    picture: string;
    colour: string;
    /** How far its job has run while it works, a tenth at a time; null
     *  while it walks. */
    share: number | null;
    /** Whole seconds until a job with a known end ends. */
    seconds?: number;
    /** Its place in the player's queue, from 1, and its id there, while
     *  it waits for an islander; null once one takes it. */
    queued: QueuedMark | null;
}

interface QueuedMark {
    place: number;
    id: number;
    /** Whether an islander's mark stands over the same thing, such as a
     *  second load at the boat, so this one stands beside it. */
    isBeside: boolean;
}

//  Every islander on an order: the workers and the players' own.
const orderedWorkerQuery = /*#__PURE__*/ createQuery(WorkerTrait, OrderTrait);

/** One mark a thing worked, the first worker's, while it walks to the
 *  thing or works there, for each order `self`'s tap sent: the chores and
 *  another player's orders draw no mark, so the island holds one player's
 *  own few marks and not one over every station at work. */
export function listJobMarks(
    world: World,
    self: PlayerEntity | null,
): JobMark[] {
    const marks: JobMark[] = [];
    readEach(world, orderedWorkerQuery, (_traits, worker) => {
        const order = readWorkerOrder(worker);
        const work = readWorkerProgress(worker);
        if (!order || !work || work.phase === WorkerPhase.Leaving) return;
        if (!self || findCreditedPlayer(world, worker) !== self) return;
        const target = readOrderTarget(order.kind, order.index);
        if (
            marks.some(
                (mark) =>
                    mark.kind === target.kind && mark.index === target.index,
            )
        )
            return;
        const ring =
            work.phase === WorkerPhase.Working
                ? readJobRing(world, worker, order)
                : null;
        marks.push({
            ...target,
            picture: jobPictures[order.kind],
            colour: readSenderColour(world, worker),
            share: ring?.share ?? null,
            seconds: ring?.seconds,
            queued: null,
        });
    });
    if (!self) return marks;
    const colour = readCrewColour(readPlayerId(self));
    readQueuedOrders(self).forEach((order, place) => {
        const target = readOrderTarget(order.kind, order.index);
        const isBeside = marks.some(
            (mark) => !mark.queued && isSameTarget(mark, target),
        );
        marks.push({
            ...target,
            picture: jobPictures[order.kind],
            colour,
            share: null,
            queued: { place: place + 1, id: order.id, isBeside },
        });
    });
    return marks;
}

/** A mark in words, for a screen reader. */
function readMarkWords(share: number | null, seconds: number | undefined) {
    if (share === null) return "An islander on its way";
    if (seconds === undefined) return "A worker at work";
    return `A worker at work, next bottle in ${readSecondsWords(seconds)}`;
}

export function JobMarks() {
    const self = usePlayer();
    const marks = useWorldRead((world) =>
        listJobMarks(world, findSeated(world, self) ?? null),
    );
    const selection = useHud((state) => state.selection);
    return marks
        .filter((mark) => !isSameTarget(selection, mark))
        .map((mark) => (
            <JobMarkAt
                key={
                    mark.queued
                        ? `queued:${mark.queued.id}`
                        : `${mark.kind}:${mark.index}`
                }
                {...mark}
            />
        ));
}

function JobMarkAt({
    kind,
    index,
    picture,
    colour,
    share,
    seconds,
    queued,
}: JobMark) {
    const world = useWorld();
    const [x, y, z] = readTapSpot({ kind, index });
    return (
        <Html
            style={{ pointerEvents: "none" }}
            position={[x, y + readBubbleHeight(kind), z]}
            center
            zIndexRange={[10, 0]}
        >
            {/*  A tag's height above the spot, clear of the opening
                 guide's tag, which stands there over the same tree. A
                 queued mark's box passes presses through to a neighbour's
                 place coin it overlaps, and its button takes its own. */}
            <Text
                as="div"
                className={
                    queued?.isBeside
                        ? "pointer-events-none translate-x-[2.6em] -translate-y-[2.6em]"
                        : queued
                          ? "pointer-events-none -translate-y-[2.6em]"
                          : "-translate-y-[2.6em]"
                }
            >
                {queued ? (
                    //  The place stands beside the button, not in it, so it
                    //  sits at the disc's corner whatever the button wraps
                    //  its face in.
                    <Text as="div" className="island-queued-mark island-pop">
                        <Button
                            variant={ButtonVariant.Plain}
                            label={`Take back queued order ${queued.place}`}
                            onPress={() =>
                                void sendCommand(
                                    world,
                                    workers.commands.cancelOrder,
                                    { id: queued.id },
                                )
                            }
                            className="island-find island-queued"
                            style={{ borderColor: colour }}
                        >
                            <IslandPicture
                                picture={picture}
                                label=""
                                className="size-[1.9em]"
                            />
                        </Button>
                        <Text
                            as="span"
                            className="island-queue-place"
                            aria-hidden
                        >
                            {queued.place}
                        </Text>
                    </Text>
                ) : (
                    <Text
                        as="div"
                        className={share === null ? "island-bob" : undefined}
                    >
                        <JobBadge
                            picture={picture}
                            colour={colour}
                            share={share}
                            seconds={seconds}
                            label={readMarkWords(share, seconds)}
                            className="island-pop"
                        />
                    </Text>
                )}
            </Text>
        </Html>
    );
}
