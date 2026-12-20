//  Whom the group's window offers to invite: never every player in the
//  world, since a world seats a hundred, and never by distance, since a
//  stranger's distance is a radar on them. With no search, the player's
//  friends in the world and the players beside them, within the look
//  invite's reach where neither is open to the other's hits; with a
//  search, the names that hold it, so three letters find one player among
//  ninety. Friends come first either way, as Destiny 2's roster lists
//  them (from memory), and each part is by name.

/** A player the window could offer. */
export interface InvitableRow {
    id: string;
    name: string;
    /** Whether they stand within the look invite's reach of the reader. */
    isBeside: boolean;
    /** Whether the player counts them a friend on the platform. */
    isFriend?: boolean;
}

/** Rows shown at most. */
export const invitableShown = 8;

/** The rows to offer from `rows` for `query`, by name. */
export function listInvitable<Row extends InvitableRow>(
    rows: readonly Row[],
    query: string,
): Row[] {
    const wanted = query.trim().toLowerCase();
    return rows
        .filter(({ name, isBeside, isFriend }) =>
            wanted === ""
                ? isBeside || isFriend
                : name.toLowerCase().includes(wanted),
        )
        .sort(
            (first, second) =>
                Number(second.isFriend ?? false) -
                    Number(first.isFriend ?? false) ||
                first.name.localeCompare(second.name, undefined, {
                    sensitivity: "base",
                }),
        )
        .slice(0, invitableShown);
}
