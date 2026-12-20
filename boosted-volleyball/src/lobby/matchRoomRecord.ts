import {
    defineTrait,
    isPlayer,
    readPlayerId,
    setTrait,
    type AuthoritativeStep,
    type TraitRecord,
    Reach,
    type Entity,
    type MatchStanding,
    type World,
} from "@spawnite/engine/core";
import { Side } from "../rules/sides";

//  The match's room record alone, with no import of the game's own: the
//  tuning and the arena read it to refuse what would rebuild the ball or
//  the court under a match, and the ball imports the tuning.

/** The match's mode, independent of the room it plays in. */
export enum MatchMode {
    Casual = "casual",
    Ranked = "ranked",
    Private = "private",
}

/** The private roster's bot tier. Standard is labeled Casual on the page. */
export enum PrivateBotSkill {
    Rookie = "rookie",
    Standard = "standard",
    Pro = "pro",
}

export enum PrivateMatchRefusal {
    NotLeader = "not-leader",
    NotMember = "not-member",
    NotSetup = "not-setup",
    Busy = "busy",
    Searching = "searching",
    MemberAway = "member-away",
    SideFull = "side-full",
    StaleEpoch = "stale-epoch",
    NoContest = "no-contest",
}

export const PrivateMatchTrait = defineTrait(
    "courtPrivateMatch",
    () => ({
        sideByPlayerId: {} as Record<string, Side>,
        botSkill: PrivateBotSkill.Standard,
        contestEpoch: 0,
        leftPlayerIds: [] as string[],
    }),
    { reach: Reach.Everyone },
);

/** Where the match's room stands. */
export enum MatchRoomPhase {
    /** The matched groups arrive until the engine releases assembly. */
    Assembling = "assembling",
    /** The match plays. */
    Playing = "playing",
    /** The match ended and its results deadline passed. Players may still
     *  be searching, returning or waiting to retry a return. */
    Home = "home",
}

/** The match's room record, on an entity of its own that every page
 *  reads: its phase, whether the lobby plays it on its own court, the
 *  players it started with by id and name, whether its result is
 *  written, and where the rated result stands. */
export const MatchRoomTrait = defineTrait("courtMatchRoom", newMatchRoom, {
    reach: Reach.Everyone,
});

/** A match room record as it starts. */
export function newMatchRoom() {
    return {
        phase: MatchRoomPhase.Assembling,
        isInPlace: false,
        mode: MatchMode.Casual,
        startedIds: [] as string[],
        startedNames: [] as string[],
        hasResult: false,
        /** The rated result's last request, 0 for a match that rates
         *  nobody. */
        resultRequest: 0,
        /** Where the rated result stands, a `ReportState`. */
        resultState: "",
    };
}

export type MatchRoomRecord = ReturnType<typeof newMatchRoom>;

/** The ranked queue's name, as a match names the queue that formed it. */
export const rankedQueueName = "ranked";

/** The original ranked standings, kept on the room alone until its
 *  first answer. Presence of this record permits one fresh request on
 *  an unavailable answer. Neither the standings nor retry budget reach
 *  a page. */
export const PendingRankedReportTrait = defineTrait(
    "courtPendingRankedReport",
    () => ({ standings: [] as MatchStanding[] }),
    { reach: Reach.Authority },
);

/** The match's room record entity, or undefined where none plays. */
export function findMatchRoom(world: World): Entity | undefined {
    return world.queryFirst(MatchRoomTrait);
}

export type PrivateMatchRecord = TraitRecord<typeof PrivateMatchTrait>;

export function findPrivateMatch(world: World) {
    return world.queryFirst(PrivateMatchTrait);
}

export function readPrivateMatch(world: World) {
    return findPrivateMatch(world)?.get(PrivateMatchTrait);
}

export function isPrivateMatch(world: World): boolean {
    return (
        findMatchRoom(world)?.get(MatchRoomTrait)?.mode === MatchMode.Private
    );
}

export function isOutOfPrivateContest(world: World, player: Entity): boolean {
    return (
        isPrivateMatch(world) &&
        isPlayer(player) &&
        (readPrivateMatch(world)?.leftPlayerIds.includes(
            readPlayerId(player),
        ) ??
            false)
    );
}

interface PrivateMatchWrite {
    record: Entity;
    change: Partial<PrivateMatchRecord>;
}

export function writePrivateMatch(
    step: AuthoritativeStep,
    { record, change }: PrivateMatchWrite,
) {
    const previous = record.get(PrivateMatchTrait);
    if (!previous) return;
    setTrait(step, record, PrivateMatchTrait, {
        ...previous,
        ...change,
        sideByPlayerId: {
            ...(change.sideByPlayerId ?? previous.sideByPlayerId),
        },
        leftPlayerIds: [...(change.leftPlayerIds ?? previous.leftPlayerIds)],
    });
}
