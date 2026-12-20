import {
    createQuery,
    destroy,
    DownedTrait,
    findCharacter,
    measureLength,
    onTransactionEnd,
    readEach,
    readPlayerId,
    readPlayerName,
    readPlayers,
    setTrait,
    spawn,
    teleport,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
    type World,
} from "@spawnite/engine/core";
import {
    findGroupHome,
    LanternTrait,
    reservationRadius,
    type LanternLevel,
} from "../lantern/lantern";
import { packHome, PackTrigger } from "../lantern/pack";
import {
    DormantHomeTrait,
    findDormantHome,
    readDormantEntries,
} from "../home/dormant";
import { markWakingHome } from "../home/returning";
import {
    compactStacks,
    findPackedLantern,
    PackedLanternTrait,
} from "../lantern/packed";
import { readPineStand, refreshHomeRespawn } from "../deep/knockout";
import { isBellHeld, SiegeTrait } from "../night/siege";
import { returnDeposit } from "../night/setup";
import {
    copyRoster,
    findFormerGroup,
    findPlayerGroup,
    GroupLogKind,
    groupLogLength,
    groupPrefab,
    GroupRosterTrait,
    GroupTrait,
    setGroupRecord,
    type GroupLogEntry,
    type GroupRecord,
    type GroupRosterRecord,
} from "./group";
import {
    findActingLeader,
    findSuccessor,
    groupCap,
    invitationSeconds,
    requestSeconds,
    type MemberStamp,
} from "./roster";

//  The group's membership, written on the room: founding a group of one by
//  planting, invitations, requests at the home, one-write joins, leaving,
//  removal and the lead's passing, as the design page's "Joining and
//  leaving" and "The leader" say. Each change lands in one write with its
//  log entry, so a restart never applies it twice.

/** Why a group's command is refused. */
export enum GroupRefusal {
    /** The player belongs to no group, or not to that one. */
    NotInGroup = "not-in-group",
    /** It is the leader's call, or the acting leader's while the leader is
     *  away. */
    NotLeader = "not-leader",
    /** The player is a member of that group already. */
    AlreadyMember = "already-member",
    /** The group holds its eight members, offline members counted. */
    GroupFull = "group-full",
    /** The group's siege stands, from the bell to its settlement. */
    SiegeInProgress = "siege-in-progress",
    /** No invitation from that group waits for the player. */
    NoInvitation = "no-invitation",
    /** The player stands in the light of no other group's home. */
    NoHome = "no-home",
    /** The list the command named a place in changed under it. */
    RosterChanged = "roster-changed",
    /** The entity named is no player in the room. */
    NotAPlayer = "not-a-player",
    /** The leader named nobody successor for the player to accept. */
    NoOffer = "no-offer",
    /** The group's invitations or requests waiting are at their cap. */
    TooManyWaiting = "too-many-waiting",
    /** The leader is never removed, and is named nobody's successor. */
    Leader = "leader",
    /** The player lies knocked out, and the change would pack the home of
     *  one their respawn is. */
    Downed = "downed",
    /** The player who asked lies knocked out, and their join would pack
     *  their home of one: answer once they stand. */
    JoinerDowned = "joiner-downed",
    /** The last member cannot leave until the saved home can pack. */
    UnreadableHome = "unreadable-home",
    /** The asker cannot pack their own home before joining. */
    JoinerHomeUnreadable = "joiner-home-unreadable",
}

/** A group of one cannot abandon a home whose record cannot pack. */
function hasUnreadableHome(world: World, group: Entity): boolean {
    if (group.get(GroupTrait)?.members.length !== 1) return false;
    const home = findGroupHome(world, group);
    const record = home && findDormantHome(world, home);
    return Boolean(record && !readDormantEntries(world, record));
}
/** Invitations, and requests, a group keeps waiting at once. */
export const offersCap = groupCap;

/** `Record` writable, its lists mutable copies. */
type Writable<Record> = {
    -readonly [Key in keyof Record]: Record[Key] extends readonly (infer Item)[]
        ? Item[]
        : Record[Key];
};

/** `group`'s public record. */
function readGroup(group: Entity): GroupRecord {
    const record = group.get(GroupTrait);
    if (!record) throw new Error("readGroup: the entity holds no group.");
    return record;
}

/** `group`'s record on the room. */
export function readRoster(group: Entity): GroupRosterRecord {
    const roster = group.get(GroupRosterTrait);
    if (!roster) throw new Error("readRoster: the entity holds no group.");
    return roster;
}

/** Writes `change` over `group`'s record on the room, its lists copied,
 *  and counts the change in its revision where `isRevised`. */
function writeRoster(
    step: AuthoritativeStep,
    group: Entity,
    change: Partial<Writable<GroupRosterRecord>>,
    isRevised = true,
) {
    const roster = readRoster(group);
    setTrait(step, group, GroupRosterTrait, {
        ...copyRoster(roster),
        revision: roster.revision + (isRevised ? 1 : 0),
        ...change,
    });
}

/** `list` without `player`'s entry, each entry copied. */
function without<Item extends { player: string }>(
    list: readonly Item[],
    player: string,
): Item[] {
    return list
        .filter((each) => each.player !== player)
        .map((each) => ({ ...each }));
}

/** `group`'s log with `entries` added, the oldest dropped past
 *  `groupLogLength`. */
function withLog(group: Entity, ...entries: GroupLogEntry[]): GroupLogEntry[] {
    return [
        ...readRoster(group).log.map((each) => ({ ...each })),
        ...entries,
    ].slice(-groupLogLength);
}

/** Adds `entry` to `group`'s log. */
export function addGroupLog(
    step: AuthoritativeStep,
    group: Entity,
    entry: GroupLogEntry,
) {
    writeRoster(step, group, { log: withLog(group, entry) }, false);
}

/** Who decides for `group` at `nowSeconds`: the leader, or the acting
 *  leader while the leader is away; null for nobody, as a fixture's group
 *  with no members. */
export function readActingLeader(
    group: Entity,
    nowSeconds: number,
): string | null {
    const record = group.get(GroupTrait);
    const roster = group.get(GroupRosterTrait);
    if (!record || !roster || record.leader === "") return null;
    return findActingLeader(
        record.leader,
        roster.stamps,
        nowSeconds,
        roster.successor,
    );
}

/** Whether the player of `playerId` decides for `group` at `nowSeconds`. */
export function isDecider(
    group: Entity,
    playerId: string,
    nowSeconds: number,
): boolean {
    return readActingLeader(group, nowSeconds) === playerId;
}

const sieges = createQuery(SiegeTrait);

/** Whether `group`'s siege stands, from its call to its settlement: the
 *  roster and the leader the night settles to stay as they were. */
export function isGroupCalling(world: World, group: Entity): boolean {
    let calling = false;
    readEach(world, sieges, ([siege]) => {
        if (
            !siege.isSettled &&
            siege.lantern?.get(LanternTrait)?.group === group
        )
            calling = true;
    });
    return calling;
}

/** Whether a night of `group`'s has ended but still draws its column
 *  back at `nowSeconds`, as `isBellHeld` reads it. */
export function isGroupNightLeaving(
    world: World,
    group: Entity,
    nowSeconds: number,
): boolean {
    let leaving = false;
    readEach(world, sieges, ([siege]) => {
        if (
            siege.lantern?.get(LanternTrait)?.group === group &&
            isBellHeld(siege, nowSeconds)
        )
            leaving = true;
    });
    return leaving;
}

/** Who a membership change names: a player's id and name. */
export interface GroupPlayer {
    player: string;
    name: string;
}

/** A member's stamps from `nowSeconds`. */
function stampFrom({ player, name }: GroupPlayer, nowSeconds: number) {
    return {
        player,
        name,
        joinedAtSeconds: nowSeconds,
        activeAtSeconds: nowSeconds,
    } satisfies MemberStamp;
}

/** Founds a group of one for `founder` at `nowSeconds`, its leader, at
 *  level 1, as planting a home does for a player in no group and with no
 *  old group to return to. */
export function foundGroup(
    step: AuthoritativeStep,
    founder: GroupPlayer,
    nowSeconds: number,
): Entity {
    dropWaitingJoins(step, founder.player, null);
    return spawn(step, groupPrefab, {
        traits: [
            GroupTrait({
                id: `${founder.player}@${nowSeconds}`,
                level: 1,
                sparks: [],
                hasRung: false,
                bellNight: -1,
                heldNights: 0,
                heldDifficulties: {},
                riseHeldAtSeconds: -1,
                replayHeldAtSeconds: -1,
                restEndsAtSeconds: -1,
                leader: founder.player,
                members: [founder.player],
                memberInvitesJoin: false,
            }),
            GroupRosterTrait({
                stamps: [stampFrom(founder, nowSeconds)],
                successor: "",
                successorOffer: "",
                warnedAtSeconds: -1,
                invitations: [],
                requests: [],
                heldJoins: [],
                formerPlayer: "",
                revision: 0,
                defenders: [],
                cleanExitAtSeconds: -1,
                disconnectAtSeconds: -1,
                log: [
                    {
                        atSeconds: nowSeconds,
                        kind: GroupLogKind.Founded,
                        player: founder.player,
                        by: founder.player,
                    },
                ],
            }),
        ],
    });
}

/** Spawns a group with no members that nobody leads, at `level`: a
 *  fixture's, which a scene places and anyone rings. */
export function spawnFixtureGroup(
    step: AuthoritativeStep,
    level: LanternLevel = 1,
): Entity {
    return spawn(step, groupPrefab, {
        traits: [
            GroupTrait({
                id: "",
                level,
                sparks: [],
                //  A fixture's bell is anyone's, and no first hour gates it.
                hasRung: true,
                bellNight: -1,
                heldNights: 0,
                heldDifficulties: {},
                riseHeldAtSeconds: -1,
                replayHeldAtSeconds: -1,
                restEndsAtSeconds: -1,
                leader: "",
                members: [],
                memberInvitesJoin: false,
            }),
        ],
    });
}

const groups = createQuery(GroupTrait, GroupRosterTrait);

/** Every group on `world`, for the room's sweeps. */
export function listGroups(world: World): Entity[] {
    const found: Entity[] = [];
    readEach(world, groups, (_, group) => found.push(group));
    return found;
}

const lanterns = createQuery(LanternTrait);

/** Every lantern of `group`. */
export function listGroupLanterns(world: World, group: Entity): Entity[] {
    const found: Entity[] = [];
    readEach(world, lanterns, ([record], lantern) => {
        if (record.group === group) found.push(lantern);
    });
    return found;
}

/** Packs the home of the group of one `group`, whose player `player` is
 *  joining another group or leaving it: everything goes into its lantern,
 *  the land is free at once, and the group waits for that player alone.
 *  A group that holds nothing then is left to end, as it was. */
function packGroupOfOne(
    step: AuthoritativeStep,
    group: Entity,
    player: string,
) {
    const home = findGroupHome(step.world, group);
    if (home) packHome(step, home, PackTrigger.Left, player);
    if (!findPackedLantern(step.world, group)) return;
    //  One returning right, never two: a second old group folds into the
    //  higher level's, the newer on a tie, so only a level and history go.
    const other = findFormerGroup(step.world, player);
    //  An old group that still stands a home, as one saved before the pack,
    //  packs it first, so the two records fold whole.
    const otherHome = other && findGroupHome(step.world, other);
    const isOtherPacked =
        !otherHome ||
        !("refusal" in packHome(step, otherHome, PackTrigger.Left, player));
    //  An old home that cannot pack now, as one whose night is on, is left
    //  as it stands: this home waits beside it, and nothing is lost.
    if (!isOtherPacked) {
        writeRoster(step, group, { formerPlayer: player }, false);
        return;
    }
    const isKept =
        !other ||
        (group.get(GroupTrait)?.level ?? 1) >=
            (other.get(GroupTrait)?.level ?? 1);
    const kept = isKept ? group : other;
    const folded = isKept ? other : group;
    if (folded) foldOldGroup(step, folded, kept);
    writeRoster(step, kept, { formerPlayer: player }, false);
}

/** Moves everything `folded`, an old group, holds into `kept`, the
 *  player's one old group, and ends `folded`: its packed lantern's
 *  stacks and its unspent sparks. Its level, its nights and its log go
 *  with it. */
function foldOldGroup(step: AuthoritativeStep, folded: Entity, kept: Entity) {
    const from = findPackedLantern(step.world, folded);
    const into = findPackedLantern(step.world, kept);
    const fromRecord = from?.get(PackedLanternTrait);
    const intoRecord = into?.get(PackedLanternTrait);
    if (from && into && fromRecord && intoRecord) {
        setTrait(step, into, PackedLanternTrait, {
            group: kept,
            outAtSeconds: Math.max(
                intoRecord.outAtSeconds,
                fromRecord.outAtSeconds,
            ),
            stacks: compactStacks([...intoRecord.stacks, ...fromRecord.stacks]),
        });
        destroy(step, from);
    } else if (from && fromRecord)
        //  The kept group holds none yet: the folded one's becomes its.
        setTrait(step, from, PackedLanternTrait, {
            group: kept,
            outAtSeconds: fromRecord.outAtSeconds,
            stacks: fromRecord.stacks.map((stack) => structuredClone(stack)),
        });
    const sparks = folded.get(GroupTrait)?.sparks ?? [];
    if (sparks.length > 0)
        setGroupRecord(step, kept, {
            sparks: [...(kept.get(GroupTrait)?.sparks ?? []), ...sparks],
        });
    writeRoster(step, folded, { formerPlayer: "" }, false);
    returnDeposit(step, folded);
    destroy(step, folded);
}

/** Takes `former`, the home of one `returner` left, back for them: the
 *  player leads it again at its level, and plants its packed lantern. */
function takeBackGroupOfOne(
    step: AuthoritativeStep,
    former: Entity,
    returner: GroupPlayer,
    nowSeconds: number,
) {
    setGroupRecord(step, former, {
        leader: returner.player,
        members: [returner.player],
    });
    writeRoster(step, former, {
        stamps: [stampFrom(returner, nowSeconds)],
        formerPlayer: "",
        successor: "",
        successorOffer: "",
        log: withLog(former, {
            atSeconds: nowSeconds,
            kind: GroupLogKind.Joined,
            player: returner.player,
            by: returner.player,
        }),
    });
    dropWaitingJoins(step, returner.player, former);
}

/** Puts `player`, in no group, back in the old group they left, as a
 *  planting does first: answers that group, or null where none waits. */
export function returnToOldGroup(
    step: AuthoritativeStep,
    player: PlayerEntity,
    nowSeconds: number,
): Entity | null {
    const id = readPlayerId(player);
    const former = findFormerGroup(step.world, id);
    if (!former || findPlayerGroup(step.world, id)) return null;
    takeBackGroupOfOne(
        step,
        former,
        { player: id, name: readPlayerName(player) },
        nowSeconds,
    );
    return former;
}

/** `player`'s group, or for a player in no group the old group they left
 *  where one waits for them, else a new group they lead: what a planting
 *  plants for, and what an invitation from a player in no group founds, a
 *  party with no home whose first member to plant makes it. */
export function findOrFoundGroup(
    step: AuthoritativeStep,
    player: PlayerEntity,
    nowSeconds: number,
): Entity {
    const id = readPlayerId(player);
    return (
        findPlayerGroup(step.world, id) ??
        returnToOldGroup(step, player, nowSeconds) ??
        foundGroup(
            step,
            { player: id, name: readPlayerName(player) },
            nowSeconds,
        )
    );
}

/** Ends every old group that waits for `player`, its packed lantern and
 *  crates with it, as a world does once the player's account is erased:
 *  nobody else may plant it.
 *  ponytail: the engine tells a world of no erased account, so nothing
 *  calls this in a room yet. An engine membership notice would replace it. */
export function forgetErasedPlayer(step: AuthoritativeStep, player: string) {
    for (const group of listGroups(step.world)) {
        if (group.get(GroupRosterTrait)?.formerPlayer !== player) continue;
        readEach(step.world, packs, ([record], entity) => {
            if (record.group === group) ended.push(entity);
        });
        ended.push(group);
        returnDeposit(step, group);
    }
    for (const entity of ended) destroy(step, entity);
    ended.length = 0;
}

const packs = createQuery(PackedLanternTrait);
const ended: Entity[] = [];

/** Whether the player of `player` is seated with a character knocked out. */
function isSeatedDowned(world: World, player: string): boolean {
    const seated = findSeated(world, player);
    return !!seated && !!findCharacter(world, seated)?.has(DownedTrait);
}

/** `player`'s entity among those seated in `world`, or null. */
export function findSeated(world: World, player: string): PlayerEntity | null {
    return (
        readPlayers(world).find((each) => readPlayerId(each) === player) ?? null
    );
}

/** Stands `player`'s character at the Pine where it stands inside
 *  `group`'s land, so nobody is shut inside a door they can no longer
 *  open; anywhere else it stays, cargo and all. */
function standLeaverAtPine(
    step: AuthoritativeStep,
    group: Entity,
    player: string,
) {
    const world = step.world;
    const seated = findSeated(world, player);
    const character = seated && findCharacter(world, seated);
    const feet = character?.get(TransformTrait)?.position;
    if (!character || !feet) return;
    const isInside = listGroupLanterns(world, group).some((lantern) => {
        const at = lantern.get(TransformTrait)?.position;
        const record = lantern.get(LanternTrait);
        return (
            at !== undefined &&
            record !== undefined &&
            measureLength(at.x - feet.x, at.z - feet.z) <= reservationRadius
        );
    });
    if (!isInside) return;
    teleport(step, character, {
        position: readPineStand(world),
        keepVelocity: false,
    });
}

/** What a leave or a removal records. */
export interface LeaveOptions {
    /** The player who removed the member; the member themselves for a
     *  leave. */
    by: string;
    /** Whether the member moves on to another group in the same write, so
     *  the member does not go back to an old group of theirs. */
    isSwitching?: boolean;
}

/** Takes `player` out of `group` at the clock of `step`, as a leave, a
 *  removal or a switch to another group does: access ends at once, every
 *  lantern and piece stays the group's, and a character inside the
 *  group's land stands at the Pine. A home of one packs and waits for its
 *  player, a leader's lead passes, and a player who leaves not to switch
 *  goes back to the old group that waits for them. Answers why not, or
 *  null. */
export function leaveGroup(
    step: AuthoritativeStep,
    group: Entity,
    player: string,
    { by, isSwitching = false }: LeaveOptions,
    nowSeconds: number,
): GroupRefusal | null {
    const record = group.get(GroupTrait);
    const roster = group.get(GroupRosterTrait);
    if (!record || !roster || !record.members.includes(player))
        return GroupRefusal.NotInGroup;
    if (isGroupCalling(step.world, group)) return GroupRefusal.SiegeInProgress;
    const members = record.members.filter((each) => each !== player);
    if (members.length === 0 && hasUnreadableHome(step.world, group))
        return GroupRefusal.UnreadableHome;
    //  A home of one packs as its player goes, and never under a knocked-
    //  out player, whose respawn it is.
    if (
        members.length === 0 &&
        findGroupHome(step.world, group) &&
        isSeatedDowned(step.world, player)
    )
        return GroupRefusal.Downed;
    const leaver = roster.stamps.find((stamp) => stamp.player === player);
    const entries: GroupLogEntry[] = [
        {
            atSeconds: nowSeconds,
            kind: by === player ? GroupLogKind.Left : GroupLogKind.Removed,
            player,
            by,
        },
    ];
    let leader = record.leader;
    if (leader === player && members.length > 0) {
        //  The named successor, or the longest-standing active member, or
        //  with nobody active the longest-standing member: a group with
        //  members is never left without a leader.
        leader =
            findSuccessor(roster.stamps, nowSeconds, {
                named: roster.successor,
                leaving: player,
            }) ?? members[0];
        entries.push({
            atSeconds: nowSeconds,
            kind: GroupLogKind.LeaderChanged,
            player: leader,
            by: "",
        });
    }
    const isGone = (id: string) => id === player || id === leader;
    setGroupRecord(step, group, { leader, members });
    writeRoster(step, group, {
        stamps: without(roster.stamps, player),
        successor: isGone(roster.successor) ? "" : roster.successor,
        successorOffer: isGone(roster.successorOffer)
            ? ""
            : roster.successorOffer,
        invitations: roster.invitations
            .filter((each) => each.from !== player)
            .map((each) => ({ ...each })),
        log: withLog(group, ...entries),
    });
    if (members.length === 0) packGroupOfOne(step, group, player);
    standLeaverAtPine(step, group, player);
    if (!isSwitching) {
        const former = findFormerGroup(step.world, player);
        if (former && former !== group)
            takeBackGroupOfOne(
                step,
                former,
                { player, name: leaver?.name ?? "" },
                nowSeconds,
            );
        repointRespawn(step, player);
    }
    return null;
}

/** Points `player`'s next respawn at their group's home as it now
 *  stands, where the player is seated: a knockout pointed it before a
 *  change of group, and a former group's doors no longer open. */
function repointRespawn(step: AuthoritativeStep, player: string) {
    const seated = findSeated(step.world, player);
    if (seated) refreshHomeRespawn(step, step.world, seated);
}

/** Takes `player`'s requests and held joins off every group but `kept`,
 *  as the player chose a group: a join a siege held or a request answered
 *  later never overrides a later choice. */
export function dropWaitingJoins(
    step: AuthoritativeStep,
    player: string,
    kept: Entity | null,
) {
    for (const group of listGroups(step.world)) {
        if (group === kept) continue;
        const roster = group.get(GroupRosterTrait);
        if (
            !roster ||
            (!roster.requests.some((each) => each.player === player) &&
                !roster.heldJoins.some((each) => each.player === player))
        )
            continue;
        writeRoster(step, group, {
            requests: without(roster.requests, player),
            heldJoins: without(roster.heldJoins, player),
        });
    }
}

/** What a join answers: null where it landed, `held` where the group's
 *  siege holds it until the settlement, or why not. */
export type JoinResult = GroupRefusal | "held" | null;

/** Finds the sleeping home whose first present member is joining. */
function findHomeActivatedByJoin(
    world: World,
    group: Entity,
    joining: string,
    members: readonly string[],
): Entity | null {
    const lantern = findGroupHome(world, group);
    if (!lantern) return null;
    const pieces = findDormantHome(world, lantern)?.get(
        DormantHomeTrait,
    )?.pieces;
    if (!Array.isArray(pieces) || pieces.length === 0) return null;
    const seated: readonly string[] = readPlayers(world).map(readPlayerId);
    return seated.includes(joining) &&
        !members.some((member) => seated.includes(member))
        ? lantern
        : null;
}

/** Moves `joiner` into `group` in one write at the clock of `step`: it
 *  checks the cap, both groups' sieges and the player's group, then leaves
 *  the old group as a leave does and joins the new one, so a join that
 *  fails leaves the old membership whole. A join while `group`'s siege
 *  stands is held, and commits at its settlement. */
export function joinGroup(
    step: AuthoritativeStep,
    group: Entity,
    joiner: GroupPlayer,
    nowSeconds: number,
): JoinResult {
    const record = readGroup(group);
    const roster = readRoster(group);
    const { player } = joiner;
    if (record.members.includes(player)) return GroupRefusal.AlreadyMember;
    //  A join a siege holds keeps its seat, so the settlement never finds
    //  the group full.
    const held = roster.heldJoins.filter((each) => each.player !== player);
    if (record.members.length + held.length >= groupCap)
        return GroupRefusal.GroupFull;
    const old = findPlayerGroup(step.world, player);
    if (old && isGroupCalling(step.world, old))
        return GroupRefusal.SiegeInProgress;
    if (old && hasUnreadableHome(step.world, old))
        return GroupRefusal.UnreadableHome;
    if (
        old?.get(GroupTrait)?.members.length === 1 &&
        findGroupHome(step.world, old) &&
        isSeatedDowned(step.world, player)
    )
        return GroupRefusal.Downed;
    if (isGroupCalling(step.world, group)) {
        writeRoster(step, group, {
            invitations: without(roster.invitations, player),
            requests: without(roster.requests, player),
            heldJoins: [
                ...without(roster.heldJoins, player),
                { ...joiner, atSeconds: nowSeconds },
            ],
        });
        dropWaitingJoins(step, player, group);
        return "held";
    }
    if (old) {
        const refused = leaveGroup(
            step,
            old,
            player,
            { by: player, isSwitching: true },
            nowSeconds,
        );
        if (refused) return refused;
    }
    const returning = findHomeActivatedByJoin(
        step.world,
        group,
        player,
        record.members,
    );
    setGroupRecord(step, group, { members: [...record.members, player] });
    writeRoster(step, group, {
        stamps: [
            ...readRoster(group).stamps.map((each) => ({ ...each })),
            stampFrom(joiner, nowSeconds),
        ],
        invitations: without(roster.invitations, player),
        requests: without(roster.requests, player),
        heldJoins: without(roster.heldJoins, player),
        log: withLog(group, {
            atSeconds: nowSeconds,
            kind: GroupLogKind.Joined,
            player,
            by: player,
        }),
    });
    dropWaitingJoins(step, player, group);
    repointRespawn(step, player);
    if (returning) {
        const publish = () => markWakingHome(step.world, returning);
        if (!onTransactionEnd(step.world, { applied: publish })) publish();
    }
    return null;
}

/** Hands `group`'s lead to the member `to` at `nowSeconds`, logged as done
 *  by `by`: empty for the room's own pass for silence. */
export function passLead(
    step: AuthoritativeStep,
    group: Entity,
    to: string,
    by: string,
    nowSeconds: number,
) {
    const roster = readRoster(group);
    setGroupRecord(step, group, { leader: to });
    writeRoster(step, group, {
        successor: roster.successor === to ? "" : roster.successor,
        successorOffer:
            roster.successorOffer === to ? "" : roster.successorOffer,
        warnedAtSeconds: -1,
        log: withLog(group, {
            atSeconds: nowSeconds,
            kind: GroupLogKind.LeaderChanged,
            player: to,
            by,
        }),
    });
}

/** Invites `invitee` into `group` from the member `from` at `nowSeconds`:
 *  the leader's invitation, the acting leader's, or any member's where the
 *  leader lets members' invitations bring membership. One waits per
 *  player, for `invitationSeconds`. */
export function inviteToGroup(
    step: AuthoritativeStep,
    group: Entity,
    from: string,
    invitee: GroupPlayer,
    nowSeconds: number,
): GroupRefusal | null {
    const record = readGroup(group);
    const roster = readRoster(group);
    if (!record.members.includes(from)) return GroupRefusal.NotInGroup;
    if (!record.memberInvitesJoin && !isDecider(group, from, nowSeconds))
        return GroupRefusal.NotLeader;
    if (record.members.includes(invitee.player))
        return GroupRefusal.AlreadyMember;
    if (record.members.length >= groupCap) return GroupRefusal.GroupFull;
    //  A lapsed invitation the sweep has not dropped yet holds no place.
    const others = without(roster.invitations, invitee.player).filter(
        (each) => nowSeconds < each.atSeconds + invitationSeconds,
    );
    if (others.length >= offersCap) return GroupRefusal.TooManyWaiting;
    writeRoster(step, group, {
        invitations: [...others, { ...invitee, from, atSeconds: nowSeconds }],
    });
    return null;
}

/** Whether an invitation from `group` waits for `player` at `nowSeconds`. */
export function isInvited(
    group: Entity,
    player: string,
    nowSeconds: number,
): boolean {
    return (
        group
            .get(GroupRosterTrait)
            ?.invitations.some(
                (each) =>
                    each.player === player &&
                    nowSeconds < each.atSeconds + invitationSeconds,
            ) ?? false
    );
}

/** Accepts `group`'s invitation for `joiner`: the join, or why not. */
export function acceptInvitation(
    step: AuthoritativeStep,
    group: Entity,
    joiner: GroupPlayer,
    nowSeconds: number,
): JoinResult {
    if (!isInvited(group, joiner.player, nowSeconds))
        return GroupRefusal.NoInvitation;
    return joinGroup(step, group, joiner, nowSeconds);
}

/** Declines, or revokes, `player`'s invitation from `group`. */
export function dropInvitation(
    step: AuthoritativeStep,
    group: Entity,
    player: string,
) {
    const roster = readRoster(group);
    if (!roster.invitations.some((each) => each.player === player)) return;
    writeRoster(step, group, {
        invitations: without(roster.invitations, player),
    });
}

/** Asks to join `group` for `asker` at `nowSeconds`, as a player at its
 *  home does: it waits up to 7 days for the leader. */
export function requestToJoin(
    step: AuthoritativeStep,
    group: Entity,
    asker: GroupPlayer,
    nowSeconds: number,
): GroupRefusal | null {
    const record = readGroup(group);
    const roster = readRoster(group);
    if (record.leader === "") return GroupRefusal.NoHome;
    if (record.members.includes(asker.player))
        return GroupRefusal.AlreadyMember;
    if (record.members.length >= groupCap) return GroupRefusal.GroupFull;
    const others = without(roster.requests, asker.player);
    if (others.length >= offersCap) return GroupRefusal.TooManyWaiting;
    writeRoster(step, group, {
        requests: [...others, { ...asker, atSeconds: nowSeconds }],
    });
    return null;
}

/** Names a place in one of a group's lists, as of the roster's revision a
 *  page read it at. */
export interface ListPlace {
    at: number;
    revision: number;
}

/** The decider's answer to `group`'s request at `place`: a yes joins the
 *  asker, a no drops the request. */
export function answerRequest(
    step: AuthoritativeStep,
    group: Entity,
    by: string,
    { at, revision, isYes }: ListPlace & { isYes: boolean },
    nowSeconds: number,
): JoinResult {
    if (!isDecider(group, by, nowSeconds)) return GroupRefusal.NotLeader;
    const roster = readRoster(group);
    const request = roster.requests[at];
    if (roster.revision !== revision || !request)
        return GroupRefusal.RosterChanged;
    if (!isYes) {
        writeRoster(step, group, {
            requests: without(roster.requests, request.player),
        });
        return null;
    }
    const joined = joinGroup(
        step,
        group,
        { player: request.player, name: request.name },
        nowSeconds,
    );
    if (joined === GroupRefusal.Downed) return GroupRefusal.JoinerDowned;
    if (joined === GroupRefusal.UnreadableHome)
        return GroupRefusal.JoinerHomeUnreadable;
    return joined;
}

/** The decider's removal of the member at `place` in `group`'s members:
 *  as a leave, logged as a removal. */
export function removeMember(
    step: AuthoritativeStep,
    group: Entity,
    by: string,
    { at, revision }: ListPlace,
    nowSeconds: number,
): GroupRefusal | null {
    if (!isDecider(group, by, nowSeconds)) return GroupRefusal.NotLeader;
    const record = readGroup(group);
    const member = record.members[at];
    if (readRoster(group).revision !== revision || member === undefined)
        return GroupRefusal.RosterChanged;
    if (member === record.leader || member === by) return GroupRefusal.Leader;
    return leaveGroup(step, group, member, { by }, nowSeconds);
}

/** The leader names the member at `place` in `group`'s members successor,
 *  who accepts with `acceptSuccession`; naming the leader clears it. */
export function nameSuccessor(
    step: AuthoritativeStep,
    group: Entity,
    by: string,
    { at, revision }: ListPlace,
): GroupRefusal | null {
    const record = readGroup(group);
    if (record.leader !== by) return GroupRefusal.NotLeader;
    const member = record.members[at];
    if (readRoster(group).revision !== revision || member === undefined)
        return GroupRefusal.RosterChanged;
    if (member === by)
        writeRoster(step, group, { successor: "", successorOffer: "" });
    else writeRoster(step, group, { successorOffer: member });
    return null;
}

/** The named member's accept of the successor's place. */
export function acceptSuccession(
    step: AuthoritativeStep,
    group: Entity,
    player: string,
): GroupRefusal | null {
    if (readRoster(group).successorOffer !== player)
        return GroupRefusal.NoOffer;
    writeRoster(step, group, { successor: player, successorOffer: "" });
    return null;
}

/** The leader's setting: whether every member's invitation brings
 *  membership. */
export function setGroupSettings(
    step: AuthoritativeStep,
    group: Entity,
    by: string,
    settings: { memberInvitesJoin: boolean },
): GroupRefusal | null {
    if (readGroup(group).leader !== by) return GroupRefusal.NotLeader;
    setGroupRecord(step, group, settings);
    return null;
}

/** Marks `player` seen in `group` at `nowSeconds`, at most once in
 *  `everySeconds`, so a member's activity costs few checkpoints; answers
 *  whether it wrote. */
export function stampActive(
    step: AuthoritativeStep,
    group: Entity,
    player: string,
    nowSeconds: number,
    everySeconds: number,
): boolean {
    const roster = readRoster(group);
    const stamp = roster.stamps.find((each) => each.player === player);
    if (!stamp || nowSeconds - stamp.activeAtSeconds < everySeconds)
        return false;
    writeRoster(
        step,
        group,
        {
            stamps: roster.stamps.map((each) =>
                each.player === player
                    ? { ...each, activeAtSeconds: nowSeconds }
                    : { ...each },
            ),
        },
        false,
    );
    return true;
}

/** Drops `group`'s invitations older than `invitationSeconds` and its
 *  requests older than `requestSeconds`. */
export function lapseOffers(
    step: AuthoritativeStep,
    group: Entity,
    nowSeconds: number,
) {
    const roster = readRoster(group);
    const isFreshInvitation = (each: { atSeconds: number }) =>
        nowSeconds < each.atSeconds + invitationSeconds;
    const isFreshRequest = (each: { atSeconds: number }) =>
        nowSeconds < each.atSeconds + requestSeconds;
    if (
        roster.invitations.every(isFreshInvitation) &&
        roster.requests.every(isFreshRequest)
    )
        return;
    writeRoster(step, group, {
        invitations: roster.invitations
            .filter(isFreshInvitation)
            .map((each) => ({ ...each })),
        requests: roster.requests
            .filter(isFreshRequest)
            .map((each) => ({ ...each })),
    });
}

/** Commits the joins `group`'s siege held, once it is settled. */
export function commitHeldJoins(
    step: AuthoritativeStep,
    group: Entity,
    nowSeconds: number,
) {
    const held = readRoster(group).heldJoins.map((each) => ({ ...each }));
    if (held.length === 0 || isGroupCalling(step.world, group)) return;
    writeRoster(step, group, { heldJoins: [] });
    //  A joiner whose own group's siege now stands waits for that one too,
    //  and so does one knocked out whose home of one the join would pack;
    //  any other refusal, such as a joiner who went to another group,
    //  drops the join.
    const waiting = held.filter((joiner) => {
        const refused = joinGroup(
            step,
            group,
            { player: joiner.player, name: joiner.name },
            nowSeconds,
        );
        return (
            refused === GroupRefusal.SiegeInProgress ||
            refused === GroupRefusal.Downed
        );
    });
    if (waiting.length > 0)
        writeRoster(step, group, {
            heldJoins: [...readRoster(group).heldJoins, ...waiting],
        });
}

/** Writes `warnedAtSeconds` on `group`'s record: every member warned the
 *  lead passes for silence, or -1 once the leader is back. */
export function markPassWarning(
    step: AuthoritativeStep,
    group: Entity,
    warnedAtSeconds: number,
) {
    if (readRoster(group).warnedAtSeconds === warnedAtSeconds) return;
    writeRoster(step, group, { warnedAtSeconds }, false);
}
