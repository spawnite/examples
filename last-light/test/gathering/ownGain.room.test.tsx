// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    readControlled,
    readLocalCharacter,
    readUnixSeconds,
    sendCommand,
    teleport,
    type Entity,
} from "@spawnite/engine/core";
import {
    addItem,
    countItem,
    inventory,
    InventoryTrait,
} from "@spawnite/engine/inventory";
import { readWritableWorld, setUnixSeconds } from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { game } from "../../src/game";
import { readSiteId } from "../../src/gathering/bands";
import { gathering } from "../../src/gathering/gathering.plugin";
import { GatheringNodes } from "../../src/gathering/GatheringNodes";
import { findNodeEntity, GatherNodeTrait } from "../../src/gathering/nodes";
import { predictStrokeGain } from "../../src/gathering/ownGain";
import { NodeKind, nodeGathers, Tool } from "../../src/gathering/resources";
import { isRichSite, readRichDraw } from "../../src/gathering/rich";
import type { HandPlacedSite } from "../../src/gathering/scatter";
import { cycleSeconds } from "../../src/night/clock";
import { Floor } from "../floor";

//  A player's own page reads each stroke's gain as the room will pay it,
//  over a real room's link: the tree's first stroke from the page's own
//  scatter, and each later one from the yield the first stroke kept,
//  which a dawn that turns the tree rich or plain mid-harvest does not
//  change, on the chopper's page and on a page that joined after the
//  first stroke. test/gathering/ownGain.test.ts reads each tree's strokes
//  on a world played alone.

/** A marked tree by the spawn, sized, so its yield is its site's own and
 *  not its kind's. */
const tree: HandPlacedSite = {
    id: readSiteId(NodeKind.MarkedTree, 12, 0),
    kind: NodeKind.MarkedTree,
    x: 12,
    z: 0,
    tree: { height: 18, age: 1, pick: 0 },
};
const sites = [tree];

function Stand() {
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

/** `page`'s keeper beside the tree with the hatchet in hand, on the room
 *  and on the page. */
async function readyKeeper(room: TestRoom, page: TestPage, offset: number) {
    await room.playUntil(() => readLocalCharacter(page.world) !== null, {
        maxSeconds: 5,
    });
    const [keeper] = readControlled(room.world, page.player);
    if (!keeper) throw new Error(`${page.name} has no keeper on the room.`);
    await room.runAuthoritativeSystem((step) => {
        teleport(step, keeper, {
            position: { x: tree.x - 1, y: 1, z: tree.z + offset },
        });
        addItem(step, keeper, { item: Tool.Axe, count: 1 });
    });
    await room.play(1);
    const own = readLocalCharacter(page.world);
    if (!own) throw new Error(`${page.name}'s page has no own keeper.`);
    const hotbarSlot =
        keeper
            .get(InventoryTrait)
            ?.stacks.findIndex((stack) => stack?.item === Tool.Axe) ?? -1;
    void sendCommand(
        page.world,
        inventory.commands.select,
        { hotbarSlot },
        { entity: own },
    );
    await room.play(1);
    return { keeper, own };
}

/** The tree's entity on `world`, which its gathering stands near a
 *  player. */
function requireTree(world: TestRoom["world"] | TestPage["world"]): Entity {
    const node = findNodeEntity(world, tree.id);
    if (!node) throw new Error("No entity stands for the tree.");
    return node;
}

/** What `page` reads its keeper's next stroke at the tree to pay. */
function predictOn(page: TestPage, own: Entity) {
    return predictStrokeGain(page.world, own, requireTree(page.world))?.count;
}

/** One swing at the tree from `page`'s keeper `own`, `keeper` on the
 *  room: what the room's take put in his bag, once the page holds the
 *  tree's health after it. */
async function swingFrom(
    room: TestRoom,
    page: TestPage,
    { own, keeper }: { own: Entity; keeper: Entity },
) {
    const { item } = nodeGathers[tree.kind];
    const before = countItem(keeper, item);
    const answer = sendCommand(
        page.world,
        gathering.commands.swing,
        {
            kind: tree.kind,
            x: Math.round(tree.x * 10),
            z: Math.round(tree.z * 10),
        },
        { entity: own },
    );
    await room.playUntil(answer, { maxSeconds: 3 });
    await room.playUntil(() => countItem(keeper, item) > before, {
        maxSeconds: 3,
    });
    const gather = nodeGathers[tree.kind];
    await room.play(gather.swingSeconds + gather.recoverySeconds + 0.5);
    expect(requireTree(page.world).get(GatherNodeTrait)?.health).toBe(
        requireTree(room.world).get(GatherNodeTrait)?.health,
    );
    return countItem(keeper, item) - before;
}

/** Moves the room's clock to the next dawn that draws the tree the other
 *  way, rich for plain or plain for rich. */
async function turnTheDawn(room: TestRoom) {
    const now = readUnixSeconds(room.world);
    const wasRich = isRichSite(tree, readRichDraw(room.world, now));
    let cycle = Math.floor(now / cycleSeconds) + 1;
    while (
        isRichSite(tree, readRichDraw(room.world, cycle * cycleSeconds)) ===
        wasRich
    )
        cycle++;
    await room.runAuthoritativeSystem(() => {
        setUnixSeconds(
            readWritableWorld(room.world),
            cycle * cycleSeconds + 60,
        );
    });
    await room.play(1);
}

it(
    "reads each stroke's gain on the chopper's page and a later joiner's as the room pays it, across a dawn mid-harvest",
    { timeout: 180_000 },
    async () => {
        room = await startTestRoom({ game, scene: Stand });
        const [ada] = await room.joinPages([
            { name: "Ada", link: { latencyMilliseconds: 100 } },
        ]);
        if (!ada) throw new Error("Ada did not join.");
        const adaKeeper = await readyKeeper(room, ada, 0);
        const { own } = adaKeeper;
        const first = predictOn(ada, own);
        expect(first).toBeGreaterThan(0);
        expect(await swingFrom(room, ada, adaKeeper)).toBe(first);
        //  The dawn turns the tree the other way: the strokes left pay
        //  from the yield the first stroke kept.
        await turnTheDawn(room);
        const bea = await room.joinPage({
            name: "Bea",
            link: { latencyMilliseconds: 0 },
        });
        const beaKeeper = await readyKeeper(room, bea, 0.6);
        const strokes = nodeGathers[tree.kind].swings;
        for (let stroke = 1; stroke < strokes; stroke++) {
            const predicted = predictOn(ada, own);
            //  Bea's page, which never saw the first stroke, reads the
            //  same of her own next stroke.
            expect(predictOn(bea, beaKeeper.own)).toBe(predicted);
            expect(await swingFrom(room, ada, adaKeeper)).toBe(predicted);
        }
    },
);
