import { it, expect } from "vitest";
import { OrthographicCamera, Vector3, Texture } from "three";
import { fitOrder, createOrders } from "../../../src/market/stand/orders";
import { MarketProduct } from "../../../src/market/market";
it("keeps the next order readable when a departing smile crosses it", () => {
    const camera = new OrthographicCamera(-8.8, 8.8, 19, -19, 0.1, 100);
    camera.position.set(-14, 26.5115, 30.6418);
    camera.lookAt(-14, 0.8, 0);
    camera.updateMatrixWorld();
    const orders = createOrders(new Texture());
    const mark = {
        x: -16.35,
        y: 3.99,
        z: -3,
        size: 1.83,
    };
    const waiting = {
        ...mark,
        order: { product: MarketProduct.Lime, missing: 2 },
    };
    const leaving = { ...mark, order: null };
    orders.add(camera, waiting);
    orders.add(camera, leaving);
    orders.finish();
    const geometry = orders.mesh.geometry;
    expect(geometry.drawRange.count).toBe(6);
    const single = geometry.getAttribute("uv").getX(0);
    orders.add(camera, waiting);
    orders.finish();
    expect(geometry.getAttribute("uv").getX(0)).toBe(single);
    orders.add(camera, waiting);
    orders.add(camera, { ...leaving, x: -14.2 });
    orders.finish();
    expect(geometry.drawRange.count).toBe(12);
    orders.dispose();
});

it("keeps the shopper's request whole while their feet are still in portrait", () => {
    const camera = new OrthographicCamera(-5.4, 5.4, 11.685, -11.685, 0.1, 100);
    camera.position.set(-9.5, 13.66, 15.32);
    camera.lookAt(-9.5, 0.8, 0);
    camera.updateMatrixWorld();
    for (const [x, expected] of [
        [-15.5, false],
        [-14.4, true],
        [-4.2, true],
        [-3.2, false],
    ] as const) {
        const point = new Vector3(x, 3.99, -3);
        expect(fitOrder(camera, { point, size: 1.83, smile: false })).toBe(
            expected,
        );
        if (expected)
            expect(Math.abs(point.project(camera).x) + 0.7 / 5.4).toBeLessThan(
                1,
            );
    }
});

it("lets a shopper leave the wallet area before showing an order in portrait", () => {
    const camera = new OrthographicCamera(-5.4, 5.4, 11.685, -11.685, 0.1, 100);
    camera.position.set(-17, 13.66, 15.32);
    camera.lookAt(-17, 0.8, 0);
    camera.updateMatrixWorld();
    const point = new Vector3(-14.2, 3.99, -9.8);
    expect(fitOrder(camera, { point, size: 1.83, smile: false })).toBe(false);
    point.z = -6;
    expect(fitOrder(camera, { point, size: 1.83, smile: false })).toBe(true);
});

it("shows a request for every product beside a departing smile", () => {
    const camera = new OrthographicCamera(-14.7, 14.7, 9, -9, 0.1, 100);
    camera.position.set(-14, 26.5115, 30.6418);
    camera.lookAt(-14, 0.8, 0);
    camera.updateMatrixWorld();
    const orders = createOrders(new Texture());
    const pictures = new Set<string>();
    const mark = { y: 3.99, z: -3, size: 1.83 };
    try {
        Object.values(MarketProduct).forEach((product, index) =>
            orders.add(camera, {
                ...mark,
                x: -24 + index * 4,
                order: { product, missing: 4 },
            }),
        );
        orders.add(camera, { ...mark, x: -4, order: null });
        orders.finish();
        const { geometry } = orders.mesh;
        expect(geometry.drawRange.count).toBe(30);
        const uv = geometry.getAttribute("uv");
        for (let quad = 0; quad < 5; quad++) {
            expect(uv.getX(quad * 4 + 1)).toBeLessThanOrEqual(1);
            expect(uv.getY(quad * 4)).toBeGreaterThanOrEqual(0);
            pictures.add(uv.getX(quad * 4) + "," + uv.getY(quad * 4));
        }
        expect(pictures.size).toBe(5);
    } finally {
        orders.dispose();
    }
});

it("draws nothing beside the upgrade button before the first buyer asks", () => {
    const orders = createOrders(new Texture());
    try {
        orders.finish({ width: 390, height: 844, hasUpgrade: true });
        expect(orders.mesh.visible).toBe(false);
    } finally {
        orders.dispose();
    }
});
