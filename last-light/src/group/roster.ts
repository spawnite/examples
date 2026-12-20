//  The group's rules over its members' stamps: who counts toward the
//  home's pieces share, who acts for a leader away, who leads after one,
//  and when the members are warned. Pure reads of the stamps and the clock,
//  in Unix seconds, so they advance while the room is closed and a test
//  reads each case as a table. The design page's "The leader" and
//  "Joining and leaving" set every number here; each is an estimate and a
//  creator setting.

/** One member's stamps, as the group's roster keeps them. */
export interface MemberStamp {
    /** The member's player id. */
    player: string;
    /** The member's name, as last seen, so a page shows a member who is
     *  away. */
    name: string;
    /** Unix seconds at which the member joined the group. */
    joinedAtSeconds: number;
    /** Unix seconds at which the member was last in the world. */
    activeAtSeconds: number;
}

/** The most members a group holds, offline members counted:
 *  Rust's team default. */
export const groupCap = 8;

/** Seconds a leader is away before an acting leader takes requests:
 *  3 days. */
export const awaySeconds = 3 * 86_400;

/** Seconds within which a member was in the world to be active: 14 days.
 *  A leader silent this long passes the lead. */
export const inactiveSeconds = 14 * 86_400;

/** Seconds in the group before a member counts toward the home's pieces
 *  share: 3 days, so friends who join and idle cannot raise it for long. */
export const countedAfterSeconds = 3 * 86_400;

/** Seconds before a pass for silence at which every member is warned. */
export const passWarningSeconds = 3 * 86_400;

/** Seconds a request at a home waits before it lapses: 7 days, since
 *  the leader may be out of the world. */
export const requestSeconds = 7 * 86_400;

/** Seconds an invitation waits before it lapses: one minute, since the
 *  invitee is in the world to answer it, and the inviter asks again with a
 *  look. An estimate: no shipped game's expiry was found documented. */
export const invitationSeconds = 60;

/** Whether `stamp`'s member was in the world within `inactiveSeconds`. */
export function isActive(stamp: MemberStamp, nowSeconds: number): boolean {
    return nowSeconds - stamp.activeAtSeconds < inactiveSeconds;
}

/** Whether `stamp`'s member counts toward the home's pieces share: 3 days
 *  in the group and active. */
export function isCounted(stamp: MemberStamp, nowSeconds: number): boolean {
    return (
        nowSeconds - stamp.joinedAtSeconds >= countedAfterSeconds &&
        isActive(stamp, nowSeconds)
    );
}

/** How many of `stamps`' members count toward the home's pieces share. */
export function readCountedMembers(
    stamps: readonly MemberStamp[],
    nowSeconds: number,
): number {
    return stamps.filter((stamp) => isCounted(stamp, nowSeconds)).length;
}

/** What `findSuccessor` reads beside the stamps. */
export interface SuccessorOptions {
    /** The successor the leader named and who accepted, or "". */
    named: string;
    /** The member the lead passes from, left out of the pick. */
    leaving: string;
}

/** Who takes the lead from `leaving`: the named successor while a member
 *  and active, else the longest-standing active member, the earliest in
 *  the roster on a tie, as Final Fantasy XIV's company passes; null where
 *  no other member is active. */
export function findSuccessor(
    stamps: readonly MemberStamp[],
    nowSeconds: number,
    { named, leaving }: SuccessorOptions,
): string | null {
    const candidates = stamps.filter(
        (stamp) => stamp.player !== leaving && isActive(stamp, nowSeconds),
    );
    if (named !== "" && candidates.some((stamp) => stamp.player === named))
        return named;
    let pick: MemberStamp | null = null;
    for (const stamp of candidates)
        if (pick === null || stamp.joinedAtSeconds < pick.joinedAtSeconds)
            pick = stamp;
    return pick?.player ?? null;
}

/** The leader's stamp in `stamps`, or undefined for a leader the roster
 *  does not hold, such as a fixture's group with no members. */
function findStamp(stamps: readonly MemberStamp[], player: string) {
    return stamps.find((stamp) => stamp.player === player);
}

/** Whether `stamp`'s member has been away `awaySeconds` or longer. */
export function isAway(stamp: MemberStamp, nowSeconds: number): boolean {
    return nowSeconds - stamp.activeAtSeconds >= awaySeconds;
}

/** Who decides for the group now: the leader while seen within
 *  `awaySeconds`; after that the successor's pick with the leader left
 *  out, which accepts requests, removes members and revokes invitations
 *  until the leader is back; null where nobody else is active. */
export function findActingLeader(
    leader: string,
    stamps: readonly MemberStamp[],
    nowSeconds: number,
    successor: string,
): string | null {
    const stamp = findStamp(stamps, leader);
    if (stamp && !isAway(stamp, nowSeconds)) return leader;
    return findSuccessor(stamps, nowSeconds, {
        named: successor,
        leaving: leader,
    });
}

/** Whether every member is warned that the lead passes for silence: the
 *  leader away `inactiveSeconds` less `passWarningSeconds`, day 11. */
export function isPassWarningDue(
    leaderStamp: MemberStamp,
    nowSeconds: number,
): boolean {
    return (
        nowSeconds - leaderStamp.activeAtSeconds >=
        inactiveSeconds - passWarningSeconds
    );
}

/** Who the lead passes to for silence: the successor's pick once the
 *  leader has been away `inactiveSeconds`, and null while the leader is
 *  active or nobody else is. With nobody active, the first member back
 *  takes it then. */
export function findLeadPass(
    leader: string,
    stamps: readonly MemberStamp[],
    nowSeconds: number,
    successor: string,
): string | null {
    const stamp = findStamp(stamps, leader);
    if (stamp && isActive(stamp, nowSeconds)) return null;
    return findSuccessor(stamps, nowSeconds, {
        named: successor,
        leaving: leader,
    });
}
