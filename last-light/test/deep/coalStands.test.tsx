// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    InteractTrait,
    readControlled,
    readGameSeconds,
    readGameSecondsAfter,
    readUnixSeconds,
    TransformTrait,
    type Entity,
} from "@spawnite/engine/core";
import {
    pressInteract,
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
import {
    emberCoalSeconds,
    readEmberCoals,
    spawnEmberCoal,
} from "../../src/deep/coal";
import { EmberCoalPendingTrait } from "../../src/deep/traits";
import { ItemsTakenEvent } from "../../src/gathering/gather";
import { Material } from "../../src/gathering/resources";
import { Floor } from "../floor";

//  An ember coal laid while its shade's body still unravels stands on the
//  same tick on the room and on every page: held from sight and from the
//  press on the page that saw the death and on one that joined during the
//  unravel, and standing on both once the room stands it. A real room
//  and two players' pages. The take that empties it reaches both pages,
//  the coal gone with it, so each pops it.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** Seconds the coal waits in the case: longer than a page's join takes,
 *  so the second page joins while it still waits. */
const waitSeconds = 4;

/** Whether `page` holds `coal` held back: there, and neither drawn nor
 *  pressed. */
function isHeldOn(page: TestPage, coal: Entity) {
    const copy = page.findPageEntity(coal);
    return (
        copy !== null &&
        copy.has(EmberCoalPendingTrait) &&
        !copy.has(InteractTrait)
    );
}

/** Whether `page` holds `coal` standing, with its press. */
function isStandingOn(page: TestPage, coal: Entity) {
    const copy = page.findPageEntity(coal);
    return (
        copy !== null &&
        !copy.has(EmberCoalPendingTrait) &&
        copy.get(InteractTrait)?.prompt === "Take the ember"
    );
}

it(
    "stands a coal laid in its shade's unravel on the room, on the page that saw it and on one that joined meanwhile, together",
    { timeout: 180_000 },
    async () => {
        room = await startTestRoom({ game, scene: Floor });
        const ada = await room.joinPage({ name: "Ada" });
        const [character] = readControlled(room.world, ada.player);
        const feet = character?.get(TransformTrait)?.position;
        if (!character || !feet) throw new Error("Ada has no character.");
        const { coal, standsAtSeconds } = await room.runAuthoritativeSystem(
            (step) => {
                const standsAtSeconds = readGameSecondsAfter(step, waitSeconds);
                const coal = spawnEmberCoal(step, {
                    position: { x: feet.x + 1, y: feet.y, z: feet.z },
                    count: 3,
                    expiresAtSeconds: readUnixSeconds(step) + emberCoalSeconds,
                    standsAtSeconds,
                });
                return { coal, standsAtSeconds };
            },
        );
        await room.play(0.5);
        expect(readEmberCoals(room.world)).toEqual([coal]);
        expect(coal.has(EmberCoalPendingTrait)).toBe(true);
        expect(isHeldOn(ada, coal)).toBe(true);

        const cy = await room.joinPage({ name: "Cy" });
        await room.play(0.5);
        expect(readGameSeconds(room.world)).toBeLessThan(standsAtSeconds);
        expect(isHeldOn(cy, coal)).toBe(true);

        //  The room stands it at its moment, and both pages with it.
        await room.playUntil(() => !coal.has(EmberCoalPendingTrait), {
            maxSeconds: waitSeconds + 1,
        });
        expect(readGameSeconds(room.world)).toBeGreaterThanOrEqual(
            standsAtSeconds - 1e-9,
        );
        expect(coal.get(InteractTrait)?.prompt).toBe("Take the ember");
        await room.play(0.5);
        expect(isStandingOn(ada, coal)).toBe(true);
        expect(isStandingOn(cy, coal)).toBe(true);

        //  Ada takes it whole: the room's take reaches both pages, though
        //  the emptied coal goes on the same tick.
        const heard = new Map<TestPage, { item: string; count: number }[]>([
            [ada, []],
            [cy, []],
        ]);
        for (const [page, list] of heard)
            page.onStep(() => {
                for (const { item, count } of readHeldEvents(
                    page.world,
                    ItemsTakenEvent,
                ))
                    if (!list.some((each) => each.count === count))
                        list.push({ item, count });
            });
        pressInteract(readWritableWorld(room.world), character, coal);
        await room.play(1);
        expect(coal.isAlive()).toBe(false);
        expect(heard.get(ada)).toEqual([{ item: Material.Ember, count: 3 }]);
        expect(heard.get(cy)).toEqual([{ item: Material.Ember, count: 3 }]);
    },
);
