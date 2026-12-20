import { isEvery, type SystemStep } from "@spawnite/engine/core";

interface RoomCadence {
    periodSeconds: number;
    offsetSeconds: number;
    reason?: string;
}

/** The room's fixed scans, in seconds. At 20 ticks per second, the two
 *  shifted 0.25 s passes fill ticks 3 and 4 of each five. The site ledger uses
 *  tick 1 of each ten.
 *  The zero-phase rows record the existing schedules and why they stay. */
export const roomCadences = {
    tendNightSetups: {
        periodSeconds: 0.25,
        offsetSeconds: 0,
        reason: "Helper trimming and deposits feed admission later in the same tick.",
    },
    showGroups: {
        periodSeconds: 0.25,
        offsetSeconds: 0,
        reason: "Publishes leadership warnings and command revisions on the group maintenance tick.",
    },
    showGroupPositions: {
        periodSeconds: 0.25,
        offsetSeconds: 0,
        reason: "The pass revokes removed members' access to their group's private positions.",
    },
    keepResultAudiences: { periodSeconds: 0.25, offsetSeconds: 0.15 },
    showKilnIron: { periodSeconds: 0.25, offsetSeconds: 0.2 },

    spawnNodesNear: {
        periodSeconds: 1 / 3,
        offsetSeconds: 0,
        reason: "Nearby prompts and shot blockers keep their rule tick.",
    },

    stampInputs: {
        periodSeconds: 0.5,
        offsetSeconds: 0,
        reason: "An input sample can decide whether a member can plant in the leader's place.",
    },
    tendGuards: {
        periodSeconds: 0.5,
        offsetSeconds: 0,
        reason: "Patrols ask for shared Deep capacity before the fort's guardian.",
    },
    tendGuardians: {
        periodSeconds: 0.5,
        offsetSeconds: 0,
        reason: "A fort's guardian reads the blocking patrol's capacity and space checks.",
    },
    keepSiteStates: { periodSeconds: 0.5, offsetSeconds: 0.05 },

    keepInsideBorder: {
        periodSeconds: 1,
        offsetSeconds: 0,
        reason: "A character past the stop can move before recovery picks its landing.",
    },
    keepChestOffers: {
        periodSeconds: 1,
        offsetSeconds: 0,
        reason: "A returning player's offer gates the room's chest interaction.",
    },
    sweepIdleHomes: {
        periodSeconds: 1,
        offsetSeconds: 0,
        reason: "A restored home's colliders return on this recovery tick.",
    },
    dropOrphanedPacks: {
        periodSeconds: 1,
        offsetSeconds: 0,
        reason: "Removing an orphaned crate clears its collider and releases its loot.",
    },
    keepGroups: {
        periodSeconds: 1,
        offsetSeconds: 0,
        reason: "Commits held joins and passes the lead, changing a group's permissions.",
    },
    giveHammers: {
        periodSeconds: 1,
        offsetSeconds: 0,
        reason: "Gives a tool to the live bag, competing for capacity with other grants.",
    },
    dropRetiredStacks: {
        periodSeconds: 1,
        offsetSeconds: 0,
        reason: "Converts old resin before the stored ember pass banks what it made.",
    },
    moveStoredEmbers: {
        periodSeconds: 1,
        offsetSeconds: 0,
        reason: "Banks converted resin and stored embers on the same tick.",
    },
    refundRetiredOrders: {
        periodSeconds: 1,
        offsetSeconds: 0,
        reason: "Refunds compete with other bag writes for capacity.",
    },
    payPineOwed: {
        periodSeconds: 1,
        offsetSeconds: 0,
        reason: "A return at the expiration boundary can decide whether a debt pays.",
    },
    packDryHomes: {
        periodSeconds: 2,
        offsetSeconds: 0,
        reason: "A returning member or fuel deposit can change whether the home packs.",
    },
    //  Off the zero tick, where the dry pack and the 0.25 s passes run.
    packHomesForRoom: { periodSeconds: 10, offsetSeconds: 0.35 },

    // Not moved here. The two Deep look grids take their phase from the body.
    // night/siege.ts has no fixed isEvery scan at this head.
    lookIdleDeep: {
        periodSeconds: 0.2,
        offsetSeconds: 0,
        reason: "deep/population.ts, staggered by entity ID.",
    },
    lookIdleGuards: {
        periodSeconds: 0.5,
        offsetSeconds: 0,
        reason: "deep/population.ts, staggered by entity ID.",
    },
    lookChasingGuards: {
        periodSeconds: 0.5,
        offsetSeconds: 0,
        reason: "deep/population.ts.",
    },
    tendDeepCells: {
        periodSeconds: 0.5,
        offsetSeconds: 0,
        reason: "deep/population.ts.",
    },
} as const satisfies Readonly<Record<string, RoomCadence>>;

type ShiftedScan = {
    [
        Name in keyof typeof roomCadences
    ]: (typeof roomCadences)[Name]["offsetSeconds"] extends 0 ? never : Name;
}[keyof typeof roomCadences];

/** Whether this scan is due on its fixed game-time grid. */
export function isRoomScanDue(
    step: Pick<SystemStep, "world" | "tick">,
    name: ShiftedScan,
) {
    const cadence = roomCadences[name];
    return isEvery(step, cadence.periodSeconds, cadence);
}
