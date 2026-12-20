import {
    createQuery,
    definePrefab,
    defineTrait,
    readEach,
    Reach,
    setTrait,
    type Authority,
    Relevance,
    type DeepReadonly,
    type Entity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import type { LanternLevel } from "../lantern/lantern";
import type { Spark } from "../lantern/sparks";
import type { NightDifficulty } from "../night/difficulty";
import type { MemberStamp } from "./roster";

//  The group: the players who share one home lantern, its level and
//  everything they build, as the design page's "The group" says. A
//  group is one entity in the world's record, which outlives its home, so a
//  group whose land returned plants again at its old level. Its record
//  splits by who reads it: `GroupTrait` on every page, since every
//  lantern's light reads its group's level, and `GroupRosterTrait` on the
//  room alone, since its stamps say when a base stands empty.
//  ponytail: the game's own group, ahead of the engine's groups() plugin
//  its design page lays out; the plugin's GroupSource.WorldRecord takes
//  this record over once it lands.

/** A group's public record: its level and sparks, its bell, its leader
 *  and members, and its setting. Every page holds it. */
export const GroupTrait = defineTrait(
    "group",
    () => ({
        /** The group's own id, which never changes: its founder's player
         *  id and the second it was founded. Empty for a fixture's group. */
        id: "",
        /** The group's level, its home's: one level a night held. */
        level: 1 as LanternLevel,
        /** The sparks the group holds, oldest first. Rises to 4, 7,
         *  10, and 12 each spend one. */
        sparks: [] as Spark[],
        /** Whether the group's bell has called a night, held or lost: the
         *  first night's gate holds only before it (`src/lantern/bell.ts`). */
        hasRung: false,
        /** The night its bell was last rung on, by the night's number, or
         *  -1 before it ever was: the night's siege starts from it. */
        bellNight: -1,
        /** Nights the group held, the first included. */
        heldNights: 0,
        /** The hardest difficulty the group held each night at, by the
         *  night's level, where it held one above standard: hard opens on
         *  a night held at standard, and extreme on one held at hard. */
        heldDifficulties: {} as Record<string, NightDifficulty>,
        /** Unix seconds the group last held a rising night and a replay
         *  at, or -1: from the night to level 4 the later of the two
         *  holds the next night, either, to the world's nightfall after
         *  it. Below level 4 the replay's alone holds the next replay, and
         *  a rise never waits. A lost night stamps neither. */
        riseHeldAtSeconds: -1,
        replayHeldAtSeconds: -1,
        /** Unix seconds the bell rests until after a lost night from
         *  level 4, or -1: the lantern dims and the bell is refused till
         *  then (`src/night/rest.ts`). */
        restEndsAtSeconds: -1,
        /** The leader's player id; empty for a fixture's group, which a
         *  scene places and nobody leads. */
        leader: "",
        /** Every member's player id in the order they joined, the leader
         *  among them. */
        members: [] as string[],
        /** Whether every member's invitation brings membership; only the
         *  leader's does otherwise. */
        memberInvitesJoin: false,
    }),
    {
        types: {
            level: "uint8",
            bellNight: "int32",
            heldNights: "uint32",
            riseHeldAtSeconds: "float64",
            replayHeldAtSeconds: "float64",
            restEndsAtSeconds: "float64",
        },
    },
);

/** A group's public record, as `GroupTrait` holds it. */
export type GroupRecord = DeepReadonly<TraitRecord<typeof GroupTrait>>;

/** Whether the group belongs to a fixture. A home whose last member left
 *  still has its own ID. */
export const isFixtureGroup = ({
    id,
    members,
}: Pick<GroupRecord, "id" | "members">) => id === "" && members.length === 0;

/** A change to a group's public record, its lists plain arrays. */
export type GroupChange = Partial<{
    -readonly [
        Key in keyof GroupRecord
    ]: GroupRecord[Key] extends readonly (infer Item)[]
        ? Item[]
        : GroupRecord[Key];
}>;

/** Writes `change` over `group`'s public record, its lists copied, since
 *  the trait keeps a group's record as one object. */
export function setGroupRecord(
    writer: Authority,
    group: Entity,
    change: GroupChange,
) {
    const record = group.get(GroupTrait);
    if (!record) throw new Error("setGroupRecord: the entity holds no group.");
    setTrait(writer, group, GroupTrait, {
        ...record,
        members: [...record.members],
        sparks: [...record.sparks],
        heldDifficulties: { ...record.heldDifficulties },
        ...change,
    });
}

/** A player the group invited to join, waiting for their answer. */
export interface GroupInvitation {
    /** The invited player's id and name. */
    player: string;
    name: string;
    /** The id of the member who sent it. */
    from: string;
    /** Unix seconds at which it was sent: it lapses `invitationSeconds`
     *  on. */
    atSeconds: number;
}

/** A player who asked to join at the home, waiting for the leader. */
export interface GroupRequest {
    player: string;
    name: string;
    /** Unix seconds at which it was asked: it lapses `requestSeconds` on, or,
     *  for a join held by a siege, it commits at the settlement. */
    atSeconds: number;
}

/** What one entry of the group's log records. */
export enum GroupLogKind {
    Founded = "founded",
    Joined = "joined",
    Left = "left",
    Removed = "removed",
    LeaderChanged = "leader-changed",
    HomePlanted = "home-planted",
    /** The home went into its lantern, by a member's hand or the room's
     *  own rule. */
    HomePacked = "home-packed",
}

/** One entry of the group's log: what happened, to whom, by whom. It
 *  undoes nothing; the leader answers a member who empties the chest by
 *  removing them. */
export interface GroupLogEntry {
    atSeconds: number;
    kind: GroupLogKind;
    /** The player it happened to. */
    player: string;
    /** The player who did it; the player themselves for a join or a
     *  leave, empty for the room's own pass of the lead. */
    by: string;
}

/** Defenders the group's record names, the newest: a bound on the
 *  world's record. */
export const defendersKept = 64;

/** Entries the log keeps, the newest: a bound on the world's record. */
export const groupLogLength = 32;

/** A group's record on the room alone: each member's stamps, the
 *  successor, the invitations and requests waiting, the joins a siege
 *  holds, the undo of a group of one, and the log. */
export const GroupRosterTrait = defineTrait(
    "groupRoster",
    () => ({
        /** One per member, in `GroupTrait.members`' order. */
        stamps: [] as MemberStamp[],
        /** The successor the leader named and who accepted, or "". */
        successor: "",
        /** The member the leader named who has not accepted yet, or "". */
        successorOffer: "",
        /** Unix seconds at which every member was warned the lead passes
         *  for silence, or -1; cleared when the leader is back. */
        warnedAtSeconds: -1,
        invitations: [] as GroupInvitation[],
        requests: [] as GroupRequest[],
        /** Joins accepted while the group's siege stood, which commit at
         *  its settlement. */
        heldJoins: [] as GroupRequest[],
        /** For a home of one packed as its player joined another group or
         *  left: that player, the one who may return to it; "" otherwise. */
        formerPlayer: "",
        /** Counts every change to the members, the requests and the
         *  invitations, so a command that names one by its place in a list
         *  is refused when the list changed under it. */
        revision: 0,
        log: [] as GroupLogEntry[],
        /** The player ids of every defender on a night the group held,
         *  each once, the newest `defendersKept`. */
        defenders: [] as string[],
        /** Unix seconds of the latest clean exit of a member from the
         *  world, and of the latest disconnect, or -1: when a dry home
         *  falls due to pack, as `src/lantern/due.ts` reads them. */
        cleanExitAtSeconds: -1,
        disconnectAtSeconds: -1,
    }),
    {
        reach: Reach.Authority,
        types: {
            warnedAtSeconds: "float64",
            cleanExitAtSeconds: "float64",
            disconnectAtSeconds: "float64",
            revision: "uint32",
        },
    },
);

/** A group's record on the room, as `GroupRosterTrait` holds it. */
export type GroupRosterRecord = DeepReadonly<
    TraitRecord<typeof GroupRosterTrait>
>;

/** A writable copy of `roster`, each list and entry copied, to write
 *  back whole: the trait keeps a group's record as one object. */
export function copyRoster(roster: GroupRosterRecord) {
    return {
        ...roster,
        stamps: roster.stamps.map((each) => ({ ...each })),
        invitations: roster.invitations.map((each) => ({ ...each })),
        requests: roster.requests.map((each) => ({ ...each })),
        heldJoins: roster.heldJoins.map((each) => ({ ...each })),
        log: roster.log.map((each) => ({ ...each })),
        defenders: [...roster.defenders],
    };
}

/** One group in the world: no look and no place, held by every page,
 *  since every lantern's light reads its level. */
export const groupPrefab = definePrefab("group", {
    traits: [GroupTrait, GroupRosterTrait],
    relevance: Relevance.Always,
});

const groups = createQuery(GroupTrait);

/** The group `playerId` belongs to, or null: a player belongs to one
 *  group in a world. */
export function findPlayerGroup(world: World, playerId: string): Entity | null {
    let found: Entity | null = null;
    readEach(world, groups, ([record], group) => {
        if (found === null && record.members.includes(playerId)) found = group;
    });
    return found;
}

const rosters = createQuery(GroupTrait, GroupRosterTrait);

/** `player`'s old group, the home of one they left, packed, which waits
 *  for their return with no time limit, or null. The room alone holds a
 *  group's roster. */
export function findFormerGroup(world: World, player: string): Entity | null {
    let found: Entity | null = null;
    readEach(world, rosters, ([record, roster], group) => {
        if (roster.formerPlayer === player && record.members.length === 0)
            found = group;
    });
    return found;
}

/** The group whose home is `playerId`'s: the group that lists them, or,
 *  where none does, the old group whose packed home waits for them. */
export function findHomeGroup(world: World, playerId: string): Entity | null {
    return findPlayerGroup(world, playerId) ?? findFormerGroup(world, playerId);
}

/** The lantern level `playerId`'s own pay reads, the depth's kit and wood
 *  it picks: their home's group's, or 1 for a player with neither a group
 *  nor a home waiting for them. */
export function readHomeLevel(world: World, playerId: string): number {
    return Math.max(
        1,
        findHomeGroup(world, playerId)?.get(GroupTrait)?.level ?? 1,
    );
}

/** The key a player's group's records are kept by: its id, or a
 *  fixture's, which a scene places with none, or the player's own for a
 *  player in no group. */
export function readGroupKey(world: World, playerId: string): string {
    const group = findPlayerGroup(world, playerId);
    if (!group) return `player:${playerId}`;
    return group.get(GroupTrait)?.id || "fixture";
}

/** Whether `playerId` is a member of `group`. */
export function isGroupMember(group: Entity | null, playerId: string): boolean {
    return group?.get(GroupTrait)?.members.includes(playerId) ?? false;
}

/** The group whose id is `id` on `world`, or null. */
export function findGroupById(world: World, id: string): Entity | null {
    let found: Entity | null = null;
    if (id === "") return found;
    readEach(world, groups, ([record], group) => {
        if (record.id === id) found = group;
    });
    return found;
}
