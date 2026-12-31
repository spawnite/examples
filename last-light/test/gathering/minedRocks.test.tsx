// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    ColliderTrait,
    readControlled,
    readTrait,
    teleport,
    type AuthoritativeStep,
    type Entity,
    type World,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { game } from "../../src/game";
import { GatheringNodes } from "../../src/gathering/GatheringNodes";
import { findOrSpawnNode } from "../../src/gathering/nodeEntities";
import {
    GatherNodeTrait,
    readMinedRocks,
    renewAtDawn,
    writeNodeState,
} from "../../src/gathering/nodes";
import type { HandPlacedSite } from "../../src/gathering/scatter";
import { NodeKind } from "../../src/gathering/resources";
import { Floor } from "../floor";

//  A mined outcrop's stone draws broken on every page at every distance while
//  the room holds it mined, and whole once the room renews it, whatever
//  the page saw: on the page that mined it and walked away, on a page that
//  never saw the strike, on one that joins after it and on one that drops
//  and rejoins. The dawns come from the room's step alone, so no page's
//  world sees them, and the page that mined it is hidden through both, as
//  a tab a player switched away from. A real room and three players'
//  pages. `MineralRocks.test.tsx` reads the rock the ledger draws. The
//  last test stands two players beside the rock as it is mined and reads
//  its solid on the room and on each page, and on a page that joins late.

/** An outcrop 200 m from the spawn, where the players join. */
const outcrop: HandPlacedSite = {
    id: "test-far-outcrop",
    kind: NodeKind.OreOutcrop,
    x: 200,
    z: 0,
};
const sites = [outcrop];

/** The outcrop on a floor that runs under the spawn too. */
function FarOutcrop() {
    return (
        <>
            <Floor />
            <GatheringNodes sites={sites} />
        </>
    );
}

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** Whether `page` draws the outcrop's stone broken. */
function isBroken(page: TestPage) {
    return readMinedRocks(page.world).includes(outcrop.id);
}

/** Whether `world` holds the outcrop's node entity. */
function holdsNode(world: World) {
    return world
        .query(GatherNodeTrait)
        .some((entity) => entity.get(GatherNodeTrait)?.siteId === outcrop.id);
}

/** Where `page`'s character stands on the room. */
function requireCharacter(room: TestRoom, page: TestPage): Entity {
    const [character] = readControlled(room.world, page.player);
    if (!character) throw new Error(`${page.name} has no character.`);
    return character;
}

/** One dawn on the room's step alone: the clock leaves its dawn, then
 *  turns to it. */
async function passDawn(room: TestRoom) {
    await room.runAuthoritativeSystem((step) => {
        renewAtDawn(step, step.world, false);
    });
    await room.runAuthoritativeSystem((step) => {
        renewAtDawn(step, step.world, true);
    });
}

it(
    "lists a mined outcrop on every page that holds no node for it, a late joiner's, a rejoined page's and a hidden page's, and on none once the room renews it",
    { timeout: 180_000 },
    async () => {
        room = await startTestRoom({ game, scene: FarOutcrop });
        const ada = await room.joinPage({ name: "Ada" });
        const bea = await room.joinPage({ name: "Bea" });
        const adaCharacter = requireCharacter(room, ada);
        //  Ada walks up to the outcrop; Bea stays at the spawn, 200 m off.
        await room.runAuthoritativeSystem((step) =>
            teleport(step, adaCharacter, {
                position: { x: outcrop.x - 1.5, y: 1, z: outcrop.z },
            }),
        );
        await room.play(1);
        expect(isBroken(bea)).toBe(false);
        //  Ada mines it, through the node state's one writer.
        await room.runAuthoritativeSystem((step: AuthoritativeStep) => {
            const found = findOrSpawnNode(step, outcrop.id, adaCharacter);
            if (typeof found === "string")
                throw new Error(`The room refused the outcrop: ${found}.`);
            const { node } = found;
            writeNodeState(step, step.world, node, {
                health: 0,
                dawnsLeft: 2,
            });
        });
        await room.play(1);
        expect(holdsNode(ada.world)).toBe(true);
        expect(isBroken(ada)).toBe(true);
        //  Bea never saw the strike and holds no node: broken from the
        //  list.
        expect(holdsNode(bea.world)).toBe(false);
        expect(isBroken(bea)).toBe(true);
        //  Cy joins after the strike, and Bea drops and rejoins: each
        //  reads the list from its welcome.
        const cy = await room.joinPage({ name: "Cy" });
        await bea.drop();
        await bea.rejoin();
        await room.play(1);
        expect(holdsNode(cy.world)).toBe(false);
        expect(isBroken(cy)).toBe(true);
        expect(isBroken(bea)).toBe(true);
        //  Ada walks back to the spawn, past the struck node's interest.
        await room.runAuthoritativeSystem((step) =>
            teleport(step, adaCharacter, { position: { x: 0, y: 1, z: 0 } }),
        );
        await room.play(2);
        expect(holdsNode(ada.world)).toBe(false);
        expect(isBroken(ada)).toBe(true);
        //  Ada hides her tab: her page runs no frame through both dawns.
        await ada.hide();
        //  Its first dawn leaves it mined; its second renews it on every
        //  page, with no node streamed to any.
        await passDawn(room);
        await room.play(1);
        expect(isBroken(bea)).toBe(true);
        await passDawn(room);
        await room.play(1);
        expect(isBroken(bea)).toBe(false);
        //  Ada comes back: her first frame draws it whole.
        await ada.show();
        await room.play(1);
        for (const page of [ada, bea, cy]) {
            expect(holdsNode(page.world)).toBe(false);
            expect(isBroken(page)).toBe(false);
        }
    },
);

/** The outcrop's node on `world` and its one collider: the node's health,
 *  its corners and whether it is a trigger. */
function readRockSolid(world: World) {
    const node = world
        .query(GatherNodeTrait)
        .find((entity) => entity.get(GatherNodeTrait)?.siteId === outcrop.id);
    const held = node && readTrait(node, ColliderTrait)?.colliders[0];
    if (!node || !held || held.shape.type !== "convex-hull")
        throw new Error("The world holds no hull for the outcrop's node.");
    return {
        health: node.get(GatherNodeTrait)?.health,
        points: [...(held.shape.points ?? [])],
        trigger: held.trigger,
    };
}

/** That a page's solid is the room's: the wire carries a hull's corners to
 *  0.1 mm. */
function expectSameSolid(
    onPage: ReturnType<typeof readRockSolid>,
    onRoom: ReturnType<typeof readRockSolid>,
) {
    expect(onPage.health).toBe(onRoom.health);
    expect(onPage.trigger).toBe(onRoom.trigger);
    expect(onPage.points).toHaveLength(onRoom.points.length);
    onPage.points.forEach((value, index) =>
        expect(Math.abs(value - onRoom.points[index])).toBeLessThan(1e-4),
    );
}

it(
    "stands each stage's solid of a struck outcrop alike on the room and on every page beside it, a late joiner's too, and a trigger once spent",
    { timeout: 180_000 },
    async () => {
        room = await startTestRoom({ game, scene: FarOutcrop });
        const ada = await room.joinPage({ name: "Ada" });
        const bea = await room.joinPage({ name: "Bea" });
        //  Ada west of the rock and Bea east of it.
        for (const [page, x] of [
            [ada, outcrop.x - 1.6],
            [bea, outcrop.x + 1.6],
        ] as const) {
            const character = requireCharacter(room, page);
            await room.runAuthoritativeSystem((step) =>
                teleport(step, character, {
                    position: { x, y: 1, z: outcrop.z },
                }),
            );
        }
        await room.play(1);
        const adaCharacter = requireCharacter(room, ada);
        const seen: number[][] = [];
        for (const health of [24, 18, 12, 6, 0]) {
            await room.runAuthoritativeSystem((step: AuthoritativeStep) => {
                const found = findOrSpawnNode(step, outcrop.id, adaCharacter);
                if (typeof found === "string")
                    throw new Error(`The room refused the outcrop: ${found}.`);
                writeNodeState(step, step.world, found.node, {
                    health,
                    dawnsLeft: health === 0 ? 2 : 0,
                });
            });
            await room.play(1);
            const onRoom = readRockSolid(room.world);
            expect(onRoom.health).toBe(health);
            expect(onRoom.trigger).toBe(health === 0);
            for (const page of [ada, bea])
                expectSameSolid(readRockSolid(page.world), onRoom);
            seen.push(onRoom.points);
            if (health === 6) {
                //  Cy joins at the last piece and walks up to it.
                const cy = await room.joinPage({ name: "Cy" });
                const cyCharacter = requireCharacter(room, cy);
                await room.runAuthoritativeSystem((step) =>
                    teleport(step, cyCharacter, {
                        position: { x: outcrop.x, y: 1, z: outcrop.z + 1.6 },
                    }),
                );
                await room.play(1);
                expectSameSolid(readRockSolid(cy.world), onRoom);
            }
        }
        //  Five healths, three shapes: 24 and 18 the whole rock's, 12 the
        //  half's, and 6 and the spent trigger the last piece's.
        expect(new Set(seen.map((points) => points.join())).size).toBe(3);
    },
);
