// @vitest-environment node
import { expect, it } from "vitest";
import type { Entity } from "@spawnite/engine/core";
import { readWallAnchor, type PlacedPiece } from "../../src/home/layout";
import { HomePiece } from "../../src/home/pieces";
import { sleepStartRoom, sleepStopRoom } from "../../src/home/room";
import {
    isSleepDue,
    pickNextSleeper,
    readSleepRoom,
} from "../../src/home/sleep";
import { readReturnLine } from "../../src/home/ReturnLine";
import type { GroundProbe } from "../../src/home/structure";
import { ReturnWait } from "../../src/home/traits";
import { orderWake, rankWakeOrder } from "../../src/home/wake";

//  The home that sleeps, over records alone: which home sleeps next and
//  when a pass starts and stops, and the order a sleeping home stands in,
//  each piece only once what holds it stands.

const flat: GroundProbe = (_x, y) => y <= 0.6 && y >= -1.5;
const lantern = { x: 0, z: 0 };

const floor = (x: number, z: number, level = 0): PlacedPiece => ({
    piece: HomePiece.Floor,
    cell: [x, level, z],
    quarterTurns: 0,
});
const roof = (x: number, z: number, level: number): PlacedPiece => ({
    piece: HomePiece.Roof,
    cell: [x, level, z],
    quarterTurns: 0,
});
const wall = (isAlongX: boolean, line: number, from: number): PlacedPiece => ({
    piece: HomePiece.Wall,
    ...readWallAnchor(2, isAlongX, line, from, 0),
});
const chest = (x: number, z: number): PlacedPiece => ({
    piece: HomePiece.Chest,
    cell: [x, 0, z],
    quarterTurns: 0,
});

it("stands a floor and the chest on it before its walls, and the roof after the walls that hold it", () => {
    const pieces = [roof(0, 0, 6), chest(0, 0), wall(false, 0, 0), floor(0, 0)];
    const { order, unheld } = orderWake(pieces, [], flat, lantern);
    expect(order.map((index) => pieces[index].piece)).toEqual([
        HomePiece.Floor,
        HomePiece.Chest,
        HomePiece.Wall,
        HomePiece.Roof,
    ]);
    expect(unheld).toEqual([]);
});

it("stands a roof on a wall that already stands, and leaves one nothing holds unheld", () => {
    const standing = [wall(false, 0, 0)];
    expect(orderWake([roof(0, 0, 6)], standing, flat, lantern)).toEqual({
        order: [0],
        unheld: [],
    });
    //  Its wall waits, as for a body in its cells, so the roof waits too.
    expect(orderWake([roof(0, 0, 6)], [], flat, lantern)).toEqual({
        order: [],
        unheld: [0],
    });
});

const at = (piece: HomePiece, x: number, level = 0): PlacedPiece => ({
    piece,
    cell: [x, level, 0],
    quarterTurns: 0,
});

it.each([
    [
        "each floor that holds a station, then the station, before the other floors, walls and roof",
        [
            at(HomePiece.Roof, 20, 6),
            at(HomePiece.Wall, 0),
            at(HomePiece.Torch, 0),
            at(HomePiece.Floor, 8),
            at(HomePiece.Floor, 0),
            at(HomePiece.Chest, 8),
            at(HomePiece.Floor, 4),
            at(HomePiece.LargeKiln, 4),
            at(HomePiece.Fence, 0),
        ],
        [6, 7, 3, 5, 4, 1, 8, 2, 0],
    ],
    [
        "the lowest level whole before the next level's floor and chest",
        [
            at(HomePiece.Chest, 0, 6),
            at(HomePiece.Floor, 0, 6),
            at(HomePiece.Wall, 0),
            at(HomePiece.Floor, 0),
        ],
        [3, 2, 1, 0],
    ],
])("stands %s", (_, pieces, order) => {
    expect(rankWakeOrder(pieces, lantern)).toEqual(order);
});

it("stands a piece with no placement last", () => {
    expect(rankWakeOrder([null, at(HomePiece.Wall, 0)], lantern)).toEqual([
        1, 0,
    ]);
});

it("stands the nearest of the pieces that can stand at once first", () => {
    const pieces = [floor(8, 0), floor(2, 0), floor(-4, 0)];
    expect(orderWake(pieces, [], flat, lantern).order).toEqual([1, 2, 0]);
});

it("starts a pass under the start mark and keeps it going until the stop mark", () => {
    expect(readSleepRoom({ free: 5_000, reserve: 4_400 })).toBe(600);
    expect(isSleepDue(sleepStartRoom - 1, false)).toBe(true);
    expect(isSleepDue(sleepStartRoom, false)).toBe(false);
    expect(isSleepDue(sleepStopRoom - 1, true)).toBe(true);
    expect(isSleepDue(sleepStopRoom, true)).toBe(false);
});

it("puts the longest-absent home to sleep first, the lower entity first on a tie", () => {
    const home = (id: number) => ({ id: () => id }) as unknown as Entity;
    const [early, late, tie] = [home(7), home(3), home(5)];
    expect(pickNextSleeper([])).toBeNull();
    expect(
        pickNextSleeper([
            { lantern: late, absentSinceSeconds: 200 },
            { lantern: early, absentSinceSeconds: 100 },
            { lantern: tie, absentSinceSeconds: 100 },
        ])?.lantern,
    ).toBe(tie);
});

it("words a home's waiting pieces and why, in at most 64 characters", () => {
    expect(readReturnLine(1, ReturnWait.InTheWay)).toBe(
        "1 piece waits to return: something stands in the way",
    );
    expect(readReturnLine(2, ReturnWait.Unheld)).toBe(
        "2 pieces wait to return: nothing holds them up yet",
    );
    expect(readReturnLine(5, ReturnWait.None)).toBe("5 pieces wait to return");
    expect(readReturnLine(1, ReturnWait.HomeFull)).toBe(
        "1 piece waits to return: your home is full",
    );
    expect(readReturnLine(0, ReturnWait.Unreadable)).toBe(
        "Your home cannot return right now. This is not your fault.",
    );
    for (const reason of Object.values(ReturnWait))
        expect(readReturnLine(150, reason).length).toBeLessThanOrEqual(64);
});
