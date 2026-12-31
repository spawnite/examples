// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import { Ray, Vector3 } from "three";
import {
    castCoverRay,
    readControlled,
    teleport,
    TransformTrait,
    type AuthoritativeStep,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { game } from "../../src/game";
import { GatheringNodes, listFelled } from "../../src/gathering/GatheringNodes";
import { findOrSpawnNode } from "../../src/gathering/nodeEntities";
import {
    findNodeEntity,
    GatherNodeTrait,
    renewAtDawn,
    writeNodeState,
} from "../../src/gathering/nodes";
import { noteNodeHit } from "../../src/gathering/motion";
import { nodeHealth } from "../../src/gathering/kinds";
import type { HandPlacedSite } from "../../src/gathering/scatter";
import { NodeKind } from "../../src/gathering/resources";
import { interestRadius } from "../../src/room";
import { Floor } from "../floor";

//  A felled marked tree draws as a stump on every page at every distance,
//  as the room's solids hold it: on the page beside it, on a page 200 m
//  away, past the interest radius that holds its node entity, and on a
//  page that joins after the felling. At the dawn that makes it whole
//  again, every page draws it whole. A real room and three players'
//  pages.

/** A marked tree 200 m from the spawn, where the players join. */
const tree: HandPlacedSite = {
    id: "test-far-tree",
    kind: NodeKind.MarkedTree,
    x: 200,
    z: 0,
    tree: { height: 18, age: 1, pick: 0 },
};
const sites = [tree];

function FarTree() {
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

/** The page's word on the tree: its swings left where the page draws it
 *  struck or felled, and whether it holds the tree's node entity; null
 *  where it draws it whole. */
function readTree(page: TestPage) {
    const felled = listFelled(page.world).find(({ site }) => site === tree.id);
    return felled
        ? {
              health: felled.state.health,
              holdsNode: felled.state.entity !== null,
          }
        : null;
}

/** Where `page`'s character stands on the room. */
function requireCharacter(room: TestRoom, page: TestPage): Entity {
    const [character] = readControlled(room.world, page.player);
    if (!character) throw new Error(`${page.name} has no character.`);
    return character;
}

/** Metres from `character` to the tree, on the room. */
function measureToTree(character: Entity) {
    const at = character.get(TransformTrait)?.position;
    if (!at) throw new Error("The character stands nowhere.");
    return Math.hypot(at.x - tree.x, at.z - tree.z);
}

it(
    "draws a felled marked tree as a stump on a page past the interest radius and on one that joins after, and whole after its last dawn",
    { timeout: 180_000 },
    async () => {
        room = await startTestRoom({ game, scene: FarTree });
        const ada = await room.joinPage({ name: "Ada" });
        const bea = await room.joinPage({ name: "Bea" });
        const adaCharacter = requireCharacter(room, ada);
        const beaCharacter = requireCharacter(room, bea);
        //  Ada walks up to the tree; Bea stays at the spawn, 200 m off.
        await room.runAuthoritativeSystem((step) =>
            teleport(step, adaCharacter, {
                position: { x: tree.x - 1.5, y: 1, z: tree.z },
            }),
        );
        await room.play(1);
        expect(measureToTree(beaCharacter)).toBeGreaterThan(interestRadius * 3);
        //  Ada fells it, through the node state's one writer.
        await room.runAuthoritativeSystem((step: AuthoritativeStep) => {
            const found = findOrSpawnNode(step, tree.id, adaCharacter);
            if (typeof found === "string")
                throw new Error(`The room refused the tree: ${found}.`);
            const { node } = found;
            writeNodeState(step, step.world, node, {
                health: 0,
                dawnsLeft: 2,
            });
        });
        await room.play(1);
        //  Ada's page holds the node, felled; Bea's holds no node, and
        //  still draws a stump.
        expect(readTree(ada)).toEqual({ health: 0, holdsNode: true });
        expect(bea.findPageEntity(adaCharacter)).toBeNull();
        expect(readTree(bea)).toEqual({ health: 0, holdsNode: false });
        //  Cy joins at the spawn, 200 m off, after the felling.
        const cy = await room.joinPage({ name: "Cy" });
        await room.play(1);
        expect(measureToTree(requireCharacter(room, cy))).toBeGreaterThan(
            interestRadius * 3,
        );
        expect(readTree(cy)).toEqual({ health: 0, holdsNode: false });
        //  The first dawn leaves it felled; the second makes it whole on
        //  every page.
        await room.runAuthoritativeSystem((step) => {
            renewAtDawn(step, step.world, true);
        });
        await room.play(1);
        expect(readTree(bea)).toEqual({ health: 0, holdsNode: false });
        await room.runAuthoritativeSystem((step) => {
            renewAtDawn(step, step.world, false);
        });
        await room.runAuthoritativeSystem((step) => {
            renewAtDawn(step, step.world, true);
        });
        await room.play(1);
        expect(readTree(ada)).toBeNull();
        expect(readTree(bea)).toBeNull();
        expect(readTree(cy)).toBeNull();
    },
);

it(
    "lists a whole tree the page heard its own standing hit on as struck, so its shaking copy draws the blow before the room's health reaches it, and one it last drew falling as whole",
    { timeout: 180_000 },
    async () => {
        room = await startTestRoom({ game, scene: FarTree });
        const ada = await room.joinPage({ name: "Ada" });
        const adaCharacter = requireCharacter(room, ada);
        await room.runAuthoritativeSystem((step) =>
            teleport(step, adaCharacter, {
                position: { x: tree.x - 1.5, y: 1, z: tree.z },
            }),
        );
        await room.play(1);
        const node = findNodeEntity(ada.world, tree.id);
        if (!node) throw new Error("Ada's page holds no node for the tree.");
        expect(readTree(ada)).toBeNull();
        //  Her drawn strike, ahead of the room's hit.
        noteNodeHit(ada.world, node, { health: 1, fallX: 1, fallZ: 0 }, 0);
        expect(readTree(ada)).toEqual({ health: nodeHealth, holdsNode: true });
        //  A fall this page drew of it before a dawn renewed it moves it
        //  out of its whole batch no longer.
        noteNodeHit(ada.world, node, { health: 0, fallX: 1, fallZ: 0 }, 1);
        expect(readTree(ada)).toBeNull();
    },
);

/** A heartwood 200 m from the spawn, the other way: a Deep node, whose
 *  entity carries its solid and whose stump the ledger carries past it. */
const heartwood: HandPlacedSite = {
    id: "test-far-heartwood",
    kind: NodeKind.Heartwood,
    x: -200,
    z: 0,
};
const deepSites = [heartwood];

function FarHeartwood() {
    return (
        <>
            <Floor />
            <GatheringNodes sites={deepSites} />
        </>
    );
}

it(
    "draws a felled heartwood as a stump on a page past the interest radius, from the ledger, with no solid left in the room",
    { timeout: 180_000 },
    async () => {
        room = await startTestRoom({ game, scene: FarHeartwood });
        const ada = await room.joinPage({ name: "Ada" });
        const bea = await room.joinPage({ name: "Bea" });
        const adaCharacter = requireCharacter(room, ada);
        await room.runAuthoritativeSystem((step) =>
            teleport(step, adaCharacter, {
                position: { x: heartwood.x + 2, y: 1, z: heartwood.z },
            }),
        );
        await room.play(1);
        /** What the room's cover meets on a level line through the trunk. */
        const across = () => {
            const node = room!.world
                .query(GatherNodeTrait)
                .find(
                    (entity) =>
                        entity.get(GatherNodeTrait)?.siteId === heartwood.id,
                );
            const foot = node?.get(TransformTrait)?.position;
            if (!node || !foot)
                throw new Error("The heartwood stands nowhere.");
            const hit = castCoverRay(room!.world, {
                ray: new Ray(
                    new Vector3(foot.x - 3, foot.y + 1.4, foot.z),
                    new Vector3(1, 0, 0),
                ),
                range: 6,
            });
            return hit?.entity === node;
        };
        expect(across()).toBe(true);
        await room.runAuthoritativeSystem((step: AuthoritativeStep) => {
            const found = findOrSpawnNode(step, heartwood.id, adaCharacter);
            if (typeof found === "string")
                throw new Error(`The room refused the heartwood: ${found}.`);
            const { node } = found;
            writeNodeState(step, step.world, node, {
                health: 0,
                dawnsLeft: 2,
            });
        });
        await room.play(1);
        expect(across()).toBe(false);
        //  Bea, at the spawn 200 m off, holds no node and draws a stump.
        const beaFelled = listFelled(bea.world).find(
            ({ site }) => site === heartwood.id,
        );
        expect(beaFelled?.state).toEqual({ entity: null, health: 0 });
    },
);
