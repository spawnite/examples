import type { TraitRecord, World } from "@spawnite/engine";
import { type SocketTrait } from "../juice/stations";
import { readNextHarvestSeconds } from "../juice/harvest";
import { calculateGrowthSeconds } from "../weather/weather";

//  A young tree's grow timer as a page draws it, read from the socket's
//  planting stamp on the growth clock, so a page that comes mid-growth
//  shows the same fill and size as one that watched the planting.

/** A young tree is its kind's bare tree at this share of its grown size
 *  as it is planted, and grows to the whole by its first harvest. */
const youngShare = 0.45;

/** A socket's grow timer on the growth clock. */
export interface GrowthOptions {
    growStartedAtSeconds: number;
    growSeconds: number;
    /** The growth clock now. */
    growthNowSeconds: number;
}

/** The share of its grow timer a young tree has run, 0 to 1. */
export function readGrowShare({
    growStartedAtSeconds,
    growSeconds,
    growthNowSeconds,
}: GrowthOptions) {
    return Math.min(
        1,
        Math.max(0, (growthNowSeconds - growStartedAtSeconds) / growSeconds),
    );
}

/** The sapling's size against its grown tree's at `share` of its timer. */
export function readSaplingScale(share: number) {
    return youngShare + (1 - youngShare) * share;
}

/** What a socket's drawn size reads. */
export type SocketGrowth = Pick<
    TraitRecord<typeof SocketTrait>,
    "socket" | "growStartedAtSeconds" | "fruit" | "planted" | "grown"
>;

/** What a tree's drawn size reads beside its socket. */
export interface TreeScaleOptions {
    /** The fruit on the tree now. */
    heldFruit: number;
    /** The wall clock in the whole seconds the view reads. */
    unixSeconds: number;
}

/** The share of its grown size the page draws `socket`'s tree at: a young
 *  tree's sapling size through its timer, and 1 once it has borne or holds
 *  fruit. The tree's view and the tap that finds it both read it, so a
 *  tap takes a tree only where the page draws one. */
export function readTreeScale(
    world: World,
    socket: SocketGrowth,
    { heldFruit, unixSeconds }: TreeScaleOptions,
) {
    if (!socket.planted || heldFruit > 0 || socket.grown !== 0) return 1;
    return readSaplingScale(
        readGrowShare({
            growStartedAtSeconds: socket.growStartedAtSeconds,
            growSeconds: readNextHarvestSeconds(world, socket),
            growthNowSeconds: calculateGrowthSeconds(world, unixSeconds),
        }),
    );
}

interface SecondsLeftOptions extends GrowthOptions {
    /** The growth clock's seconds a wall second runs now: more than one
     *  while it rains. */
    pace: number;
}

/** The wall seconds until a young tree bears, at the growth clock's pace
 *  now, rounded up so the count reads 1 until it bears. */
export function readSecondsLeft({ pace, ...growth }: SecondsLeftOptions) {
    const left =
        growth.growStartedAtSeconds +
        growth.growSeconds -
        growth.growthNowSeconds;
    return Math.max(0, Math.ceil(left / pace));
}

/** What `isGrowRingShown` reads of a socket. */
export type GrowRingSocket = Pick<
    TraitRecord<typeof SocketTrait>,
    "planted" | "growStartedAtSeconds"
>;

/** Whether a tree's grow ring times its next fruit: a planted, empty
 *  tree, on its first harvest or after a pick. A tree the island opened
 *  with has no stamp until a pick, and a tree holding fruit shows its
 *  pick instead. */
export function isGrowRingShown(socket: GrowRingSocket, held: number) {
    return socket.planted && socket.growStartedAtSeconds > 0 && held === 0;
}
