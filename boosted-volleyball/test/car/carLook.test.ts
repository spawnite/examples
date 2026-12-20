// @vitest-environment node
import {
    CommandStatus,
    EquipRefusal,
    equipProduct,
    findCommandResult,
    ProductOwnership,
    readEquippedProduct,
    readPlayerId,
    requireAuthority,
    writeCommand,
} from "@spawnite/engine/core";
import {
    addPlayer,
    runAuthoritativeSystemForTest,
    setOwnedProductsForTest,
    test as it,
} from "@spawnite/engine/testing";
import { expect } from "vitest";
import {
    carLook,
    CarLookTrait,
    PaintKey,
    paintColors,
    defaultPaint,
    paintKeys,
    pickFirstLook,
    readCarBodyKey,
    readCarPaint,
} from "../../src/car/carLook";
import { products } from "../../src/products";

it("keeps a free paint on the player and refuses any unknown paint", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ plugins: [carLook()] });
    const adaCar = made.world.spawn();
    const boCar = made.world.spawn();
    const ada = addPlayer(made.world, { name: "Ada", controlled: adaCar });
    const bo = addPlayer(made.world, { name: "Bo", controlled: boCar });
    const adaFirst = pickFirstLook(readPlayerId(ada));
    const boFirst = pickFirstLook(readPlayerId(bo));
    expect(ada.get(CarLookTrait)).toEqual(adaFirst);
    const painted = writeCommand(requireAuthority(made.world), ada, {
        command: carLook.commands.setPaint,
        payload: { paint: PaintKey.Teal },
    });
    made.step();
    expect(findCommandResult(made.world, ada, painted)?.status).toBe(
        CommandStatus.Accepted,
    );
    expect(ada.get(CarLookTrait)).toEqual({ ...adaFirst, paint: "teal" });
    expect(bo.get(CarLookTrait)).toEqual(boFirst);
    expect(readCarPaint(made.world, adaCar)).toBe("teal");
    expect(readCarPaint(made.world, boCar)).toBe(boFirst.paint);
    for (const paint of ["unknown", "red", "blue"]) {
        const refused = writeCommand(requireAuthority(made.world), ada, {
            command: carLook.commands.setPaint,
            payload: { paint: paint as never },
        });
        made.step();
        expect(findCommandResult(made.world, ada, refused)?.status).toBe(
            CommandStatus.Refused,
        );
    }
    expect(ada.get(CarLookTrait)).toEqual({ ...adaFirst, paint: "teal" });
});

it("resolves each player's actual equipped skin, reverting the subscription on lapse and restoring it on return", ({
    createTestWorld,
}) => {
    const made = createTestWorld({ products, plugins: [carLook()] });
    const adaCar = made.world.spawn();
    const boCar = made.world.spawn();
    const botCar = made.world.spawn();
    const ada = addPlayer(made.world, {
        name: "Ada",
        controlled: adaCar,
        owned: {
            nightTide: ProductOwnership.Subscription,
            pearlBloom: ProductOwnership.Bought,
        },
    });
    const bo = addPlayer(made.world, {
        name: "Bo",
        controlled: boCar,
        owned: { predator: ProductOwnership.Bought },
    });
    const cy = addPlayer(made.world, { name: "Cy" });
    expect(readCarBodyKey(made.world, adaCar)).toBe("stock");
    const refusals = runAuthoritativeSystemForTest(made, (step) => [
        equipProduct(step, ada, "nightTide"),
        equipProduct(step, bo, "predator"),
        equipProduct(step, cy, "predator"),
    ]);
    expect(refusals).toEqual([null, null, EquipRefusal.NotOwned]);
    expect(readCarBodyKey(made.world, adaCar)).toBe("nightTide");
    expect(readCarBodyKey(made.world, boCar)).toBe("predator");
    expect(readCarBodyKey(made.world, cy)).toBe("stock");
    expect(readCarBodyKey(made.world, botCar)).toBe("stock");
    expect(
        runAuthoritativeSystemForTest(made, (step) =>
            equipProduct(step, ada, "pearlBloom"),
        ),
    ).toBeNull();
    expect(readEquippedProduct(made.world, ada, "pointEffect")).toBe(
        "pearlBloom",
    );
    expect(readCarBodyKey(made.world, adaCar)).toBe("nightTide");
    setOwnedProductsForTest(made.world, ada, {
        pearlBloom: ProductOwnership.Bought,
    });
    made.step();
    expect(readCarBodyKey(made.world, adaCar)).toBe("stock");
    expect(readCarBodyKey(made.world, boCar)).toBe("predator");
    setOwnedProductsForTest(made.world, ada, {
        nightTide: ProductOwnership.Subscription,
        pearlBloom: ProductOwnership.Bought,
    });
    made.step();
    expect(readCarBodyKey(made.world, adaCar)).toBe("nightTide");
});

it("declares only the three decided offers in their slots", () => {
    expect(Object.keys(products).sort()).toEqual([
        "nightTide",
        "pearlBloom",
        "predator",
    ]);
    for (const product of Object.values(products)) {
        expect(product.description?.length).toBeGreaterThan(0);
        expect(product).not.toHaveProperty("listed", false);
        expect(product.icon).toMatch(/^icons\/[a-z-]+\.jpg$/);
    }
    expect(products.nightTide).toMatchObject({
        kind: "durable",
        slot: "body",
        subscribers: "exclusive",
    });
    expect(products.nightTide).not.toHaveProperty("price");
    expect(products.predator).toMatchObject({
        kind: "durable",
        slot: "body",
        price: 300,
    });
    expect(products.pearlBloom).toMatchObject({
        kind: "durable",
        slot: "pointEffect",
        price: 150,
    });
});

it("offers exactly the eight chosen free paints, cream first and by default", () => {
    expect(paintKeys).toEqual([
        "cream",
        "chalk-white",
        "teal",
        "charcoal",
        "lime",
        "flamingo",
        "lilac",
        "maroon",
    ]);
    expect(Object.values(PaintKey)).toEqual(paintKeys);
    expect(Object.keys(paintColors)).toEqual(paintKeys);
    //  The car's cream today, which the default draws exactly.
    expect(defaultPaint).toBe("cream");
    expect(paintColors[defaultPaint]).toBe("#ecd0a5");
    //  The values chosen from the marks' sheets on both bodies.
    expect(paintColors).toEqual({
        cream: "#ecd0a5",
        "chalk-white": "#f2f2f2",
        teal: "#63d9cf",
        charcoal: "#55585f",
        lime: "#9fd93a",
        flamingo: "#f986c4",
        lilac: "#dcc6fc",
        maroon: "#5c1236",
    });
});
