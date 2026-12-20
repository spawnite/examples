import { expect, it } from "vitest";
import { requireWorldId } from "@spawnite/engine";
import { LobbyRow, type LobbyIslands } from "../../src/lobby/lobbyIslands";
import { layOutLobby } from "../../src/lobby/lobbyLayout";
import {
    miniatureScale,
    readIslandHeight,
} from "../../src/lobby/miniatureGround";
import { readSailCurve } from "../../src/lobby/SailRoute";

//  The picked island's Sail route stands in the sea between the islands, whichever island of the fixture's lobby is picked, held
//  upright or sideways: it never lands on an island's land, the picked
//  one's among them, or runs under a row's banner.

const island = (id: string) => ({
    worldId: requireWorldId(id),
    name: id,
    ownerPlayerId: null,
    ownerName: null,
    playerCount: 0,
    friendOn: null,
    isHere: false,
});

/** The lobby `test/fixtures/lobby-worlds.json` seeds, at the lobby's cap:
 *  two of the player's own, Create new, and seven friends'. */
const lobby: LobbyIslands = {
    rows: [
        { row: LobbyRow.Mine, islands: [island("yours"), island("second")] },
        {
            row: LobbyRow.Friends,
            islands: Array.from({ length: 7 }, (_, index) =>
                island(`friend-${index}`),
            ),
        },
    ],
    isCreationAllowed: true,
};

/** Lobby metres either side of a banner's ground point it covers on the
 *  screen, its rope and plank: an eighth of a slot. */
const bannerDepth = (74 * miniatureScale) / 8;

it.each([true, false])(
    "stands each pick's route off every island's land, held upright %s",
    (isUpright) => {
        const { spots: allSpots, banners } = layOutLobby(lobby, isUpright);
        const spots = allSpots.filter(({ worldId }) => worldId !== null);
        const onLand: string[] = [];
        const underBanner: string[] = [];
        for (const picked of spots) {
            const route = readSailCurve(picked, isUpright).getSpacedPoints(24);
            for (const [index, point] of route.entries()) {
                const name = `${picked.worldId}'s route ${index}`;
                for (const banner of banners)
                    if (Math.abs(point.z - banner.z) < bannerDepth)
                        underBanner.push(`${name} under ${banner.row}`);
                for (const other of spots)
                    if (
                        readIslandHeight(
                            (point.x - other.x) / other.scale,
                            (point.z - other.z) / other.scale,
                        ) > 0
                    )
                        onLand.push(`${name} on ${other.worldId}`);
            }
        }

        expect(onLand).toEqual([]);
        expect(underBanner).toEqual([]);
    },
);
