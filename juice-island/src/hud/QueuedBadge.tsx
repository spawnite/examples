import { readPlayerId, Text, usePlayer, useWorldRead } from "@spawnite/engine";
import { OrderKind } from "../workers/helpers";
import { findSeated, readCrewColour } from "./crew";
import { IslandPicture } from "./IslandPicture";
import { SpokenAs } from "./SpokenAs";

/** The job picture each order shows, on its mark and in the bubble. */
export const jobPictures: Record<OrderKind, string> = {
    [OrderKind.Pick]: "picker",
    [OrderKind.Carry]: "bottler",
    [OrderKind.Hold]: "presser",
    [OrderKind.Load]: "boat",
    [OrderKind.Deliver]: "pavilion-bar",
    [OrderKind.Serve]: "juice-bottle",
    [OrderKind.Crate]: "shop-crate",
    [OrderKind.Search]: "mangrove-trail",
    [OrderKind.Deposit]: "picker-big-basket",
};

interface QueuedBadgeProps {
    kind: OrderKind;
    /** Its place in the queue, from 1, in the coin at its corner; none
     *  where the badge stands for the queue as a whole. */
    place?: number;
}

/** A queued mark as the bubble shows it: the dashed disc in the player's
 *  colour with the job's picture, and its place, so the bubble and the
 *  mark over the thing read as the same order. Its caller names it. */
export function QueuedBadge({ kind, place }: QueuedBadgeProps) {
    const self = usePlayer();
    const colour = useWorldRead((world) => {
        const seated = findSeated(world, self);
        return seated ? readCrewColour(readPlayerId(seated)) : undefined;
    });
    return (
        <Text as="div" className="island-queued-mark">
            <Text
                as="div"
                className="island-find island-queued"
                style={{ borderColor: colour }}
            >
                <IslandPicture
                    picture={jobPictures[kind]}
                    label=""
                    className="size-[1.9em]"
                />
            </Text>
            {place === undefined ? null : (
                <Text as="span" className="island-queue-place">
                    {place}
                </Text>
            )}
        </Text>
    );
}

interface QueueFullLineProps {
    kind: OrderKind;
}

/** The bubble's line for a tap the full queue refused: the queued mark
 *  and one word. */
export function QueueFullLine({ kind }: QueueFullLineProps) {
    return (
        <Text
            as="output"
            aria-label="Your queue is full"
            className="island-ink flex items-center justify-center gap-2"
        >
            <SpokenAs words="Your queue is full">
                <QueuedBadge kind={kind} />
                Full
            </SpokenAs>
        </Text>
    );
}
