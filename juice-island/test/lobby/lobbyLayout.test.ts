import { PerspectiveCamera, Vector3 } from "three";
import { expect, it } from "vitest";
import { requireWorldId } from "@spawnite/engine";
import { LobbyRow, type LobbyIslands } from "../../src/lobby/lobbyIslands";
import {
    frameLobby,
    LobbySandbar,
    layOutLobby,
    lobbyCentre,
    lobbyZoom,
    readHalfSpan,
    type LobbyLayout,
} from "../../src/lobby/lobbyLayout";
import { miniatureScale } from "../../src/lobby/miniatureGround";

//  The lobby's sea held upright and sideways: the same rows, across the
//  screen or down it, with Create new and Invite friends in My islands,
//  the player's first island large, and no island alone in open sea.

const island = (id: string) => ({
    worldId: requireWorldId(id),
    name: id,
    ownerPlayerId: null,
    ownerName: null,
    playerCount: 0,
    friendOn: null,
    isHere: false,
});
const islands = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, index) => island(`${prefix}-${index}`));

const lobby: LobbyIslands = {
    rows: [
        { row: LobbyRow.Mine, islands: [island("home")] },
        { row: LobbyRow.Friends, islands: [island("sams"), island("crew")] },
    ],
    isCreationAllowed: true,
};

it("runs each row across the screen held upright, the rows climbing away, with the player's island large beside Create new over Invite friends", () => {
    const { spots, banners } = layOutLobby(lobby, true);
    const [home, create, invite, sams] = spots;

    expect(
        spots.map(({ worldId, row, sandbar }) => [row, worldId ?? sandbar]),
    ).toEqual([
        [LobbyRow.Mine, "home"],
        [LobbyRow.Mine, LobbySandbar.CreateNew],
        [LobbyRow.Mine, LobbySandbar.InviteFriends],
        [LobbyRow.Friends, "sams"],
        [LobbyRow.Friends, "crew"],
    ]);
    //  The two sandbars stack in the column beside the large island,
    //  Invite friends nearer the player, so the line keeps three slots.
    expect(create.x).toBe(invite.x);
    expect(home.x).toBeLessThan(create.x);
    expect(invite.z).toBeGreaterThan(create.z);
    expect(home.z).toBe((create.z + invite.z) / 2);
    expect(sams.z).toBeLessThan(create.z);
    expect(spots.map(({ scale }) => scale / miniatureScale)).toEqual([
        2, 1, 1, 1.5, 1.5,
    ]);
    expect(banners.map(({ row }) => row)).toEqual([
        LobbyRow.Mine,
        LobbyRow.Friends,
    ]);
    expect(banners[1].z).toBeLessThan(sams.z);
});

it("stands the player's island in a column of its own held sideways, the columns running left to right", () => {
    const { spots } = layOutLobby(lobby, false);
    const [home, create, invite, sams, crew] = spots;

    expect(home.scale).toBe(2 * miniatureScale);
    expect(create.x).toBeGreaterThan(home.x);
    expect(invite.x).toBe(create.x);
    expect(invite.z).toBeGreaterThan(create.z);
    expect(sams.x).toBeGreaterThan(create.x);
    expect(crew.x).toBe(sams.x);
    expect(crew.z).toBeGreaterThan(sams.z);
    expect([sams.scale, crew.scale]).toEqual([miniatureScale, miniatureScale]);
});

it("draws an island alone in its line large, and Create new only where it is My islands' only spot", () => {
    const upright = layOutLobby(
        {
            rows: [
                { row: LobbyRow.Mine, islands: [] },
                { row: LobbyRow.Recent, islands: [island("lime")] },
            ],
            isCreationAllowed: true,
        },
        true,
    );
    expect(upright.spots.map(({ scale }) => scale / miniatureScale)).toEqual([
        2, 2,
    ]);
    //  A lone island stands in its line's middle, not at one end.
    expect(upright.spots[1].x).toBe(lobbyCentre[0]);

    const sideways = layOutLobby(
        {
            rows: [
                {
                    row: LobbyRow.Mine,
                    islands: [island("home"), island("cove")],
                },
            ],
            isCreationAllowed: true,
        },
        false,
    );
    //  Held upright with no Create new, Invite friends stands beside it.
    const noCreate = layOutLobby(
        {
            rows: [
                {
                    row: LobbyRow.Mine,
                    islands: [island("home"), island("cove")],
                },
            ],
            isCreationAllowed: false,
        },
        true,
    );
    expect(
        noCreate.spots.map(({ worldId, sandbar, scale }) => [
            worldId ?? sandbar,
            scale / miniatureScale,
        ]),
    ).toEqual([
        ["home", 2],
        [LobbySandbar.InviteFriends, 1],
        ["cove", 2],
    ]);
    expect(noCreate.spots[0].z).toBe(noCreate.spots[1].z);

    //  Held sideways, Create new over Invite friends take the column
    //  beside it, and the second island the one after.
    expect(
        sideways.spots.map(({ worldId, sandbar, scale }) => [
            worldId ?? sandbar,
            scale / miniatureScale,
        ]),
    ).toEqual([
        ["home", 2],
        [LobbySandbar.CreateNew, 1],
        [LobbySandbar.InviteFriends, 1],
        //  Alone in its column, the second island stands large.
        ["cove", 2],
    ]);
    const [, create, invite] = sideways.spots;
    expect(create.x).toBe(invite.x);
    expect(create.z).toBeLessThan(invite.z);
});

it("draws no Invite friends for a player with no island to invite to, nor in the friends' place", () => {
    const { spots, banners } = layOutLobby(
        {
            rows: [
                { row: LobbyRow.Mine, islands: [] },
                { row: LobbyRow.Friends, islands: [] },
            ],
            isCreationAllowed: true,
        },
        true,
    );

    expect(
        spots.map(({ row, sandbar, scale }) => [
            row,
            sandbar,
            scale / miniatureScale,
        ]),
    ).toEqual([[LobbyRow.Mine, LobbySandbar.CreateNew, 2]]);
    expect(banners.map(({ row }) => row)).toEqual([LobbyRow.Mine]);
});

it("splits a long row into lines as even as they go, the islands of a shorter line sharing its width", () => {
    const { spots } = layOutLobby(
        {
            rows: [
                { row: LobbyRow.Friends, islands: islands("friend", 5) },
                { row: LobbyRow.Recent, islands: [island("beach")] },
            ],
            isCreationAllowed: false,
        },
        true,
    );
    const [first, , third, fourth, fifth, beach] = spots;

    expect(third.z).toBe(first.z);
    expect(fourth.z).toBeLessThan(first.z);
    expect(fifth.z).toBe(fourth.z);
    expect([first.scale, fourth.scale]).toEqual([
        miniatureScale,
        1.5 * miniatureScale,
    ]);
    expect(beach.z).toBeLessThan(fifth.z);
    expect(new Set(spots.map(({ x, z }) => `${x} ${z}`)).size).toBe(
        spots.length,
    );
});

it("frames three slots across held upright, standing My islands at the bottom whatever lies beyond", () => {
    const rows = [LobbyRow.Mine, LobbyRow.Friends, LobbyRow.Recent].map(
        (row, index) => ({ row, islands: [island(`island-${index}`)] }),
    );
    const many = layOutLobby({ rows, isCreationAllowed: false }, true);
    const fewer = layOutLobby(
        { rows: rows.slice(0, 1), isCreationAllowed: false },
        true,
    );
    const nine = layOutLobby(
        {
            rows: [
                { row: LobbyRow.Mine, islands: islands("mine", 2) },
                { row: LobbyRow.Friends, islands: islands("friend", 7) },
            ],
            isCreationAllowed: true,
        },
        true,
    );

    const upright = frameLobby(many, 0.46);
    //  More rows scroll in from beyond; the frame stays on the nearest.
    expect([upright.start, upright.distance]).toEqual([
        frameLobby(fewer, 0.46).start,
        frameLobby(fewer, 0.46).distance,
    ]);
    expect(frameLobby(nine, 0.46).distance).toBe(upright.distance);
    expect(upright.bounds.minZ).toBeLessThan(upright.start.z);
    expect(upright.start.z).toBeGreaterThan(
        (many.bounds.minZ + many.bounds.maxZ) / 2,
    );
});

it("frames a column's height held sideways, centring columns that fit and starting from My islands where they do not", () => {
    const few = layOutLobby(lobby, false);
    const many = layOutLobby(
        {
            rows: [
                { row: LobbyRow.Mine, islands: islands("mine", 2) },
                { row: LobbyRow.Friends, islands: islands("friend", 7) },
            ],
            isCreationAllowed: true,
        },
        false,
    );

    const centred = frameLobby(few, 2.17);
    expect(centred.start.x).toBeGreaterThan(few.bounds.minX);
    expect(centred.start.x).toBeLessThan(few.bounds.maxX);
    const scrolled = frameLobby(many, 2.17);
    expect(scrolled.start.x).toBeLessThan(
        (many.bounds.minX + many.bounds.maxX) / 2,
    );
    expect(scrolled.distance).toBe(centred.distance);
    expect(scrolled.bounds.minX).toBeLessThanOrEqual(scrolled.start.x);
});

it("frames a lobby with no spot on its centre", () => {
    const empty = frameLobby(
        layOutLobby({ rows: [], isCreationAllowed: false }, true),
        0.46,
    );

    expect(Number.isFinite(empty.distance)).toBe(true);
    expect(empty.start.x).toBe(lobbyCentre[0]);
    expect(empty.bounds.minZ).toBeLessThanOrEqual(empty.start.z);
    expect(empty.bounds.maxZ).toBeGreaterThanOrEqual(empty.start.z);
});

/** Lobby metres a row's banner draws past its point at twice the text
 *  size, held sideways: the frame's far margin reaches about 6.5 m past
 *  the point, and the review measured the banner's top 14 px, about 2 to
 *  3 m, past the screen's top at the drag's limit before `labelRoom`, an
 *  estimate from the frame's depth. */
const enlargedBannerRoom = 9;

//  The screen's point of a ground point, from a camera stood over the
//  lobby as the island's rig opens it, at the nearest zoom, looking at
//  `target`, its start by default: x and y from -1 to 1.
function project(
    layout: LobbyLayout,
    aspect: number,
    target?: { x: number; z: number },
): (x: number, z: number) => { x: number; y: number } {
    const stand = frameLobby(layout, aspect);
    const { x: lookX, z: lookZ } = target ?? stand.start;
    const camera = new PerspectiveCamera(stand.fovDegrees, aspect, 1, 5000);
    const pitch = (stand.pitchDegrees * Math.PI) / 180;
    const distance = stand.distance * lobbyZoom.nearest;
    camera.position.set(
        lookX,
        distance * Math.sin(pitch),
        lookZ + distance * Math.cos(pitch),
    );
    camera.lookAt(lookX, 0, lookZ);
    camera.updateMatrixWorld();
    return (x, z) => {
        const { x: screenX, y } = new Vector3(x, 0, z).project(camera);
        return { x: screenX, y };
    };
}

const lobbies: Record<string, LobbyIslands> = {
    one: {
        rows: [{ row: LobbyRow.Mine, islands: [island("home")] }],
        isCreationAllowed: true,
    },
    three: lobby,
    nine: {
        rows: [
            { row: LobbyRow.Mine, islands: islands("mine", 2) },
            { row: LobbyRow.Friends, islands: islands("friend", 7) },
        ],
        isCreationAllowed: true,
    },
};

it.each(Object.entries(lobbies))(
    "opens held upright on the player's island, its land about the screen's width and its centre in view, with %s",
    (_, islandsShown) => {
        const layout = layOutLobby(islandsShown, true);
        const toScreen = project(layout, 0.46);
        const [home] = layout.spots;

        const seen = toScreen(home.x, home.z);
        expect(Math.abs(seen.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(seen.y)).toBeLessThanOrEqual(1);
        //  The island's land, about 74 m across at full size.
        const half = (74 / 2) * home.scale;
        const width =
            (toScreen(home.x + half, home.z).x -
                toScreen(home.x - half, home.z).x) /
            2;
        expect(width).toBeGreaterThanOrEqual(0.65 / lobbyZoom.nearest);
        expect(width).toBeLessThanOrEqual(0.8 / lobbyZoom.nearest);
    },
);

it.each(Object.entries(lobbies))(
    "opens held sideways with the first column's banner and its islands' far shores in view, with %s",
    (_, islandsShown) => {
        const layout = layOutLobby(islandsShown, false);
        const toScreen = project(layout, 2.17);
        const [first] = layout.spots;
        const column = layout.spots.filter(({ x }) => x === first.x);
        const banner = layout.banners.find(({ x }) => x === first.x);
        expect(banner).toBeDefined();
        for (const [x, z] of [
            [banner?.x ?? 0, banner?.z ?? 0],
            ...column.map((spot) => [spot.x, spot.z - readHalfSpan(spot)]),
        ]) {
            const seen = toScreen(x, z);
            expect(Math.abs(seen.x)).toBeLessThanOrEqual(1);
            expect(Math.abs(seen.y)).toBeLessThanOrEqual(1);
        }
    },
);

it.each(
    Object.entries(lobbies).flatMap(([name, islandsShown]) => [
        { name, islandsShown, aspect: 0.46 },
        { name, islandsShown, aspect: 2.17 },
    ]),
)(
    "pans every banner with room for its text and every island's far and near shores into view at the nearest zoom, with $name at an aspect of $aspect",
    ({ islandsShown, aspect }) => {
        const layout = layOutLobby(islandsShown, aspect < 1);
        const { bounds } = frameLobby(layout, aspect);
        const clamp = (value: number, low: number, high: number) =>
            Math.min(Math.max(value, low), high);
        //  Each point seen from the pan the bounds allow nearest to it.
        const isReached = (x: number, z: number) => {
            const seen = project(layout, aspect, {
                x: clamp(x, bounds.minX, bounds.maxX),
                z: clamp(z, bounds.minZ, bounds.maxZ),
            })(x, z);
            return Math.abs(seen.x) <= 1 && Math.abs(seen.y) <= 1;
        };

        //  A banner draws above its point, taller at a larger text size,
        //  so the drag reaches past it by `enlargedBannerRoom`.
        for (const banner of layout.banners)
            expect(isReached(banner.x, banner.z - enlargedBannerRoom)).toBe(
                true,
            );
        for (const spot of layout.spots) {
            const half = readHalfSpan(spot);
            expect(isReached(spot.x, spot.z - half)).toBe(true);
            expect(isReached(spot.x, spot.z + half)).toBe(true);
        }
    },
);
