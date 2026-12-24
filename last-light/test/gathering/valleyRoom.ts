import { afterAll, beforeAll, onTestFinished } from "vitest";
import { Vector3 } from "three";
import {
    destroy,
    holdInput,
    pauseDayClock,
    readControlled,
    readLocalCharacter,
    readTrait,
    removeTrait,
    setTrait,
    teleport,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { characters } from "@spawnite/engine/characters";
import {
    HotbarTrait,
    InventoryTrait,
    selectHotbarSlot,
} from "@spawnite/engine/inventory";
import { game } from "../../src/game";
import { Valley } from "../../src/scenes/Valley";
import { ChunkTrait } from "../../src/gathering/chunks";
import { GatherTrait } from "../../src/gathering/gather";
import { nodeStateSave } from "../../src/gathering/nodes";
import { Tool } from "../../src/gathering/resources";
import { isToolCarried } from "../../src/woodsman/toolCarry";

//  One room on the valley for a whole file, with Ada's page and Bea's on
//  it: the room and each page builds the valley, 8 to 10 s each, where a
//  case plays a few seconds. A case takes the valley from `readyValley`,
//  which stands it as it opened. The file sets SCENE_GAME_MAP to the valley
//  before its imports.

/** Ada's round trip, so her page runs a few ticks ahead of the room.
 *  Bea's page has none. */
const latencyMilliseconds = 400;

/** One player of the valley's room: the page, the room's keeper and the
 *  page's own copy of him, with what he held and where he stood as the
 *  room opened. */
export interface ValleyPlayer {
    page: TestPage;
    keeper: Entity;
    own: Entity;
    /** What `readyValley` gives him back. */
    opening: {
        bag: () => ReturnType<typeof readBag>;
        hotbarSlot: number | null;
        at: Vector3;
    };
}

/** The file's one room and its two players. */
export interface ValleyRoom {
    opened: TestRoom;
    ada: ValleyPlayer;
    bea: ValleyPlayer;
}

function readBag(keeper: Entity) {
    const bag = keeper.get(InventoryTrait);
    if (!bag) throw new Error("A keeper of the valley holds no bag.");
    return structuredClone(bag);
}

function readPlayer(opened: TestRoom, page: TestPage): ValleyPlayer {
    const [keeper] = readControlled(opened.world, page.player);
    const own = readLocalCharacter(page.world);
    const at = keeper?.get(TransformTrait)?.position;
    if (!keeper || !own || !at)
        throw new Error("A page of the valley has no keeper.");
    const bag = readBag(keeper);
    return {
        page,
        keeper,
        own,
        opening: {
            bag: () => structuredClone(bag),
            hotbarSlot:
                readTrait(keeper, HotbarTrait)?.selectedHotbarSlot ?? null,
            at: new Vector3(at.x, at.y, at.z),
        },
    };
}

let valley: ValleyRoom | undefined;

/** Opens the valley's room before the file's first case, and closes it
 *  after its last. */
export function openValleyForFile() {
    beforeAll(async () => {
        const opened = await startTestRoom({ game, scene: Valley });
        const [ada, bea] = await opened.joinPages([
            { name: "Ada", link: { latencyMilliseconds } },
            { name: "Bea" },
        ]);
        //  The hammer every keeper is given within a second of joining.
        await opened.play(1.5);
        //  Held in the night the room opens in: a test room's clock reaches
        //  the dawn, which makes every struck node whole, 240 s after it
        //  opens, and the file plays longer than that.
        await opened.runAuthoritativeSystem((step) => pauseDayClock(step));
        valley = {
            opened,
            ada: readPlayer(opened, ada),
            bea: readPlayer(opened, bea),
        };
    }, 400_000);
    afterAll(async () => {
        await valley?.opened.close();
        valley = undefined;
    }, 120_000);
}

/** The valley's room as it opened, whatever the case before left: every
 *  node whole, no chunk on the ground, and each keeper where he joined,
 *  still, with the bag he joined with and no swing under way or refused.
 *  With `isAdaAway`, for a case that plays Bea alone, Ada's tab is hidden,
 *  so her page runs no frames. */
export async function readyValley({
    isAdaAway = false,
} = {}): Promise<ValleyRoom> {
    if (!valley) throw new Error("Call openValleyForFile in the file first.");
    const { opened, ada, bea } = valley;
    const players = [ada, bea];
    await ada.page.show();
    for (const { page } of players)
        holdInput(page, characters.inputs.move, { x: 0, y: 0 });
    const isIdle = (entity: Entity) =>
        entity.get(GatherTrait)?.swingEndAtSeconds == null;
    await opened.playUntil(
        () => players.every(({ keeper, own }) => isIdle(keeper) && isIdle(own)),
        { maxSeconds: 5 },
    );
    await opened.runAuthoritativeSystem((step) => {
        nodeStateSave.restore(
            { world: step.world, writer: step },
            { nodes: [] },
        );
        for (const chunk of [...step.world.query(ChunkTrait)])
            destroy(step, chunk);
        for (const { keeper, opening } of players) {
            setTrait(step, keeper, InventoryTrait, opening.bag());
            selectHotbarSlot(step, keeper, opening.hotbarSlot);
            //  Given at his first swing.
            if (keeper.has(GatherTrait)) removeTrait(step, keeper, GatherTrait);
            teleport(step, keeper, { position: opening.at.clone() });
        }
    });
    const isPutAway = (entity: Entity) =>
        !isToolCarried(entity, Tool.Axe) &&
        !isToolCarried(entity, Tool.Pick) &&
        !entity.has(GatherTrait);
    await opened.playUntil(
        () =>
            players.every(
                ({ keeper, own }) => isPutAway(keeper) && isPutAway(own),
            ),
        { maxSeconds: 5 },
    );
    await opened.play(1);
    if (isAdaAway) await ada.page.hide();
    return valley;
}

/** Calls `listener` after each of `page`'s steps until the case ends. */
export function watchSteps(page: TestPage, listener: () => void) {
    onTestFinished(page.onStep(listener));
}
