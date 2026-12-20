import { Euler, Vector3 } from "three";
import { expect, it } from "vitest";
import { requireWorldId } from "@spawnite/engine";
import { LobbyRow, type LobbyIslands } from "../../src/lobby/lobbyIslands";
import { layOutLobby } from "../../src/lobby/lobbyLayout";
import { placeIslets, type IsletRock } from "../../src/lobby/isletPlaces";
import {
    buildClearanceField,
    buildSailLoop,
    readFieldClearance,
    readSailHeading,
    sternSpot,
} from "../../src/lobby/LobbySailboat";
import { freshIslandPreview } from "../../src/lobby/islandPreview";
import type { MiniatureSpot } from "../../src/lobby/Miniatures";
import { listSailSpots, sandbarRadius } from "../../src/lobby/LobbyView";
import { readIslandHeight } from "../../src/lobby/miniatureGround";

//  Whichever island of the fixture's lobby is picked, the sailing boat's
//  loop keeps its keel off every island's land, the picked one's too, and
//  off every islet.
//  Held upright, where the channels are wide, it keeps 2 m from every
//  shore, past the shore's foam, so the wake it lays starts on open
//  water; held sideways, a channel between two columns holds about 3 m of
//  water, so only the keel is kept off land.

const island = (id: string) => ({
    worldId: requireWorldId(id),
    name: id,
    ownerPlayerId: null,
    ownerName: null,
    playerCount: 0,
    friendOn: null,
    isHere: false,
});

/** A lobby of `owned` of the player's own islands, Create new, and
 *  `friends` friends' islands. */
const createLobby = (owned: number, friends: number): LobbyIslands => ({
    rows: [
        {
            row: LobbyRow.Mine,
            islands: Array.from({ length: owned }, (_, index) =>
                island(`own-${index}`),
            ),
        },
        {
            row: LobbyRow.Friends,
            islands: Array.from({ length: friends }, (_, index) =>
                island(`friend-${index}`),
            ),
        },
    ],
    isCreationAllowed: true,
});

/** The lobby `test/fixtures/lobby-worlds.json` seeds, at the lobby's cap,
 *  two of the player's own and seven friends', and two smaller lobbies
 *  whose loops once crossed a friend's shore past its slot and an islet
 *  between two samples. */
const lobbies = [createLobby(2, 7), createLobby(0, 6), createLobby(1, 5)];

/** Lobby metres from the keel to any shore every loop keeps held upright. */
const uprightClearance = 1.75;

/** Whether any island's land or islet lies within `reach` metres of `x`,
 *  `z`. */
function isNearLand(
    x: number,
    z: number,
    reach: number,
    spots: readonly MiniatureSpot[],
    islets: readonly IsletRock[],
) {
    for (const islet of islets)
        if (Math.hypot(x - islet.x, z - islet.z) < islet.radius + reach)
            return true;
    for (let bearing = 0; bearing < 16; bearing++) {
        const angle = (bearing / 16) * Math.PI * 2;
        const atX = x + Math.cos(angle) * reach;
        const atZ = z + Math.sin(angle) * reach;
        for (const spot of spots)
            if (
                readIslandHeight(
                    (atX - spot.x) / spot.scale,
                    (atZ - spot.z) / spot.scale,
                ) > 0
            )
                return true;
    }
    return false;
}

it.each([true, false])(
    "keeps each pick's loop clear of every island's shore, held upright %s",
    (isUpright) => {
        const failures: string[] = [];
        for (const [lobbyIndex, lobby] of lobbies.entries()) {
            const layout = layOutLobby(lobby, isUpright);
            const islets = placeIslets(layout);
            const laidOut = layout.spots.filter(
                ({ worldId }) => worldId !== null,
            );
            for (const { worldId } of laidOut) {
                const spots: MiniatureSpot[] = laidOut.map((spot) => ({
                    x: spot.x,
                    z: spot.z,
                    scale: spot.scale,
                    preview: freshIslandPreview,
                    playerCount: 0,
                    isPicked: spot.worldId === worldId,
                }));
                const picked = spots.find(({ isPicked }) => isPicked)!;
                const loop = buildSailLoop(picked, spots, isUpright);
                const point = new Vector3();
                for (let step = 0; step < 400; step++) {
                    loop.getPointAt(step / 400, point);
                    const at = `lobby ${lobbyIndex}, ${worldId}'s loop at ${point.x.toFixed(1)}, ${point.z.toFixed(1)}`;
                    if (isNearLand(point.x, point.z, 0, spots, islets))
                        failures.push(`${at} over land`);
                    else if (
                        isUpright &&
                        isNearLand(
                            point.x,
                            point.z,
                            uprightClearance,
                            spots,
                            islets,
                        )
                    )
                        failures.push(`${at} near a shore`);
                }
            }
        }
        expect(failures).toEqual([]);
    },
);

it.each([true, false])(
    "keeps each pick's loop off Create new's sandbar, held upright %s",
    (isUpright) => {
        const failures: string[] = [];
        for (const [lobbyIndex, lobby] of lobbies.entries()) {
            const layout = layOutLobby(lobby, isUpright);
            const sandbar = layout.spots.find(
                ({ worldId }) => worldId === null,
            )!;
            const laidOut = layout.spots.filter(
                ({ worldId }) => worldId !== null,
            );
            for (const { worldId } of laidOut) {
                const islands: MiniatureSpot[] = laidOut.map((spot) => ({
                    x: spot.x,
                    z: spot.z,
                    scale: spot.scale,
                    preview: freshIslandPreview,
                    playerCount: 0,
                    isPicked: spot.worldId === worldId,
                }));
                const picked = islands.find(({ isPicked }) => isPicked)!;
                const loop = buildSailLoop(
                    picked,
                    listSailSpots(layout, islands),
                    isUpright,
                );
                const point = new Vector3();
                for (let step = 0; step < 400; step++) {
                    loop.getPointAt(step / 400, point);
                    //  The keel and the hull's half beam, a metre.
                    const gap =
                        Math.hypot(point.x - sandbar.x, point.z - sandbar.z) -
                        sandbarRadius * sandbar.scale;
                    if (gap < 1)
                        failures.push(
                            `lobby ${lobbyIndex}, ${worldId}'s loop at ${point.x.toFixed(1)}, ${point.z.toFixed(1)}, ${gap.toFixed(2)} m off the sandbar`,
                        );
                }
            }
        }
        expect(failures).toEqual([]);
    },
);

it("reads no clearance anywhere on an island's land, between its field's cells too", () => {
    const spot: MiniatureSpot = {
        x: 0,
        z: 0,
        scale: 0.25,
        preview: freshIslandPreview,
        playerCount: 0,
        isPicked: true,
    };
    const field = buildClearanceField({
        x: 0,
        z: 0,
        reach: 12,
        spots: [spot],
        islets: [],
    });
    const at = new Vector3();
    const onLand: string[] = [];
    //  Every 5 cm over the island, (6, -8.75) among them, where the round
    //  read land as water.
    for (let x = -10; x <= 10; x += 0.05)
        for (let z = -10; z <= 10; z += 0.05) {
            if (readIslandHeight(x / spot.scale, z / spot.scale) <= 0) continue;
            at.set(x, 0, z);
            if (readFieldClearance(field, at) > 0)
                onLand.push(`${x.toFixed(2)}, ${z.toFixed(2)}`);
        }
    expect(onLand).toEqual([]);
});

it("sails bow first, with its wake from the stern behind it", () => {
    //  The engine draws a model file's +z bow at its view's -z, the front
    //  every entity shares.
    const bow = new Vector3(0, 0, -1);
    for (const way of [
        new Vector3(1, 0, 0),
        new Vector3(0, 0, 1),
        new Vector3(-0.6, 0, -0.8),
    ]) {
        const turn = new Euler(
            0,
            readSailHeading(new Vector3(), way.clone().multiplyScalar(0.5)),
            0,
        );
        expect(bow.clone().applyEuler(turn).dot(way)).toBeCloseTo(1, 6);
        const stern = new Vector3(...sternSpot).applyEuler(turn);
        expect(stern.dot(way)).toBeLessThan(-2);
    }
});
