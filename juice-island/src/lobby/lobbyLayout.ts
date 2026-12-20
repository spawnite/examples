import type { WorldId } from "@spawnite/engine";
import { LobbyRow, type LobbyIslands } from "./lobbyIslands";
import type { LobbyCameraStand } from "./lobbyStore";
import { miniatureScale } from "./miniatureGround";

//  Where the lobby's islands sit on its sea: held upright, each row runs
//  across the screen and the rows climb away from the player, My islands
//  nearest; held sideways, each row is a column and the columns run left
//  to right, so the three groups show on one screen and the island plays
//  in the same hold. The sea scrolls along the rows, as Hay Day's map and
//  Boom Beach's archipelago drag.

/** Where the lobby's sea lies: far north of the island, so the island
 *  stays behind its camera and only the miniatures draw. */
export const lobbyCentre: readonly [x: number, z: number] = [0, -800];

/** The width of one island's slot in a line: the island's land, about 74 m
 *  across, its reef rocks reaching into the next slot's, so neighbours'
 *  shores nearly touch and each island fills its share of the screen; in lobby metres at the miniature's
 *  scale. */
const slot = 74 * miniatureScale;
/** Slots across a line: three held upright, up to three islands across
 *  a phone, and two down a column held
 *  sideways, so a column's islands fill the screen's height. */
const slotsUpright = 3;
const slotsSideways = 2;
/** Slots the screen's bottom edge spans held upright: under a line's
 *  three, so the shores past its ends run off the screen's sides, cropping
 *  the player's island and Create new. */
const slotsFramedUpright = 2.7;
/** The slots a large spot takes across and down. */
const largeSlots = 2;
/** Lobby metres between two lines of one row, and between two rows: held
 *  upright, room for the next row's banner, the far line's plates and the
 *  Sail route between them, as wide as keeps the top row's plates whole
 *  on a 393 by 852 phone, so the sailing boat spends most of its lap in
 *  the open channel rather than under the banner;
 *  held sideways, where the banners stand above the columns, a strip of
 *  sea. */
const lineGap = { upright: 0.4 * slot, sideways: 0.1 * slot };
const rowGap = { upright: 1.4 * slot, sideways: 0.3 * slot };
/** Lobby metres a row's banner stands beyond its far line's shore. */
const bannerBehind = 0.75 * slot;

/** A sandbar of My islands: a button on sand where an island would stand. */
export enum LobbySandbar {
    CreateNew = "create-new",
    InviteFriends = "invite-friends",
}

/** One spot of the lobby: an island, or one of My islands' sandbars. */
export interface LobbySpot {
    /** The island it holds; null for a sandbar. */
    worldId: WorldId | null;
    /** The sandbar it holds; null for an island. */
    sandbar: LobbySandbar | null;
    row: LobbyRow;
    x: number;
    z: number;
    /** The miniature's size against the island: `miniatureScale`, or more
     *  for a spot that takes more than one slot. */
    scale: number;
}

/** A row's banner, over its first spot. */
export interface LobbyBanner {
    row: LobbyRow;
    x: number;
    z: number;
}

/** The lobby laid out: its spots, its banners, and the ground box its
 *  camera's point may pan over. */
export interface LobbyLayout {
    spots: LobbySpot[];
    banners: LobbyBanner[];
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

/** Half the lobby metres a spot's slot takes across and down. */
export function readHalfSpan({ scale }: Pick<LobbySpot, "scale">) {
    return ((scale / miniatureScale) * slot) / 2;
}

/** What a spot holds: an island or a sandbar. */
type LobbyEntry = Pick<LobbySpot, "worldId" | "sandbar">;

/** One place along a line: its entries, stacked down the line's depth
 *  from its far shore, and the slots each takes. */
interface LinePlace {
    entries: LobbyEntry[];
    size: number;
}

/** Splits a row's entries into its lines, each place with the slots it
 *  takes across and down. The player's first island is large, as the
 *  picked frame draws it twice a friend's: held upright it shares its line
 *  with My islands' sandbars, Create new over Invite friends in the column
 *  beside it, and held sideways it takes its column alone. The rest split
 *  into lines as even as they go, so four friends stand two and two
 *  rather than three and one, and a line's islands share its slots, up to
 *  a large island's each, so none stands in open sea. A sandbar takes one
 *  slot, and grows only where it is My islands' only spot, as the picked
 *  frame for a new player draws Create new. */
function splitLines(
    entries: readonly LobbyEntry[],
    row: LobbyRow,
    isUpright: boolean,
) {
    const slotsInLine = isUpright ? slotsUpright : slotsSideways;
    const lines: LinePlace[][] = [];
    let rest = entries;
    if (
        row === LobbyRow.Mine &&
        entries.length > 0 &&
        entries[0].worldId !== null
    ) {
        //  Held upright, the sandbars stand beside it, as in the picked
        //  frame, or the next island where there is none.
        const sandbars = entries.filter(({ sandbar }) => sandbar !== null);
        const besideIt = !isUpright
            ? []
            : sandbars.length > 0
              ? sandbars
              : entries.slice(1, 2);
        lines.push([
            { entries: [entries[0]], size: largeSlots },
            ...(besideIt.length > 0 ? [{ entries: besideIt, size: 1 }] : []),
        ]);
        //  Held sideways, the sandbars take the next column whole, so
        //  Create new stays over Invite friends however many islands.
        if (!isUpright && sandbars.length > 0)
            lines.push(
                sandbars.map((sandbar) => ({ entries: [sandbar], size: 1 })),
            );
        rest = entries
            .slice(1)
            .filter(
                (entry) => !besideIt.includes(entry) && entry.sandbar === null,
            );
    }
    const lineCount = Math.ceil(rest.length / slotsInLine);
    for (let line = 0, taken = 0; line < lineCount; line++) {
        const inLine = rest.slice(
            taken,
            taken + Math.ceil((rest.length - taken) / (lineCount - line)),
        );
        taken += inLine.length;
        lines.push(
            inLine.map((entry) => ({
                entries: [entry],
                size:
                    entry.sandbar !== null &&
                    (entries.length > 1 || row !== LobbyRow.Mine)
                        ? 1
                        : Math.min(largeSlots, slotsInLine / inLine.length),
            })),
        );
    }
    return lines;
}

/** Lays out `lobby`'s rows, upright where `isUpright`. */
export function layOutLobby(
    lobby: LobbyIslands,
    isUpright: boolean,
): LobbyLayout {
    const spots: LobbySpot[] = [];
    const banners: LobbyBanner[] = [];
    const [centreX, centreZ] = lobbyCentre;
    //  Lobby metres from the nearest line's near shore to the next line's,
    //  away from the player held upright and to the right held sideways.
    let lineAt = 0;
    //  The ground point `along` a line and `across` the lines, from the
    //  lobby's centre.
    const toGround = (along: number, across: number) =>
        isUpright
            ? { x: centreX + along, z: centreZ - across }
            : { x: centreX + across, z: centreZ + along };
    lobby.rows.forEach(({ row, islands }) => {
        const entries: LobbyEntry[] = islands.map(({ worldId }) => ({
            worldId,
            sandbar: null,
        }));
        if (row === LobbyRow.Mine) {
            //  Invite friends only beside an island to invite them to.
            const hasIsland = entries.length > 0;
            if (lobby.isCreationAllowed)
                entries.push({
                    worldId: null,
                    sandbar: LobbySandbar.CreateNew,
                });
            if (hasIsland)
                entries.push({
                    worldId: null,
                    sandbar: LobbySandbar.InviteFriends,
                });
        }
        if (entries.length === 0) return;
        if (spots.length > 0)
            lineAt += isUpright ? rowGap.upright : rowGap.sideways;
        let farShore = lineAt;
        splitLines(entries, row, isUpright).forEach((inLine, line, lines) => {
            const sizes = inLine.map(({ size }) => size);
            const lineDepth = Math.max(...sizes) * slot;
            let along =
                (-sizes.reduce((sum, size) => sum + size, 0) * slot) / 2;
            inLine.forEach(({ entries: stacked, size }) => {
                const width = size * slot;
                stacked.forEach((entry, index) => {
                    //  The first of a stack at the far shore's end, each
                    //  next one a place nearer; a stack of one in the
                    //  line's middle.
                    const fromMiddle =
                        ((stacked.length - 1) / 2 - index) * width;
                    spots.push({
                        ...entry,
                        row,
                        scale: size * miniatureScale,
                        ...toGround(
                            along + width / 2,
                            lineAt + lineDepth / 2 + fromMiddle,
                        ),
                    });
                });
                along += width;
            });
            farShore = lineAt + lineDepth;
            lineAt =
                farShore +
                (line < lines.length - 1
                    ? isUpright
                        ? lineGap.upright
                        : lineGap.sideways
                    : 0);
        });
        //  Over the row's far shore held upright, its top on the screen;
        //  over its first column's top held sideways.
        const rowSpots = spots.filter((spot) => spot.row === row);
        banners.push(
            isUpright
                ? {
                      row,
                      ...toGround(0, farShore + bannerBehind),
                  }
                : {
                      row,
                      x: rowSpots[0].x,
                      z:
                          Math.min(
                              ...rowSpots.map(
                                  (spot) => spot.z - readHalfSpan(spot),
                              ),
                          ) - bannerBehind,
                  },
        );
    });
    const xs = spots.map(({ x }) => x);
    const zs = spots.map(({ z }) => z);
    return {
        spots,
        banners,
        bounds: {
            minX: Math.min(centreX, ...xs),
            maxX: Math.max(centreX, ...xs),
            minZ: Math.min(centreZ, ...zs),
            maxZ: Math.max(centreZ, ...zs),
        },
    };
}

/** The lobby camera's lens's height, in degrees: longer than the island's
 *  40, so a far row draws near the size of a near one. */
const fovDegrees = 30;
/** How far the camera looks down from the horizon over the lobby: the
 *  island's 40 and a little more, so an island shows its hill and its
 *  fall from the side, wider than deep. */
const pitchDegrees = 50;
/** Lobby metres the frame keeps clear past the lobby's islands: under the
 *  nearest shore for the HUD's bottom row and the chat, and
 *  above the farthest for a banner and its plates. */
const frameMargin = {
    upright: { near: 0.5 * slot, far: 1.15 * slot },
    //  Held sideways, only a strip of sea under the columns and a banner's
    //  height over them, so a column of two fills the screen's height and
    //  each island takes about a quarter of its width.
    sideways: { near: 0.3 * slot, far: 1.1 * slot },
};

/** The ground the camera's view takes from the point it looks at, in
 *  lobby metres per metre of distance: toward the camera to the screen's
 *  bottom edge, away to its top, and across at the point and at the
 *  bottom edge, which stands nearer and so takes less. */
function readGroundView(aspect: number) {
    const pitch = (pitchDegrees * Math.PI) / 180;
    const halfLens = (fovDegrees * Math.PI) / 360;
    const across = 2 * Math.tan(halfLens) * aspect;
    return {
        near: Math.cos(pitch) - Math.sin(pitch) / Math.tan(pitch + halfLens),
        far: Math.sin(pitch) / Math.tan(pitch - halfLens) - Math.cos(pitch),
        across,
        acrossBottom:
            (across * Math.sin(pitch) * Math.cos(halfLens)) /
            Math.sin(pitch + halfLens),
    };
}

/** Lobby metres a drag reaches past the frame's far margin, for a
 *  banner and the plates under it, which draw above their points and grow
 *  with the player's text size: half a slot keeps a banner at twice the
 *  text size, held sideways, inside the screen's top at the drag's
 *  limit. */
export const labelRoom = 0.5 * slot;

/** How near and how far a pinch takes the lobby's camera, as shares of
 *  the frame's `distance`. The lobby opens at the nearest, so an island reads at a phone's size. */
export const lobbyZoom = { nearest: 0.7, farthest: 1.2 };

/** Where the island's camera stands over `layout` on a screen of
 *  `aspect`, width over height. `distance` frames the whole line: held
 *  upright, a line of three slots fills the screen's width with its outer
 *  shores cropped; held sideways, a column of two fills its height. The
 *  camera opens nearer, at `lobbyZoom.nearest` of it. Held upright, My
 *  islands' near shore stands at the screen's bottom with the farther rows
 *  above; held sideways, the lobby's far edge stands at the screen's top.
 *  The columns stand from the left, My islands first, the rest
 *  scrolling. */
export function frameLobby(
    layout: LobbyLayout,
    aspect: number,
): LobbyCameraStand {
    const { bounds } = layout;
    const view = readGroundView(aspect);
    const isUpright = aspect < 1;
    const margin = isUpright ? frameMargin.upright : frameMargin.sideways;
    //  A lobby with no spot, which no player meets, frames its centre.
    const [centreX, centreZ] = lobbyCentre;
    const spots: Pick<LobbySpot, "x" | "z" | "scale">[] =
        layout.spots.length > 0
            ? layout.spots
            : [{ x: centreX, z: centreZ, scale: miniatureScale }];
    //  Lobby metres of the ground the lobby's islands take, shores and
    //  margins in, down the screen and across it.
    const nearEdge =
        Math.max(...spots.map((spot) => spot.z + readHalfSpan(spot))) +
        margin.near;
    const farEdge =
        Math.min(...spots.map((spot) => spot.z - readHalfSpan(spot))) -
        margin.far;
    const distance = isUpright
        ? (slotsFramedUpright * slot) / view.acrossBottom
        : (slotsSideways * slot + margin.near + margin.far) /
          (view.near + view.far);
    //  The distance the camera opens at.
    const opening = distance * lobbyZoom.nearest;
    //  Held upright, the screen's bottom on My islands' near shore, with
    //  open sea above a short lobby. Held
    //  sideways, where a column is taller than the screen at this zoom,
    //  the screen's top on the lobby's far edge, so the rows' banners and
    //  the islands' plates show, and a drag down reaches the rest.
    const width = opening * view.across;
    const left = Math.min(...spots.map((spot) => spot.x - readHalfSpan(spot)));
    const right = Math.max(...spots.map((spot) => spot.x + readHalfSpan(spot)));
    const start = {
        x: right - left <= width ? (left + right) / 2 : left + width / 2,
        z: isUpright
            ? nearEdge - opening * view.near
            : farEdge + opening * view.far,
    };
    //  The points the camera looks at, at the opening distance, with the
    //  lobby's edges, margins in, at the screen's sides, top and bottom,
    //  so a drag reaches every island, plate and banner the nearer camera
    //  crops.
    const reach = {
        minX: left + width / 2,
        maxX: right - width / 2,
        minZ: farEdge - labelRoom + opening * view.far,
        maxZ: nearEdge - opening * view.near,
    };
    return {
        bounds: {
            minX: Math.min(bounds.minX, start.x, reach.minX),
            maxX: Math.max(bounds.maxX, start.x, reach.maxX),
            minZ: Math.min(bounds.minZ, start.z, reach.minZ),
            //  Held upright, no drag past the start, so My islands stays
            //  at the screen's bottom rather than over open sea.
            maxZ: isUpright
                ? start.z
                : Math.max(bounds.maxZ, start.z, reach.maxZ),
        },
        start,
        pitchDegrees,
        fovDegrees,
        distance,
    };
}
