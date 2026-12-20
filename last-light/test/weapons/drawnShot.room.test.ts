// @vitest-environment node
import { afterEach, expect, it } from "vitest";
import {
    ItemInHandTrait,
    readControlled,
    readGameSeconds,
    readLocalCharacter,
    sendCommand,
    ShotJudgedEvent,
    TransformTrait,
    type Entity,
    type TickRate,
} from "@spawnite/engine/core";
import { inventory } from "@spawnite/engine/inventory";
import { readHeldEvents } from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- a game's network test runs a room, as the room's testing entry serves it
import {
    StallDirection,
    startTestRoom,
    type TestPage,
    type TestRoom,
} from "@spawnite/room/testing";
import { game } from "../../src/game";
import { WeaponId } from "../../src/weapons/arms";
import { GunPoseTrait } from "../../src/weapons/gunPoses";
import { useGunPage } from "../../src/weapons/gunStore";
import { followItemInHand, isDrawnOnPage } from "../../src/weapons/pageGuns";
import { MagazineTrait } from "../../src/weapons/rules";

//  The drawn gun's rule over a real room: Ada's page reads the room's
//  streamed pose of her revolver as her trigger does, and sends her shot
//  on the first tick it reads it drawn, which the room takes, at 20 and
//  60 ticks a second, and when the shot reaches the room 300 ms late. A
//  shot her page names inside the draw is refused, and Bo's page, which
//  draws her gun from the room's word, shows only the shot it took.
//  test/weapons/drawnShot.test.ts holds the rule tick by tick on one world.

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

/** Each test opens a room on the default ground and two pages: about 10 s
 *  on a quiet machine, so a busy one needs room past vitest's default. */
const roomTestMilliseconds = 180_000;

interface Opened {
    opened: TestRoom;
    ada: TestPage;
    bo: TestPage;
    keeper: Entity;
    own: Entity;
}

/** A room at `tickRate` with Ada's page over a link of `latency`
 *  milliseconds there and back and Bo's beside it, Ada's revolver put
 *  away. */
async function openRoom(
    tickRate: TickRate,
    latencyMilliseconds: number,
): Promise<Opened> {
    room = await startTestRoom({ game, scene: () => null, tickRate });
    const opened = room;
    const [ada, bo] = await opened.joinPages([
        { name: "Ada", link: { latencyMilliseconds } },
        { name: "Bo" },
    ]);
    const [keeper] = readControlled(opened.world, ada.player);
    if (!keeper) throw new Error("Ada has no keeper.");
    await opened.playUntil(() => readLocalCharacter(ada.world) !== null, {
        maxSeconds: 5,
    });
    const own = readLocalCharacter(ada.world);
    if (!own) throw new Error("Ada's page has no own keeper.");
    //  The trigger's store is the page's, and outlives a case. Her page
    //  follows the hotbar's item in hand each tick, as the trigger's
    //  frame does.
    useGunPage.setState({ drawn: null });
    ada.onStep(() => followItemInHand(ada.world, own));
    await opened.play(1);
    await pick(opened, ada, own, -1);
    await opened.play(1);
    return { opened, ada, bo, keeper, own };
}

/** Presses the hotbar's `hotbarSlot` on Ada's page, -1 to put the hand's
 *  item away, and plays until the room answers. */
async function pick(
    opened: TestRoom,
    ada: TestPage,
    own: Entity,
    hotbarSlot: number,
) {
    const answer = sendCommand(
        ada.world,
        inventory.commands.select,
        { hotbarSlot },
        { entity: own },
    );
    expect((await opened.playUntil(answer)).status).toBe("accepted");
}

/** Sends a revolver shot from Ada's page, straight ahead from her eyes,
 *  stamped `tick` where given in place of the tick the page steps next. */
function shoot(ada: TestPage, own: Entity, tick?: number) {
    const feet = own.get(TransformTrait)?.position;
    if (!feet) throw new Error("Ada's keeper stands nowhere.");
    return ada.sendShot({
        weapon: WeaponId.Revolver,
        origin: [feet.x, feet.y + 1.5, feet.z],
        direction: [0, 0, -1],
        ...(tick !== undefined && { tick }),
    });
}

/** Ada's trigger held, as `Trigger` reads it on each tick her page
 *  steps: a shot sent on the first tick the room's pose of the revolver
 *  reads drawn. Answers the tick it sent on, null before, with its game
 *  seconds, and a stop. */
function holdTrigger(
    ada: TestPage,
    own: Entity,
    { beforeSend }: { beforeSend?: () => void } = {},
) {
    const sent = { tick: null as number | null, atSeconds: 0 };
    const stop = ada.onStep((tick) => {
        if (sent.tick !== null) return;
        if (!isDrawnOnPage(ada.world, own, WeaponId.Revolver)) return;
        sent.tick = tick;
        sent.atSeconds = readGameSeconds(ada.world);
        beforeSend?.();
        shoot(ada, own);
    });
    return { sent, stop };
}

/** The revolver shots Bo's page heard the room take, each step. */
function countHeardShots(bo: TestPage) {
    const heard = { count: 0 };
    bo.onStep(() => {
        heard.count += readHeldEvents(bo.world, ShotJudgedEvent).filter(
            ({ weapon }) => weapon === WeaponId.Revolver,
        ).length;
    });
    return heard;
}

const loaded = (keeper: Entity) =>
    keeper.get(MagazineTrait)?.loaded[WeaponId.Revolver];

it.for([20, 60] as const)(
    "takes the shot Ada's page sends on the first tick it reads the revolver drawn, refuses one named inside the draw, and Bo's page shows only the one taken, %i ticks a second",
    { timeout: roomTestMilliseconds },
    async (tickRate) => {
        const { opened, ada, bo, keeper, own } = await openRoom(tickRate, 100);
        const heard = countHeardShots(bo);
        expect(loaded(keeper)).toBe(6);
        const trigger = holdTrigger(ada, own);
        await pick(opened, ada, own, 0);
        expect(own.get(ItemInHandTrait)?.right).toBe(WeaponId.Revolver);
        expect(keeper.get(GunPoseTrait)?.gun).toBe(WeaponId.Revolver);
        await opened.playUntil(() => trigger.sent.tick !== null, {
            maxSeconds: 2,
        });
        expect(trigger.sent.atSeconds).toBe(
            keeper.get(GunPoseTrait)?.drawnAtSeconds,
        );
        await opened.play(0.5);
        expect(loaded(keeper)).toBe(5);
        //  A modified page's shot named the tick before.
        shoot(ada, own, (trigger.sent.tick ?? 0) - 1);
        await opened.play(0.5);
        expect(loaded(keeper)).toBe(5);
        expect(heard.count).toBe(1);
        trigger.stop();
    },
);

it.for([20, 60] as const)(
    "takes the shot Ada's page sends on the first tick it reads the revolver drawn where it reaches the room 300 ms late, %i ticks a second",
    { timeout: roomTestMilliseconds },
    async (tickRate) => {
        const { opened, ada, keeper, own } = await openRoom(tickRate, 100);
        const trigger = holdTrigger(ada, own, {
            beforeSend: () =>
                ada.stallLink(0.3, { direction: StallDirection.ToRoom }),
        });
        await pick(opened, ada, own, 0);
        await opened.playUntil(() => trigger.sent.tick !== null, {
            maxSeconds: 2,
        });
        const sentAt = trigger.sent.atSeconds;
        await opened.playUntil(() => loaded(keeper) === 5, { maxSeconds: 2 });
        //  The stall held it 0.3 s, so the room took it well past the tick
        //  it names, though that tick leads the room's by the page's lead:
        //  late, judged as it landed.
        expect(readGameSeconds(opened.world) - sentAt).toBeGreaterThan(0.1);
        trigger.stop();
    },
);

it(
    "opens Ada's trigger only on the new draw's end after a swap away and back mid-draw over a slow link, and the room takes the shot",
    { timeout: roomTestMilliseconds },
    async () => {
        const { opened, ada, keeper, own } = await openRoom(20, 300);
        await pick(opened, ada, own, 0);
        await opened.play(1);
        const first = keeper.get(GunPoseTrait)?.drawnAtSeconds ?? 0;
        //  Away and back, both inside one stream's lag of the page, the
        //  trigger held from between the two.
        void sendCommand(
            ada.world,
            inventory.commands.select,
            { hotbarSlot: -1 },
            { entity: own },
        );
        await opened.play(0.1);
        expect(useGunPage.getState().drawn).toBeNull();
        const trigger = holdTrigger(ada, own);
        await pick(opened, ada, own, 0);
        await opened.playUntil(() => trigger.sent.tick !== null, {
            maxSeconds: 2,
        });
        const pose = keeper.get(GunPoseTrait);
        expect(pose?.drawnAtSeconds).toBeGreaterThan(first);
        expect(trigger.sent.atSeconds).toBeGreaterThanOrEqual(
            pose?.drawnAtSeconds ?? Infinity,
        );
        await opened.play(0.5);
        expect(loaded(keeper)).toBe(5);
        trigger.stop();
    },
);
