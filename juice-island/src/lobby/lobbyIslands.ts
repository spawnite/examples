import {
    WorldInfoStanding,
    WorldInfoState,
    WorldRequestOutcome,
    type FriendOnline,
    type HeldWorld,
    type WorldDirectory,
    type WorldId,
    type WorldInfo,
    type WorldRequestResult,
} from "@spawnite/engine";
import { islandSettings } from "../records/save";
import { mostPreviews } from "./lobby";

//  The islands the lobby draws, in its rows: the player's own islands, the
//  friends' islands a tap enters, and the islands the player entered last,
//  as the design page's Lobby section sets them. No row lists a public
//  island, so Invite friends stands beside the player's own island. Hay Day's friends bar shows only friends, and
//  Animal Crossing's airport only a best friend's island or a code.

/** A row of the lobby, from the bottom up in portrait and from the left
 *  in landscape. */
export enum LobbyRow {
    Mine = "mine",
    Friends = "friends",
    Recent = "recent",
}

/** One island the lobby draws, with its owner, whose face badges its
 *  plate: null for an island no account owns. */
export interface LobbyIsland extends Pick<
    WorldInfo,
    "ownerPlayerId" | "ownerName"
> {
    worldId: WorldId;
    name: string;
    /** Players on it now. */
    playerCount: number;
    /** The friend on it now, whom the player follows there; null where
     *  the island is in the row for another reason. */
    friendOn: Pick<FriendOnline, "playerId" | "name"> | null;
    /** Whether the page plays in it now, so a pick of it closes the lobby
     *  and loads nothing. */
    isHere: boolean;
}

/** The lobby's rows, each with its islands, and whether My islands ends
 *  with Create new. A row with no island is left out, but My islands
 *  where it holds Create new. */
export interface LobbyIslands {
    rows: { row: LobbyRow; islands: LobbyIsland[] }[];
    isCreationAllowed: boolean;
}

/** The most islands the Recent row holds: the invite sheet lists the
 *  rest. */
export const mostIslandsInRow = 4;

/** The most islands the lobby shows across its rows, the island the page
 *  plays in among them: the player's own first, then the friends' in
 *  their order. The home screen shows seven to nine, so the lobby keeps
 *  to the phone's triangle budget at Low by showing fewer islands rather
 *  than thinning them. */
export const mostLobbyIslands = 9;

/** The island the page plays in, as the lobby reads it. */
export interface LobbyHere
    extends
        Pick<LobbyIsland, "worldId" | "name" | "playerCount">,
        Pick<HeldWorld, "isCreatorOwned" | "isListed"> {}

/** What `listLobbyIslands` sorts. */
export interface ListLobbyIslandsOptions {
    directory: WorldDirectory;
    /** The island the page plays in, with the players in its room, or
     *  null before it holds one. */
    here: LobbyHere | null;
    /** The miniature budget limits 3D rows. A scrolling list can show them all. */
    maxIslands?: number;
    maxRecent?: number;
}

/** Sorts the player's directory into the lobby's rows, the island the page
 *  plays in among them unless it is a public one. */
export function listLobbyIslands({
    directory,
    here: held,
    maxIslands = mostLobbyIslands,
    maxRecent = mostIslandsInRow,
}: ListLobbyIslandsOptions): LobbyIslands {
    //  A public island never shows, the one the page plays in included.
    const here = held !== null && !isPublicIsland(held) ? held : null;
    const hereId = here?.worldId ?? null;
    const shown = new Set<WorldId>();
    //  The places left under the lobby's cap, one kept for the island the
    //  page plays in, wherever it shows.
    let left = maxIslands - (here === null ? 0 : 1);
    //  The row's islands no row before it shows, at most `most` and the
    //  places left, marked shown, so a later row leaves them out.
    const take = (islands: LobbyIsland[], most = Infinity) => {
        const row: LobbyIsland[] = [];
        for (const island of islands) {
            if (row.length >= most) break;
            if (shown.has(island.worldId)) continue;
            if (!island.isHere) {
                if (left <= 0) continue;
                left--;
            }
            shown.add(island.worldId);
            row.push(island);
        }
        return row;
    };
    const fromWorld = (
        world: WorldInfo,
        friendOn: LobbyIsland["friendOn"] = null,
    ): LobbyIsland => ({
        worldId: world.id,
        name: world.name,
        ownerPlayerId: world.ownerPlayerId,
        ownerName: world.ownerName,
        playerCount: world.playerCount,
        friendOn,
        isHere: world.id === hereId,
    });
    const mine = take(
        [...directory.mine]
            .filter(isListable)
            .sort(byLastVisit)
            .map((world) => fromWorld(world)),
    );
    //  A friend on a player's island first, then the islands the player
    //  is crew on with nobody the player knows on them.
    const friends = take([
        ...directory.friendsOnline.flatMap(({ playerId, name, world }) =>
            world === null || !isListable(world)
                ? []
                : [fromWorld(world, { playerId, name })],
        ),
        ...[...directory.shared]
            .filter(isListable)
            .sort(byLastVisit)
            .map((world) => fromWorld(world)),
    ]);
    const recent = take(
        directory.recent.filter(isListable).map((world) => fromWorld(world)),
        maxRecent,
    );
    //  The island the page plays in always shows, so its pick stays there:
    //  first among the recent where no row holds it, as a link to an
    //  island the player never entered before.
    const unshownHere: LobbyIsland | null =
        here !== null && !shown.has(here.worldId)
            ? {
                  worldId: here.worldId,
                  name: here.name,
                  playerCount: here.playerCount,
                  ownerPlayerId: null,
                  ownerName: null,
                  friendOn: null,
                  isHere: true,
              }
            : null;
    const rows = [
        { row: LobbyRow.Mine, islands: mine },
        { row: LobbyRow.Friends, islands: friends },
        {
            row: LobbyRow.Recent,
            islands: unshownHere === null ? recent : [unshownHere, ...recent],
        },
    ];
    //  Create new shows whether or not the player has a world left, or has
    //  signed in: its form says why a create is refused.
    const { isCreationAllowed } = directory.rules;
    return {
        rows: rows.filter(
            ({ row, islands }) =>
                islands.length > 0 ||
                (row === LobbyRow.Mine && isCreationAllowed),
        ),
        isCreationAllowed,
    };
}

/** Whether a tap enters the island now. */
function isOpen(world: WorldInfo) {
    return world.state === WorldInfoState.Ready;
}

/** Whether the island is a public one: the game's creator owns it and
 *  Browse lists it, as Play fills it. The creator's own islands, unlisted,
 *  are no public ones. */
function isPublicIsland(world: Pick<WorldInfo, "isCreatorOwned" | "isListed">) {
    return world.isCreatorOwned && world.isListed;
}

/** The name Play gives the player's own world when it makes one. */
export const playIslandName = "My world";

/** Whether `world` is an island Play made for the player that the game has
 *  not set yet: the player's own as its primary owner, not the creator's,
 *  under Play's name and with no `visitorsBuild` in its settings. The
 *  game's Create new sets it, and the store's world sheet names the
 *  island as the player chose. ponytail: a world's record says nothing of
 *  who made it, so the name and the settings stand in until Play can
 *  make the world with the game's name and settings, which removes this. */
export function isUnsetIsland(world: WorldInfo) {
    if (
        world.standing !== WorldInfoStanding.Owner ||
        !world.isPrimaryOwner ||
        world.isCreatorOwned ||
        world.state === WorldInfoState.Deleted ||
        world.name !== playIslandName
    )
        return false;
    const parsed = islandSettings.safeParse(world.settings ?? {});
    return parsed.success && parsed.data.visitorsBuild === undefined;
}

/** Whether a rename of Play's island answered for good: done, or refused
 *  for its name. A refusal that failed, is unavailable or busy, and a
 *  cancel, leave the island to the next arrival, which renames it again. */
export function isNameSettled({ outcome, refusal }: WorldRequestResult) {
    return (
        outcome === WorldRequestOutcome.Done ||
        (outcome === WorldRequestOutcome.Refused && refusal === "name-refused")
    );
}

/** Whether a row may list the island: open, and no public one. */
function isListable(world: WorldInfo) {
    return isOpen(world) && !isPublicIsland(world);
}

/** Newest visit first, a world never entered last. */
function byLastVisit(first: WorldInfo, second: WorldInfo) {
    return (second.lastVisitAt ?? 0) - (first.lastVisitAt ?? 0);
}

/** What the lobby's preview ask reads: its rows' islands and the island
 *  the page plays in. */
export interface PreviewAsksOptions {
    rows: readonly WorldId[];
    here: WorldId | null;
}

/** The islands the lobby asks previews of: its rows', each once, within
 *  the command's limit, and never the island here, which the page reads
 *  from its own records. */
export function listPreviewAsks({ rows, here }: PreviewAsksOptions): WorldId[] {
    return [...new Set(rows)]
        .filter((id) => id !== here)
        .slice(0, mostPreviews);
}
