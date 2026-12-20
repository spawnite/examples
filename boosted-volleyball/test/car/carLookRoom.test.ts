// @vitest-environment node
import {
    CommandStatus,
    destroy,
    equipProduct,
    ProductOwnership,
    readControlled,
    readPlayerId,
    readTrait,
    sendCommand,
    setTrait,
    type Entity,
} from "@spawnite/engine/core";
import { setOwnedProductsForTest } from "@spawnite/engine/testing";
// eslint-disable-next-line @nx/enforce-module-boundaries -- real room and page replication
import { startTestRoom, type TestRoom } from "@spawnite/room/testing";
import { afterEach, expect, it } from "vitest";
import { sharedCourt } from "../../src/arena/courts";
import { CarTrait, spawnCar, takeWheel } from "../../src/car/car";
import {
    carLook,
    CarLookTrait,
    defaultPaint,
    PaintKey,
    pickFirstLook,
    readCarBodyKey,
    readCarNumber,
    readCarPaint,
} from "../../src/car/carLook";
import { game } from "../../src/game";
import { products } from "../../src/products";
import { Court, products as roomProducts } from "../../src/scenes/Court";
import { readAppliedTuning } from "../../src/tuning/tuning";

let room: TestRoom | undefined;
afterEach(async () => {
    await room?.close();
    room = undefined;
});

function requireEntity(entity: Entity | null | undefined): Entity {
    if (!entity)
        throw new Error("Expected the car or player to have reached the page.");
    return entity;
}

it("streams a player's paint and equipped body to another page, including after replacing the car", async () => {
    room = await startTestRoom({ game, scene: Court, products, kind: "lobby" });
    const opened = room;
    const [ada, bo] = await opened.joinPages([{ name: "Ada" }, { name: "Bo" }]);
    // The test queue supplies no owned products. Write the platform's answer
    // to the test room's writable world, as the room's own harness does.
    const roomWorld = opened.world as Parameters<
        typeof setOwnedProductsForTest
    >[0];
    setOwnedProductsForTest(roomWorld, ada.player, {
        nightTide: ProductOwnership.Subscription,
    });
    expect(
        await opened.runAuthoritativeSystem((step) =>
            equipProduct(step, ada.player, "nightTide"),
        ),
    ).toBeNull();
    const receipt = await opened.playUntil(
        sendCommand(ada.world, carLook.commands.setPaint, {
            paint: PaintKey.Teal,
        }),
    );
    expect(receipt.status).toBe(CommandStatus.Accepted);
    await opened.play(0.5);
    const oldCar = requireEntity(
        readControlled(opened.world, ada.player, CarTrait)[0],
    );
    const boCar = requireEntity(
        readControlled(opened.world, bo.player, CarTrait)[0],
    );
    const adaOnBo = requireEntity(bo.findPageEntity(ada.player));
    expect(readTrait(adaOnBo, CarLookTrait)).toMatchObject({ paint: "teal" });
    const oldOnBo = requireEntity(bo.findPageEntity(oldCar));
    expect(readCarPaint(bo.world, oldOnBo)).toBe("teal");
    expect(readCarBodyKey(bo.world, oldOnBo)).toBe("nightTide");
    const replacement = await opened.runAuthoritativeSystem((step) => {
        destroy(step, oldCar);
        const car = spawnCar(
            step,
            { x: 0, z: 0, yaw: 0, court: sharedCourt },
            readAppliedTuning(step.world),
        );
        takeWheel(step, ada.player, car);
        return car;
    });
    await opened.play(0.5);
    const replacementOnBo = requireEntity(bo.findPageEntity(replacement));
    expect(bo.findPageEntity(oldCar)).toBeNull();
    expect(readCarPaint(bo.world, replacementOnBo)).toBe("teal");
    expect(readCarBodyKey(bo.world, replacementOnBo)).toBe("nightTide");
    const boOnBo = requireEntity(bo.findPageEntity(boCar));
    const boFirst = pickFirstLook(readPlayerId(bo.player));
    expect(readCarPaint(bo.world, boOnBo)).toBe(boFirst.paint);
    expect(readCarNumber(bo.world, boOnBo)).toBe(boFirst.number);
    expect(readCarNumber(bo.world, replacementOnBo)).toBe(
        pickFirstLook(readPlayerId(ada.player)).number,
    );
    expect(readCarBodyKey(bo.world, boOnBo)).toBe("stock");
}, 120_000);

it("lets an owner equip each item from the same catalog the page registers", async () => {
    expect(roomProducts).toBe(products);
    room = await startTestRoom({
        game,
        scene: Court,
        products: roomProducts,
        kind: "lobby",
    });
    const opened = room;
    const ada = await opened.joinPage({ name: "Ada" });
    setOwnedProductsForTest(
        opened.world as Parameters<typeof setOwnedProductsForTest>[0],
        ada.player,
        {
            nightTide: ProductOwnership.Subscription,
            predator: ProductOwnership.Bought,
            pearlBloom: ProductOwnership.Bought,
        },
    );
    expect(
        await opened.runAuthoritativeSystem((step) => [
            equipProduct(step, ada.player, "nightTide"),
            equipProduct(step, ada.player, "predator"),
            equipProduct(step, ada.player, "pearlBloom"),
        ]),
    ).toEqual([null, null, null]);
}, 120_000);

it("streams a saved paint id the build lacks as written, and every page draws the default", async () => {
    room = await startTestRoom({ game, scene: Court, products, kind: "lobby" });
    const opened = room;
    const [ada, bo] = await opened.joinPages([{ name: "Ada" }, { name: "Bo" }]);
    await opened.runAuthoritativeSystem((step) =>
        setTrait(step, ada.player, CarLookTrait, { paint: "neon" }),
    );
    await opened.play(0.5);
    const adaOnBo = requireEntity(bo.findPageEntity(ada.player));
    //  The page receives the id the save keeps, and draws it with the
    //  room's own reader.
    expect(readTrait(adaOnBo, CarLookTrait)?.paint).toBe("neon");
    const car = requireEntity(
        readControlled(opened.world, ada.player, CarTrait)[0],
    );
    expect(readCarPaint(bo.world, requireEntity(bo.findPageEntity(car)))).toBe(
        defaultPaint,
    );
    expect(readCarPaint(opened.world, car)).toBe(defaultPaint);
}, 120_000);
