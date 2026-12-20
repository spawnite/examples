// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { readTickRate } from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { game } from "../src/game";

//  The rates the game's room runs at, read from a room started on the
//  game's own definition with no rate named at its start, as a published
//  room starts where the platform's order names none: its ticks a second
//  on the room and on a page once its welcome lands, and the sends a page
//  receives in a second of the room's time.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

it("runs its room at 20 ticks and 20 sends a second, and a page takes the rate from its welcome", async () => {
    room = await startTestRoom({ game, scene: () => null });
    const opened = room;
    const [ada] = await opened.joinPages([{ name: "Ada" }]);
    await opened.play(1);

    expect([readTickRate(opened.world), readTickRate(ada.world)]).toEqual([
        20, 20,
    ]);
    //  Each send acknowledges the player whose character it carries, so
    //  each lands on the page as a frame.
    const before = ada.frames.length;
    await opened.play(1);
    expect(ada.frames.length - before).toBe(20);
}, 180_000);

//  A page's world starts at the game's own 20, so a room started at
//  another rate shows the page taking the room's from its welcome.
it("steps a page at the rate its room was started at, over the game's declared 20", async () => {
    room = await startTestRoom({ game, scene: () => null, tickRate: 30 });
    const opened = room;
    const [ada] = await opened.joinPages([{ name: "Ada" }]);
    await opened.play(1);

    expect([readTickRate(opened.world), readTickRate(ada.world)]).toEqual([
        30, 30,
    ]);
    const before = ada.frames.length;
    await opened.play(1);
    expect(ada.frames.length - before).toBe(30);
}, 180_000);
