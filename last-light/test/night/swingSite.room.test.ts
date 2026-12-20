// @vitest-environment node
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { createElement } from "react";
import { Vector3 } from "three";
import { NavMeshAround } from "@spawnite/engine";
import {
    readControlled,
    readGameSeconds,
    readLocalCharacter,
    sendCommand,
    sendWalk,
    teleport,
    TransformTrait,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { inventory } from "@spawnite/engine/inventory";
import { game } from "../../src/game";
import { ForestEdge } from "../../src/scenes/ForestEdge";
import { valleySpawn } from "../../src/lantern/valley";
import { readGroundHeight } from "../../src/night/ground";
import { gathering } from "../../src/gathering/gathering.plugin";
import { readFelledTrees } from "../../src/gathering/nodes";
import { NodeKind, Tool } from "../../src/gathering/resources";
import { isToolCarried } from "../../src/woodsman/toolCarry";
import { readPageScatter } from "../../src/gathering/scatter";
import { swingUntilSpent } from "./swingSite";

//  The first session's scripted player, test/night/firstSession.page.ts,
//  fells a marked tree the moment its walk arrives, on a page that runs
//  well ahead of the room. The walk is predicted, so the page's character
//  arrives a lead before the room's copy; the swing is judged on the
//  room's copy as it lands. The page run itself is
//  firstSession.extended.test.ts.

vi.hoisted(() => {
    process.env.SCENE_GAME_MAP = "valley";
});
afterAll(() => {
    delete process.env.SCENE_GAME_MAP;
});

/** The first session's plot on the valley. */
const plot = { x: 0, z: 83 };
/** The marked tree nearest the plot, 7 m off. */
const treeId = "marked-tree:67:857";
/** Milliseconds a message and its answer take there and back: a page
 *  whose lead over the room is most of a second, as the first session's
 *  page runs on a loaded machine (708 ms read on 2026-11-15). */
const latencyMilliseconds = 1200;

//  The first session's script walks on a play start page, which builds the
//  client navmesh with ?clientNavMesh=on. The Node test has no page address.
function SwingSiteValley() {
    type ForestEdgeProps = NonNullable<Parameters<typeof ForestEdge>[0]>;
    return createElement<ForestEdgeProps>(ForestEdge, {
        map: "valley",
        navMesh: { around: NavMeshAround.Invokers },
        spawn: valleySpawn,
    });
}

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

it("fells a marked tree from where the walk arrives, though the room's copy of the character arrives a lead later", async () => {
    room = await startTestRoom({ game, scene: SwingSiteValley });
    const opened = room;
    const ada = await opened.joinPage({
        name: "Ada",
        link: { latencyMilliseconds, jitterMilliseconds: 20 },
    });
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada's page has no keeper.");
    await opened.runAuthoritativeSystem((step) =>
        teleport(step, keeper, {
            position: new Vector3(
                plot.x,
                readGroundHeight(step.world, plot.x, plot.z),
                plot.z,
            ),
        }),
    );
    await opened.play(2);
    const local = readLocalCharacter(ada.world);
    const site = readPageScatter(ada.world)?.sites.find(
        ({ id }) => id === treeId,
    );
    if (!local || !site) throw new Error("No keeper or tree on the page.");
    expect(site.kind).toBe(NodeKind.MarkedTree);

    //  The axe in hand from the start kit's hotbar slot, 4, as the
    //  script presses it: the revolver's stow and the axe's equip.
    await opened.playUntil(
        sendCommand(
            ada.world,
            inventory.commands.select,
            { hotbarSlot: 2 },
            { entity: local },
        ),
    );
    await opened.play(1.5);
    expect(isToolCarried(keeper, Tool.Axe)).toBe(true);

    //  The script's stand: 1.6 m short of the trunk, toward the plot.
    const feet = () =>
        local.get(TransformTrait)?.position ?? new Vector3(Infinity);
    const away = Math.hypot(site.x - feet().x, site.z - feet().z);
    const stand = {
        x: site.x + ((feet().x - site.x) / away) * 1.6,
        z: site.z + ((feet().z - site.z) / away) * 1.6,
    };
    sendWalk(
        ada.world,
        local,
        new Vector3(
            stand.x,
            readGroundHeight(ada.world, stand.x, stand.z),
            stand.z,
        ),
    );
    await opened.playUntil(
        () => Math.hypot(feet().x - stand.x, feet().z - stand.z) < 1.2,
        { maxSeconds: 20 },
    );

    const swung = await swingUntilSpent({
        swing: () =>
            opened.playUntil(
                sendCommand(
                    ada.world,
                    gathering.commands.swing,
                    {
                        kind: site.kind,
                        x: Math.round(site.x * 10),
                        z: Math.round(site.z * 10),
                    },
                    { entity: local },
                ),
            ),
        isSpent: () => readFelledTrees(ada.world).includes(site.id),
        awaitRoom: () => {
            const at = readGameSeconds(ada.world);
            return opened.playUntil(() => readGameSeconds(opened.world) >= at);
        },
        wait: (milliseconds) => opened.play(milliseconds / 1000),
        now: () => readGameSeconds(opened.world),
    });
    expect(swung.last, `${swung.swings} swings`).not.toBe("out-of-reach");
    expect(readFelledTrees(ada.world)).toContain(site.id);
}, 400_000);
