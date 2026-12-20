// @vitest-environment node
import { afterAll, afterEach, expect, it, vi } from "vitest";
import {
    dealDamage,
    readControlled,
    readLocalCharacter,
    requireAuthority,
    sendCommand,
    TransformTrait,
} from "@spawnite/engine/core";
import { addItem } from "@spawnite/engine/inventory";
import { readWritableWorld } from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { deep } from "../../src/deep/deep.plugin";
import { sendUse } from "../quickUse/use";
import { HealItem, readHealInUse, HealRefusal } from "../../src/deep/heals";
import { game } from "../../src/game";
import { gathering } from "../../src/gathering/gathering.plugin";
import { GatherRefusal } from "../../src/gathering/gather";
import { NodeKind } from "../../src/gathering/kinds";
import { readPageScatter } from "../../src/gathering/scatter";
import { lanterns } from "../../src/lantern/lanterns.plugin";
import { Valley } from "../../src/scenes/Valley";

//  While Ada bandages, the room refuses a swing at a marked tree, a revive
//  and a planting with the heal's refusal. After the use, the same swing is
//  refused for its reach alone.
//  test/deep/healing.test.ts holds the use's rules on one world.

vi.hoisted(() => {
    process.env.SCENE_GAME_MAP = "valley";
});
afterAll(() => {
    delete process.env.SCENE_GAME_MAP;
});

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** A room on the valley and a page: about 20 s on a quiet machine, so a
 *  busy one needs room past vitest's default. */
const roomTestMilliseconds = 240_000;

/** The reason `result` was refused for, or its status where it was not. */
function readReason(result: {
    readonly status: string;
    readonly reason?: string;
}) {
    return result.reason ?? result.status;
}

it(
    "refuses Ada's swing, revive and planting while she bandages, and takes the swing by its own rules after",
    { timeout: roomTestMilliseconds },
    async () => {
        room = await startTestRoom({ game, scene: Valley });
        const opened = room;
        const [ada] = await opened.joinPages([{ name: "Ada" }]);
        const [keeper] = readControlled(opened.world, ada.player);
        if (!keeper) throw new Error("Ada has no keeper.");
        await opened.playUntil(() => readLocalCharacter(ada.world) !== null, {
            maxSeconds: 10,
        });
        const own = readLocalCharacter(ada.world);
        if (!own) throw new Error("Ada's page has no own keeper.");
        //  A tree well past a stroke's reach, so a swing the heal no longer
        //  holds is refused for its reach alone.
        const at = keeper.get(TransformTrait)?.position;
        if (!at) throw new Error("Ada's keeper stands nowhere.");
        const tree = readPageScatter(ada.world)?.sites.find(
            ({ kind, x, z }) =>
                kind === NodeKind.MarkedTree &&
                Math.hypot(x - at.x, z - at.z) > 20,
        );
        if (!tree) throw new Error("No marked tree on Ada's page.");
        const authority = requireAuthority(readWritableWorld(opened.world));
        addItem(authority, keeper, { item: HealItem.Bandage, count: 1 });
        dealDamage(authority, keeper, { amount: 60 });
        await opened.play(0.5);

        const started = sendUse(ada.world, own, HealItem.Bandage);
        expect((await opened.playUntil(started)).status).toBe("accepted");
        expect(readHealInUse(keeper)).toBe(HealItem.Bandage);

        const swingAtTree = () =>
            sendCommand(
                ada.world,
                gathering.commands.swing,
                {
                    kind: tree.kind,
                    x: Math.round(tree.x * 10),
                    z: Math.round(tree.z * 10),
                },
                { entity: own },
            );
        const swing = swingAtTree();
        const revive = sendCommand(ada.world, deep.commands.revive, {});
        const plant = sendCommand(ada.world, lanterns.commands.plant, {
            x: 0,
            z: 0,
        });
        const reasons = [
            readReason(await opened.playUntil(swing)),
            readReason(await opened.playUntil(revive)),
            readReason(await opened.playUntil(plant)),
        ];
        expect(reasons).toEqual(Array(3).fill(HealRefusal.Using));
        //  Still the use: none of them ended it.
        expect(readHealInUse(keeper)).toBe(HealItem.Bandage);

        await opened.playUntil(() => readHealInUse(keeper) === null, {
            maxSeconds: 4,
        });
        const after = swingAtTree();
        expect(readReason(await opened.playUntil(after))).toBe(
            GatherRefusal.OutOfReach,
        );
    },
);
