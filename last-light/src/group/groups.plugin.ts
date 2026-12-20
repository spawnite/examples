import {
    boolean,
    defineCommand,
    definePlugin,
    defineSystem,
    destroy,
    entity,
    integer,
    isPlayer,
    LeaveReason,
    measureLength,
    pageAction,
    Phase,
    readCommands,
    readPlayerId,
    readPlayerName,
    readPlayers,
    isEvery,
    readUnixSeconds,
    findCharacter,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
    type PlayerEntity,
} from "@spawnite/engine/core";
import { readLanternLights } from "../lantern/lantern";
import { MemberExit, readLeaveExit, stampMemberExit } from "../lantern/due";
import { stampInputs } from "./idle";
import { findPlayerGroup, GroupRosterTrait, GroupTrait } from "./group";
import {
    acceptInvitation,
    acceptSuccession,
    answerRequest,
    commitHeldJoins,
    dropInvitation,
    findOrFoundGroup,
    GroupRefusal,
    inviteToGroup,
    isDecider,
    isGroupCalling,
    lapseOffers,
    leaveGroup,
    listGroupLanterns,
    listGroups,
    markPassWarning,
    nameSuccessor,
    offersCap,
    passLead,
    removeMember,
    requestToJoin,
    setGroupSettings,
    stampActive,
    type JoinResult,
} from "./membership";
import { findLeadPass, groupCap, isPassWarningDue } from "./roster";
import { showGroupPositions } from "./positions";
import { adoptStrayLanterns } from "./save";
import { GroupsView } from "./GroupPanel";
import { showGroups } from "./view";
import { returnDeposit } from "../night/setup";

//  The groups: one group per home, which a player founds by planting and
//  others join by an invitation or a request at its home, with one leader
//  who decides, an acting leader while the leader is away, and a successor
//  when the lead passes. The room answers every command and keeps the
//  stamps, the lapses and the passes on its clock; each page reads its own
//  group through its view.

/** Seconds between two stamps of a seated member's activity: activity is
 *  read in days, so one write in ten minutes is plenty. */
const stampEverySeconds = 600;

/** A place in one of a group's lists, and the revision it was read at. */
const listPlace = {
    at: integer(0, Math.max(groupCap, offersCap) - 1),
    revision: integer(0, 2_147_483_647),
};

/** Every refusal of a group's command. */
const groupRefusals = [
    GroupRefusal.NotInGroup,
    GroupRefusal.NotLeader,
    GroupRefusal.AlreadyMember,
    GroupRefusal.GroupFull,
    GroupRefusal.SiegeInProgress,
    GroupRefusal.NoInvitation,
    GroupRefusal.NoHome,
    GroupRefusal.RosterChanged,
    GroupRefusal.NotAPlayer,
    GroupRefusal.NoOffer,
    GroupRefusal.TooManyWaiting,
    GroupRefusal.Leader,
    GroupRefusal.Downed,
    GroupRefusal.JoinerDowned,
    GroupRefusal.UnreadableHome,
    GroupRefusal.JoinerHomeUnreadable,
] as const;

const rate = { refusals: groupRefusals, perSecond: 2, burst: 4 } as const;

/** Last Light's groups: their commands, the room's sweeps and the
 *  group's window. */
export const groups = definePlugin(() => ({
    name: "groups",
    description:
        "Groups of up to eight that share one home lantern and its level: invitations, requests at the home, leaving, removal, the leader and succession.",
    actions: {
        open: pageAction({
            keys: ["KeyJ"],
            touch: { label: "Group" },
            description:
                "Opens the group: its members, its invitations and requests, and the leader's settings.",
        }),
        invite: pageAction({
            keys: ["KeyI"],
            description:
                "Accepts the invitation waiting for the player, or invites the player looked at within a few metres into the group.",
        }),
        decline: pageAction({
            keys: ["KeyP"],
            description: "Declines the invitation on the player's card.",
        }),
    },
    commands: {
        /** Invites a player in the room to join the sender's group. */
        invite: defineCommand({ player: entity() }, rate),
        /** Revokes the group's invitation at a place in its list. */
        revoke: defineCommand(listPlace, rate),
        /** Accepts `group`'s invitation, leaving the sender's own group. */
        accept: defineCommand(
            { group: entity() },
            //  Whether the group's night holds the join until it settles.
            { ...rate, returns: { isHeld: boolean() } },
        ),
        /** Declines `group`'s invitation. */
        decline: defineCommand({ group: entity() }, rate),
        /** Asks to join the group whose home's light the sender stands
         *  in. */
        request: defineCommand({}, rate),
        /** The leader's answer to the request at a place in its list. */
        answer: defineCommand({ ...listPlace, isYes: boolean() }, rate),
        /** Leaves the sender's group. */
        leave: defineCommand({}, rate),
        /** Removes the member at a place in the group's members. */
        remove: defineCommand(listPlace, rate),
        /** Names the member at a place in the members successor; the
         *  leader's own place clears it. */
        successor: defineCommand(listPlace, rate),
        /** Accepts the successor's place the leader offered. */
        acceptSuccession: defineCommand({}, rate),
        /** The leader's setting: whose invitations bring membership. */
        settings: defineCommand({ memberInvitesJoin: boolean() }, rate),
    },
    systems: [
        defineSystem({
            name: "adoptStrays",
            phase: Phase.Rules,
            description:
                "Gives each lantern with no group one: a fixture's own, or its planter's, as a lantern saved before groups comes back.",
            run: adoptStrayLanterns,
        }),
        defineSystem({
            name: "takeGroupCommands",
            phase: Phase.Rules,
            description:
                "Answers each group command: invitations, requests, joins, leaves, removals, the successor and the leader's settings.",
            answers: [
                "invite",
                "revoke",
                "accept",
                "decline",
                "request",
                "answer",
                "leave",
                "remove",
                "successor",
                "acceptSuccession",
                "settings",
            ],
            run: takeGroupCommands,
        }),
        defineSystem({
            name: "keepGroups",
            phase: Phase.Rules,
            description:
                "Once a second: stamps each seated member, lapses minute-old invitations and week-old requests, commits joins a siege held, passes a silent leader's lead, and ends a group with no members and nothing left.",
            run: keepGroups,
        }),
        defineSystem({
            name: "stampInputs",
            phase: Phase.Rules,
            description:
                "Twice a second: stamps each seated player whose input is active, so a leader idle 10 min lets any member plant the group's home.",
            run: stampInputs,
        }),
        defineSystem({
            name: "showGroups",
            phase: Phase.Rules,
            description:
                "Writes each seated player's view of their group, where it changed.",
            run: (step) => {
                if (isEvery(step, 0.25)) showGroups(step);
            },
        }),
        defineSystem({
            name: "showGroupPositions",
            phase: Phase.Rules,
            description:
                "A few times a second: writes where each group's connected members stand, to their pages alone, for the map and the compass.",
            run: showGroupPositions,
        }),
    ],
    //  Each member's way out of the world, which sets when a dry home
    //  falls due to pack.
    onPlayerDisconnect: ({ step, player }) =>
        stampMemberExit(
            step,
            readPlayerId(player),
            MemberExit.Disconnect,
            readUnixSeconds(step),
        ),
    onPlayerLeave: ({ step, player, reason }) => {
        //  A hold that ended was stamped at its drop.
        if (reason === LeaveReason.HoldEnded) return;
        stampMemberExit(
            step,
            readPlayerId(player),
            readLeaveExit(reason),
            readUnixSeconds(step),
        );
    },
    component: GroupsView,
}));

/** `player`'s id and name, as a membership change names them. */
function readGroupPlayer(player: PlayerEntity) {
    return { player: readPlayerId(player), name: readPlayerName(player) };
}

/** Accepts `command` where `result` is null or `held`, and refuses it
 *  with the refusal otherwise. */
function settle(
    command: { accept(): void; refuse(reason: GroupRefusal): void },
    result: JoinResult,
) {
    if (result === null || result === "held") command.accept();
    else command.refuse(result);
}

/** The home of another group whose light `player`'s character stands in,
 *  or null. */
function findOtherHome(step: AuthoritativeStep, player: PlayerEntity) {
    const feet = findCharacter(step.world, player)?.get(
        TransformTrait,
    )?.position;
    if (!feet) return null;
    const own = findPlayerGroup(step.world, readPlayerId(player));
    for (const light of readLanternLights(step)) {
        if (light.group === own) continue;
        const away = measureLength(
            light.position.x - feet.x,
            light.position.z - feet.z,
        );
        if (away <= light.radius) return light.group;
    }
    return null;
}

/** Answers every group command this step. */
function takeGroupCommands(step: AuthoritativeStep) {
    const world = step.world;
    const nowSeconds = readUnixSeconds(step);
    const commands = groups.commands;
    const own = (player: PlayerEntity) =>
        findPlayerGroup(world, readPlayerId(player));

    for (const command of readCommands(step, commands.invite)) {
        const target = command.payload.player;
        if (!isPlayer(target)) command.refuse(GroupRefusal.NotAPlayer);
        else if (target === command.player)
            command.refuse(GroupRefusal.AlreadyMember);
        else
            settle(
                command,
                inviteToGroup(
                    step,
                    findOrFoundGroup(step, command.player, nowSeconds),
                    readPlayerId(command.player),
                    readGroupPlayer(target),
                    nowSeconds,
                ),
            );
    }
    for (const command of readCommands(step, commands.revoke)) {
        const group = own(command.player);
        const id = readPlayerId(command.player);
        const roster = group?.get(GroupRosterTrait);
        const invitation = roster?.invitations[command.payload.at];
        if (!group || !roster) command.refuse(GroupRefusal.NotInGroup);
        else if (!isDecider(group, id, nowSeconds) && invitation?.from !== id)
            command.refuse(GroupRefusal.NotLeader);
        else if (roster.revision !== command.payload.revision || !invitation)
            command.refuse(GroupRefusal.RosterChanged);
        else {
            dropInvitation(step, group, invitation.player);
            command.accept();
        }
    }
    for (const command of readCommands(step, commands.accept)) {
        const group = command.payload.group;
        if (!group.has(GroupTrait)) {
            command.refuse(GroupRefusal.NoInvitation);
            continue;
        }
        const result = acceptInvitation(
            step,
            group,
            readGroupPlayer(command.player),
            nowSeconds,
        );
        if (result === null || result === "held")
            command.accept({ isHeld: result === "held" });
        else command.refuse(result);
    }
    for (const command of readCommands(step, commands.decline)) {
        const group = command.payload.group;
        if (group.has(GroupRosterTrait))
            dropInvitation(step, group, readPlayerId(command.player));
        command.accept();
    }
    for (const command of readCommands(step, commands.request)) {
        const group = findOtherHome(step, command.player);
        if (!group) command.refuse(GroupRefusal.NoHome);
        else
            settle(
                command,
                requestToJoin(
                    step,
                    group,
                    readGroupPlayer(command.player),
                    nowSeconds,
                ),
            );
    }
    for (const command of readCommands(step, commands.answer)) {
        const group = own(command.player);
        if (!group) command.refuse(GroupRefusal.NotInGroup);
        else
            settle(
                command,
                answerRequest(
                    step,
                    group,
                    readPlayerId(command.player),
                    command.payload,
                    nowSeconds,
                ),
            );
    }
    for (const command of readCommands(step, commands.leave)) {
        const group = own(command.player);
        const id = readPlayerId(command.player);
        if (!group) command.refuse(GroupRefusal.NotInGroup);
        else
            settle(
                command,
                leaveGroup(step, group, id, { by: id }, nowSeconds),
            );
    }
    for (const command of readCommands(step, commands.remove)) {
        const group = own(command.player);
        if (!group) command.refuse(GroupRefusal.NotInGroup);
        else
            settle(
                command,
                removeMember(
                    step,
                    group,
                    readPlayerId(command.player),
                    command.payload,
                    nowSeconds,
                ),
            );
    }
    for (const command of readCommands(step, commands.successor)) {
        const group = own(command.player);
        if (!group) command.refuse(GroupRefusal.NotInGroup);
        else
            settle(
                command,
                nameSuccessor(
                    step,
                    group,
                    readPlayerId(command.player),
                    command.payload,
                ),
            );
    }
    for (const command of readCommands(step, commands.acceptSuccession)) {
        const group = own(command.player);
        if (!group) command.refuse(GroupRefusal.NotInGroup);
        else
            settle(
                command,
                acceptSuccession(step, group, readPlayerId(command.player)),
            );
    }
    for (const command of readCommands(step, commands.settings)) {
        const group = own(command.player);
        if (!group) command.refuse(GroupRefusal.NotInGroup);
        else
            settle(
                command,
                setGroupSettings(
                    step,
                    group,
                    readPlayerId(command.player),
                    command.payload,
                ),
            );
    }
}

const ended: Entity[] = [];

/** The room's sweep of every group, once a second of its clock: each
 *  seated member stamped, lapsed invitations and requests dropped, the
 *  joins a settled siege held committed, a silent leader's lead passed or
 *  its warning marked, and a group with no members, no lanterns and no
 *  player to return to it ended. */
export function keepGroups(step: AuthoritativeStep) {
    if (!isEvery(step, 1)) return;
    const world = step.world;
    const nowSeconds = readUnixSeconds(step);
    const seated = new Set<string>(readPlayers(world).map(readPlayerId));
    for (const group of listGroups(world)) {
        const record = group.get(GroupTrait);
        const roster = group.get(GroupRosterTrait);
        if (!record || !roster) continue;
        if (record.members.length === 0) {
            //  An old group waits for the player who left it, with no time
            //  limit.
            const isWaiting = roster.formerPlayer !== "";
            if (!isWaiting && listGroupLanterns(world, group).length === 0)
                ended.push(group);
            continue;
        }
        for (const member of record.members)
            if (seated.has(member))
                stampActive(step, group, member, nowSeconds, stampEverySeconds);
        lapseOffers(step, group, nowSeconds);
        commitHeldJoins(step, group, nowSeconds);
        if (isGroupCalling(world, group)) continue;
        const after = group.get(GroupRosterTrait) ?? roster;
        const leader = group.get(GroupTrait)?.leader ?? record.leader;
        const stamp = after.stamps.find((each) => each.player === leader);
        if (!stamp) continue;
        const to = findLeadPass(
            leader,
            after.stamps,
            nowSeconds,
            after.successor,
        );
        if (to !== null) passLead(step, group, to, "", nowSeconds);
        else
            markPassWarning(
                step,
                group,
                isPassWarningDue(stamp, nowSeconds)
                    ? after.warnedAtSeconds >= 0
                        ? after.warnedAtSeconds
                        : nowSeconds
                    : -1,
            );
    }
    for (const group of ended) {
        returnDeposit(step, group);
        destroy(step, group);
    }
    ended.length = 0;
}
