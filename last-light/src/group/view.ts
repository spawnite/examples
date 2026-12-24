import {
    addTrait,
    defineTrait,
    isEqualJson,
    readLocalPlayer,
    readPlayerId,
    readPlayers,
    readUnixSeconds,
    Reach,
    setTrait,
    type AuthoritativeStep,
    type DeepReadonly,
    type Entity,
    type PlayerEntity,
    type TraitRecord,
    type World,
} from "@spawnite/engine/core";
import {
    findFormerGroup,
    findPlayerGroup,
    GroupRosterTrait,
    GroupTrait,
    type GroupLogEntry,
} from "./group";
import { listGroups, readActingLeader } from "./membership";
import { findPackedLantern, PackedLanternTrait } from "../lantern/packed";
import { readHomePlanter } from "../lantern/claims";
import { findGroupHome, type LanternLevel } from "../lantern/lantern";
import { invitationSeconds, isCounted } from "./roster";

//  What a player's page reads of the group's record on the room: its own
//  group's members, requests, invitations, successor and log, and the
//  invitations waiting for the player. The roster's stamps stay on the
//  room, since they say when a base stands empty; this view carries only
//  what a member reads, to that member's page alone.

/** Entries of the log a member's page shows, the newest. */
export const viewLogLength = 8;

/** One player's view of their group, on their player entity, which their
 *  page alone receives. The room writes it as the group changes. */
export const GroupViewTrait = defineTrait(
    "groupView",
    () => ({
        /** Who decides for the group now, the leader or an acting leader
         *  while the leader is away; empty for a player in no group. */
        actingLeader: "",
        successor: "",
        /** The member the leader named, before their accept. */
        successorOffer: "",
        /** The roster's revision, which a command naming a place in one of
         *  these lists sends back. */
        revision: 0,
        /** Unix seconds at which the members were warned the lead passes
         *  for silence, or -1. */
        warnedAtSeconds: -1,
        /** Whether the player's own join waits for a siege's settlement. */
        isJoinHeld: false,
        /** The group's members, in `GroupTrait.members`' order. */
        members: [] as { player: string; name: string; isCounted: boolean }[],
        requests: [] as { player: string; name: string }[],
        /** The joins the group's night holds until its settlement. */
        heldJoins: [] as { player: string; name: string }[],
        /** The invitations the group sent that wait, each with the Unix
         *  second it lapses at. */
        invitations: [] as {
            player: string;
            name: string;
            untilSeconds: number;
        }[],
        /** The invitations waiting for this player, the first sent first:
         *  each group's id, its leader's name, the inviter's, and the Unix
         *  second it lapses at. */
        offers: [] as {
            group: string;
            leaderName: string;
            from: string;
            untilSeconds: number;
        }[],
        log: [] as GroupLogEntry[],
        /** The group's packed lantern, while its home is packed: the
         *  second its light went out, who plants it, empty for any member
         *  in the world, and how many kinds of things it carries. */
        packed: null as PackedView | null,
        /** The home of one the player left, packed and waiting for them:
         *  its level and the second its light went out. */
        waiting: null as WaitingView | null,
    }),
    { reach: Reach.Owner },
);

/** What a member reads of the group's packed lantern. */
export interface PackedView {
    outAtSeconds: number;
    planter: string;
    entries: number;
}

/** What a player reads of the old home that waits for them, and whether
 *  the player is in a group now, which they leave to go back to it. */
export interface WaitingView {
    level: number;
    outAtSeconds: number;
    isInGroup: boolean;
}

/** A player's view of their group, as `GroupViewTrait` holds it. */
export type GroupView = DeepReadonly<TraitRecord<typeof GroupViewTrait>>;

/** The local player's view of their group on a page, or undefined before
 *  the room sent one. */
export function readLocalGroupView(world: World): GroupView | undefined {
    return readLocalPlayer(world)?.get(GroupViewTrait);
}

/** Who plants the group's packed home, as `view` holds it and
 *  `findHomeRefusal` takes it: a player's id, null for any member, or
 *  undefined while no home is packed. */
export function readPackedPlanter(
    view: GroupView | undefined,
): string | null | undefined {
    const packed = view?.packed;
    return packed ? packed.planter || null : undefined;
}

/** The level of the local player's home, kept while it is packed, or null
 *  with no home: an invitation forms `group`, the player's own, before
 *  anyone has planted. */
export function readLocalHomeLevel(
    world: World,
    group: Entity | null,
): LanternLevel | null {
    const level = group?.get(GroupTrait)?.level;
    if (!group || level === undefined) return null;
    const hasHome =
        findGroupHome(world, group) !== null ||
        !!readLocalGroupView(world)?.packed;
    return hasHome ? level : null;
}

/** Whether an invitation that lapses at `untilSeconds` still stands on the
 *  world's exact clock. The card, the window and the cue all ask it, since
 *  the room's view keeps a lapsed one until its sweep a second later. */
export function isLive(entry: { untilSeconds: number }, world: World) {
    return readUnixSeconds(world) < entry.untilSeconds;
}

/** The local player's sent invitations that still stand, copied, each with
 *  its place in the view's list, which a revoke names. */
export function readLiveInvitations(world: World) {
    return (readLocalGroupView(world)?.invitations ?? [])
        .map((invitation, at) => ({ ...invitation, at }))
        .filter((invitation) => isLive(invitation, world));
}

/** The view `playerId`'s page shows at `nowSeconds`. */
function composeView(
    world: World,
    playerId: string,
    offers: GroupView["offers"],
    nowSeconds: number,
) {
    const group = findPlayerGroup(world, playerId);
    const record = group?.get(GroupTrait);
    const roster = group?.get(GroupRosterTrait);
    const isHeld = (each: Entity) =>
        each
            .get(GroupRosterTrait)
            ?.heldJoins.some((held) => held.player === playerId) ?? false;
    const former = findFormerGroup(world, playerId);
    const waiting = former && findPackedLantern(world, former);
    const base = {
        offers: offers
            .map((each) => ({ ...each }))
            .sort((a, b) => a.untilSeconds - b.untilSeconds),
        isJoinHeld: listGroups(world).some(isHeld),
        waiting: waiting
            ? {
                  level: former.get(GroupTrait)?.level ?? 1,
                  outAtSeconds:
                      waiting.get(PackedLanternTrait)?.outAtSeconds ?? 0,
                  isInGroup: findPlayerGroup(world, playerId) !== null,
              }
            : null,
    };
    if (!group || !record || !roster)
        return {
            ...base,
            actingLeader: "",
            successor: "",
            successorOffer: "",
            revision: 0,
            warnedAtSeconds: -1,
            members: [],
            requests: [],
            invitations: [],
            heldJoins: [],
            log: [],
            packed: null,
        };
    const names = new Map(roster.stamps.map((each) => [each.player, each]));
    return {
        ...base,
        actingLeader: readActingLeader(group, nowSeconds) ?? "",
        successor: roster.successor,
        successorOffer: roster.successorOffer,
        revision: roster.revision,
        warnedAtSeconds: roster.warnedAtSeconds,
        members: record.members.map((player) => {
            const stamp = names.get(player);
            return {
                player,
                name: stamp?.name ?? "",
                isCounted: stamp ? isCounted(stamp, nowSeconds) : false,
            };
        }),
        requests: roster.requests.map(({ player, name }) => ({ player, name })),
        //  Whole, as the roster holds them, so a place a command names in
        //  the list is the roster's place: the room's sweep lapses them.
        invitations: roster.invitations.map(({ player, name, atSeconds }) => ({
            player,
            name,
            untilSeconds: atSeconds + invitationSeconds,
        })),
        heldJoins: roster.heldJoins.map(({ player, name }) => ({
            player,
            name,
        })),
        log: roster.log.slice(-viewLogLength).map((each) => ({ ...each })),
        packed: readPackedView(world, group),
    };
}

/** What a member reads of `group`'s packed lantern, or null. */
function readPackedView(world: World, group: Entity): PackedView | null {
    const record = findPackedLantern(world, group)?.get(PackedLanternTrait);
    if (!record) return null;
    return {
        outAtSeconds: record.outAtSeconds,
        planter: readHomePlanter(world, group) ?? "",
        entries: record.stacks.length,
    };
}

/** Composes each seated player's view of their group at `nowSeconds`, and
 *  hands it to `each` with the player. */
export function readGroupViews(
    world: World,
    nowSeconds: number,
    each: (player: PlayerEntity, view: ReturnType<typeof composeView>) => void,
) {
    const offers = new Map<string, GroupView["offers"][number][]>();
    for (const group of listGroups(world)) {
        const record = group.get(GroupTrait);
        const roster = group.get(GroupRosterTrait);
        if (!record || !roster) continue;
        const leaderName =
            roster.stamps.find((each) => each.player === record.leader)?.name ??
            "";
        for (const invitation of roster.invitations) {
            const untilSeconds = invitation.atSeconds + invitationSeconds;
            if (nowSeconds >= untilSeconds) continue;
            const from =
                roster.stamps.find((each) => each.player === invitation.from)
                    ?.name ?? "";
            const list = offers.get(invitation.player) ?? [];
            list.push({ group: record.id, leaderName, from, untilSeconds });
            offers.set(invitation.player, list);
        }
    }
    for (const player of readPlayers(world)) {
        const playerId = readPlayerId(player);
        each(
            player,
            composeView(
                world,
                playerId,
                offers.get(playerId) ?? [],
                nowSeconds,
            ),
        );
    }
}

/** Writes each seated player's view of their group where it changed, as
 *  the room does every few steps. The view is compared in place, as the
 *  room compares what it sends. */
export function showGroups(step: AuthoritativeStep) {
    readGroupViews(step.world, readUnixSeconds(step), (player, view) => {
        const shown = player.get(GroupViewTrait);
        if (!shown) addTrait(step, player, GroupViewTrait, view);
        else if (!isEqualJson(shown, view))
            setTrait(step, player, GroupViewTrait, view);
    });
}
