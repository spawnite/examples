// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { TransformTrait, type World } from "@spawnite/engine/core";
import { readWritableWorld, setUnixSeconds } from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { game } from "../../src/game";
import { products } from "../../src/products";
import { scatterSeasonPines } from "../../src/christmas/placements";
import { townMap } from "../../src/scenes/Town";
import { FarmOrTown } from "../../src/scenes/FarmOrTown";

//  The town's pines stand solid in its room, so the room and every page
//  wear the season by the room's clock. Each end's own date is held on the
//  other side of the first of December, so an end that read its own would
//  stand or draw the pines the room does not.

let room: TestRoom | undefined;
afterEach(async () => {
    vi.useRealTimers();
    await room?.close();
    room = undefined;
});

/** 1 December 2026, 00:00 UTC, in Unix seconds. */
const seasonOpens = Date.UTC(2026, 11, 1) / 1000;
/** Seconds either side of it the room's clock stands. */
const aside = 30;
/** Seconds either side of it each end's own date stands: two days, so
 *  the date falls on that side in every time zone. */
const ownAside = 2 * 86_400;

/** The town's season pieces, each where it stands. */
const pieces = scatterSeasonPines(townMap);

/** How many of the town's season pieces `world` stands a body at. */
const countPieces = (world: World) =>
    pieces.filter(({ at: [x, z] }) =>
        world.query(TransformTrait).some((entity) => {
            const position = entity.get(TransformTrait)?.position;
            return (
                !!position &&
                Math.abs(position.x - x) < 0.01 &&
                Math.abs(position.z - z) < 0.01
            );
        }),
    ).length;

it.for([
    { name: "opens", clock: seasonOpens + aside, own: seasonOpens - ownAside },
    {
        name: "stays shut",
        clock: seasonOpens - aside,
        own: seasonOpens + ownAside,
    },
])(
    "$name: the town's season on the room and its pages by the room's clock",
    { timeout: 180_000 },
    async ({ clock, own }) => {
        vi.useFakeTimers({ toFake: ["Date"], now: own * 1000 });
        room = await startTestRoom({
            game,
            scene: FarmOrTown,
            products,
            saves: true,
        });
        const opened = room;
        const pages = await opened.joinPages([{ name: "Ada" }, { name: "Bo" }]);
        setUnixSeconds(readWritableWorld(opened.world), clock);
        await opened.play(2);
        const isOn = clock > seasonOpens;
        const counts = [opened.world, ...pages.map(({ world }) => world)].map(
            countPieces,
        );
        expect(counts[0] > 0).toBe(isOn);
        expect(new Set(counts).size).toBe(1);
    },
);
