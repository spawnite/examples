import { expect, it } from "vitest";
import { requireWorldId } from "@spawnite/engine";
import { LobbyRow, type LobbyIslands } from "../../src/lobby/lobbyIslands";
import { layOutLobby, readHalfSpan } from "../../src/lobby/lobbyLayout";
import { placeIslets } from "../../src/lobby/isletPlaces";
import { readSailCurve } from "../../src/lobby/SailRoute";

//  The islets the lobby's sea scatters: never on an island's land or
//  under an island's Sail route, the same on every layout of the same
//  lobby, and none for an empty one.

const island = (id: string) => ({
    worldId: requireWorldId(id),
    name: id,
    ownerPlayerId: null,
    ownerName: null,
    playerCount: 0,
    friendOn: null,
    isHere: false,
});

const lobby: LobbyIslands = {
    rows: [
        { row: LobbyRow.Mine, islands: [island("home")] },
        {
            row: LobbyRow.Friends,
            islands: [island("sams"), island("crew"), island("lees")],
        },
        { row: LobbyRow.Recent, islands: [island("lime")] },
    ],
    isCreationAllowed: true,
};

it("scatters islets over the sea, clear of every island's land, the same each time", () => {
    for (const isUpright of [true, false]) {
        const layout = layOutLobby(lobby, isUpright);
        const rocks = placeIslets(layout);
        expect(rocks.length).toBeGreaterThan(10);
        expect(placeIslets(layout)).toEqual(rocks);
        for (const rock of rocks)
            for (const spot of layout.spots) {
                //  The land takes about two thirds of a slot.
                const land = readHalfSpan(spot) * 0.66;
                const isOnLand =
                    Math.abs(rock.x - spot.x) < land + rock.radius &&
                    Math.abs(rock.z - spot.z) < land + rock.radius;
                expect(isOnLand).toBe(false);
            }
    }
});

it("keeps every island's Sail route, held either way, a metre clear of every islet", () => {
    //  Six friends lay a channel between two lines that once held an islet
    //  on the fifth friend's route.
    const friends: LobbyIslands = {
        rows: [
            {
                row: LobbyRow.Friends,
                islands: Array.from({ length: 6 }, (_, index) =>
                    island(`friend-${index}`),
                ),
            },
        ],
        isCreationAllowed: true,
    };
    for (const shown of [lobby, friends])
        for (const isUpright of [true, false]) {
            const layout = layOutLobby(shown, isUpright);
            const rocks = placeIslets(layout);
            const under: string[] = [];
            for (const spot of layout.spots) {
                if (spot.worldId === null) continue;
                for (const point of readSailCurve(
                    spot,
                    isUpright,
                ).getSpacedPoints(48))
                    for (const rock of rocks)
                        if (
                            Math.hypot(point.x - rock.x, point.z - rock.z) <
                            rock.radius + 1
                        )
                            under.push(
                                `${spot.worldId} at ${rock.x}, ${rock.z}`,
                            );
            }
            expect(under).toEqual([]);
        }
});

it("scatters none over an empty lobby", () => {
    const empty = layOutLobby({ rows: [], isCreationAllowed: false }, true);
    expect(placeIslets(empty)).toEqual([]);
});
