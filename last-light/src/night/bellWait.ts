import {
    createQuery,
    defineTrait,
    ReadOnly,
    readEach,
    type Entity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";

/** A ring the room's bound held, at its lantern, on an entity of its own
 *  there, so the pages near it show the wait on the bell's card: whose
 *  lantern, how many rings wait before it, which the room counts over
 *  every wait, and the place a freed slot offers it. Never saved: a
 *  restart forgets it. */
export const BellWaitTrait = defineTrait(
    "nightBellWait",
    {
        lantern: null as Entity | null,
        /** The rings waiting before this one. */
        ahead: 0,
        /** Unix seconds the place offered to this wait is held until, for
         *  a member's ring; -1 while none is offered. */
        offeredUntilSeconds: -1,
        /** Whether an offer lapsed with no ring, which cost the wait its
         *  turn behind the next. */
        isMissed: false,
    },
    { entities: ["lantern"] },
);

/** The wait facts a member can read away from its lantern. */
export type BellWaitStatus = Pick<
    TraitRecord<typeof BellWaitTrait>,
    "ahead" | "offeredUntilSeconds" | "isMissed"
>;

/** Whether `wait` holds an offered place at `nowSeconds`. */
export const isWaitOffered = (
    wait: Pick<BellWaitStatus, "offeredUntilSeconds">,
    nowSeconds: number,
) => wait.offeredUntilSeconds >= 0 && nowSeconds <= wait.offeredUntilSeconds;

const waits = createQuery(ReadOnly(BellWaitTrait));

/** The waiting ring at `lantern`, or undefined. */
export function findBellWait(world: World, lantern: Entity) {
    let found: Entity | undefined;
    readEach(world, waits, ([wait], entity) => {
        if (wait.lantern === lantern) found = entity;
    });
    return found;
}
