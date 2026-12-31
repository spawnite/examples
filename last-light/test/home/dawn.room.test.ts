// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    addTrait,
    box,
    createGroundSurface,
    definePrefab,
    GroundTrait,
    readControlled,
    readPlayerId,
    readTickRate,
    readUnixSeconds,
    spawn,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import { placePiece } from "@spawnite/engine/building";
import { terrainMap } from "@spawnite/schema";
import {
    drainEvents,
    readHeldEvents,
    readWritableWorld,
} from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { game } from "../../src/game";
import { HomeStandsEvent } from "../../src/home/dawn";
import { returnPiece, takePiece } from "../../src/home/fade";
import { homePieces } from "../../src/home/kit";
import { readCellAt, readNearestLevel } from "../../src/home/layout";
import { Facing, HomePiece } from "../../src/home/pieces";
import { linkPieceLantern } from "../../src/home/settle";
import { HomeGoneTrait } from "../../src/home/traits";
import { readTankSeconds } from "../../src/lantern/lantern";
import { spawnTestLantern } from "../group/fixtures";

//  The dawn line through a real room: the member's page hears it once, a
//  page outside the group hears nothing, and a member whose page dropped
//  while the home returned hears nothing of it on the rejoin.
//  test/home/dawn.test.ts holds the night's own cases.

const roomGround = definePrefab("dawnRoomGround", {
    collider: { shape: box({ size: [400, 1, 400] }) },
});

const flatSurface = createGroundSurface({
    ...terrainMap,
    size: 640,
    cell: 16,
    hills: { ...terrainMap.hills, amplitude: 0 },
    regions: {},
    paths: {},
    props: {},
    rim: 0,
});

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** A room with Ada's home, one floor linked to her lantern, and the pages
 *  of Ada and of Cy, who is not in her group. */
async function openHome() {
    const opened = await startTestRoom({ game, scene: () => null });
    room = opened;
    //  Before the players, who fall where nothing is under them.
    await opened.runAuthoritativeSystem((step) => {
        const ground = spawn(step, roomGround, { position: [0, -0.5, 0] });
        addTrait(step, ground, GroundTrait, { surface: flatSurface });
    });
    const ada = await opened.joinPage({ name: "Ada" });
    const cy = await opened.joinPage({ name: "Cy" });
    const adaId = readPlayerId(ada.player);
    const [character] = readControlled(opened.world, ada.player);
    const feet = character?.get(TransformTrait)?.position;
    if (!feet) throw new Error("Ada's character has no position.");
    const floor = await opened.runAuthoritativeSystem((step) => {
        spawnTestLantern(readWritableWorld(opened.world), {
            position: [feet.x, feet.y, feet.z],
            level: 2,
            emptyAtSeconds: readUnixSeconds(opened.world) + readTankSeconds(2),
            planter: adaId,
            isPrefab: true,
        });
        const placed = placePiece(step, homePieces[HomePiece.Floor], {
            cell: [
                readCellAt(feet.x) + 2,
                readNearestLevel(feet.y),
                readCellAt(feet.z),
            ],
            quarterTurns: 0,
            variant: Facing.Wood,
            placedBy: adaId,
        });
        if ("refusal" in placed || !placed.entity)
            throw new Error("The floor did not place.");
        linkPieceLantern(step, placed.entity);
        return placed.entity;
    });
    await opened.play(0.5);
    return { opened, ada, cy, floor };
}

/** Plays `seconds` a tick at a time, and counts the dawn lines each of
 *  `pages` heard in them. */
async function listen(
    opened: TestRoom,
    pages: readonly TestPage[],
    seconds: number,
) {
    const heard = pages.map(() => 0);
    const tick = 1 / readTickRate(opened.world);
    for (let played = 0; played < seconds; played += tick) {
        await opened.play(tick);
        pages.forEach((page, index) => {
            heard[index] += readHeldEvents(page.world, HomeStandsEvent).length;
            drainEvents(page.world);
        });
    }
    return heard;
}

/** Takes `floor` for a night and returns it, as the night's sweep and its
 *  end do, and counts what `pages` heard over both. */
async function takeAndReturn(
    opened: TestRoom,
    floor: Entity,
    pages: readonly TestPage[],
) {
    await opened.runAuthoritativeSystem((step) => takePiece(step, floor));
    const whileGone = await listen(opened, pages, 0.3);
    await opened.runAuthoritativeSystem((step) => {
        if (floor.has(HomeGoneTrait)) returnPiece(step, floor);
    });
    const back = await listen(opened, pages, 1);
    expect(floor.has(HomeGoneTrait)).toBe(false);
    return back.map((count, index) => count + whileGone[index]);
}

it(
    "tells the member's page once and a page outside the group nothing",
    { timeout: 180_000 },
    async () => {
        const { opened, ada, cy, floor } = await openHome();
        await listen(opened, [ada, cy], 0.2);
        expect(await takeAndReturn(opened, floor, [ada, cy])).toEqual([1, 0]);
    },
);

it(
    "tells a page that dropped while its home returned nothing on the rejoin, and the next return once",
    { timeout: 180_000 },
    async () => {
        const { opened, ada, cy, floor } = await openHome();
        await listen(opened, [ada, cy], 0.2);
        await ada.drop();
        expect(await takeAndReturn(opened, floor, [cy])).toEqual([0]);
        await ada.rejoin();
        expect(await listen(opened, [ada], 2)).toEqual([0]);
        expect(await takeAndReturn(opened, floor, [ada])).toEqual([1]);
    },
);
