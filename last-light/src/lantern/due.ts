import {
    LeaveReason,
    readPlayerId,
    readPlayers,
    readUnixSeconds,
    setTrait,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
import {
    copyRoster,
    findPlayerGroup,
    GroupRosterTrait,
    GroupTrait,
} from "../group/group";
import { LanternTrait, readEmptyAtSeconds } from "./lantern";

//  When a dry home falls due to pack (K-5): never while a member is in
//  the world, and otherwise once its tank is dry, 10 min after its last
//  member's clean exit and 15 min after a disconnect, the later governing.
//  This marks the home due and stops there: the pack itself is the
//  homes lane's next step, and until it lands the built land return
//  stands. A room's own record, read on the room alone.

/** Seconds after a member's clean exit before a dry home is due. */
export const cleanExitPackSeconds = 10 * 60;

/** Seconds after a member's disconnect before a dry home is due. */
export const disconnectPackSeconds = 15 * 60;

/** How a member went out of the world. */
export enum MemberExit {
    /** The player quit on purpose. */
    Clean = "clean",
    /** The connection dropped, the room closed, or the room put the
     *  player out. */
    Disconnect = "disconnect",
}

/** How a leave of `reason` counts: a quit is clean, and every other leave
 *  counts as a disconnect, the longer wait. */
export function readLeaveExit(reason: LeaveReason): MemberExit {
    return reason === LeaveReason.Left
        ? MemberExit.Clean
        : MemberExit.Disconnect;
}

/** Stamps `player`'s exit of `kind` at `atSeconds` on the group's record,
 *  where the player belongs to one. */
export function stampMemberExit(
    step: AuthoritativeStep,
    player: string,
    kind: MemberExit,
    atSeconds: number,
) {
    const group = findPlayerGroup(step.world, player);
    const roster = group?.get(GroupRosterTrait);
    if (!group || !roster) return;
    setTrait(step, group, GroupRosterTrait, {
        ...copyRoster(roster),
        ...(kind === MemberExit.Clean
            ? { cleanExitAtSeconds: atSeconds }
            : { disconnectAtSeconds: atSeconds }),
    });
}

/** The Unix second `home`, dry, falls due to pack, read at the clock of
 *  `world`, or null: for a lantern that is no home, a home whose tank
 *  holds fuel, or one with a member in the world. The second may lie
 *  ahead, within 15 min of now. */
export function readPackDueAtSeconds(
    world: World,
    home: Entity,
): number | null {
    const record = home.get(LanternTrait);
    const members = record?.group?.get(GroupTrait)?.members;
    const roster = record?.group?.get(GroupRosterTrait);
    if (!record || !members || !roster) return null;
    const emptyAt = readEmptyAtSeconds(record, readUnixSeconds(world));
    if (emptyAt > readUnixSeconds(world)) return null;
    const present = new Set<string>(readPlayers(world).map(readPlayerId));
    if (members.some((member) => present.has(member))) return null;
    let due = emptyAt;
    if (roster.cleanExitAtSeconds >= 0)
        due = Math.max(due, roster.cleanExitAtSeconds + cleanExitPackSeconds);
    if (roster.disconnectAtSeconds >= 0)
        due = Math.max(due, roster.disconnectAtSeconds + disconnectPackSeconds);
    return due;
}
