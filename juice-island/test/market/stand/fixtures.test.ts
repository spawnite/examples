import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { expect, it } from "vitest";
import { plateau } from "../../../src/land/layout";
import { counterSize, marketSpots } from "../../../src/market/layout";
import { MarketProduct } from "../../../src/market/market";
import { displaySlot, standFoot } from "../../../src/market/stand/anchors";
import {
    createPier,
    createCounter,
    createDisplay,
} from "../../../src/market/stand/fixtures";

it("leaves the jetty mouth open on both sides for the lime line and ferry exit", () => {
    const pier = createPier();
    const [x, z] = marketSpots.jetty;
    const points = pier.getAttribute("position");
    let floor = 0;
    for (let index = 0; index < points.count; index++) {
        if (
            Math.abs(points.getX(index) - x) > 1.5 ||
            points.getZ(index) < z - 2
        )
            continue;
        const y = points.getY(index);
        expect(y).toBeLessThanOrEqual(0.84);
        if (y > 0.79) floor++;
    }
    expect(floor).toBeGreaterThan(0);
});
it("leaves the staff and delivery spots clear of their fixtures", () => {
    for (const geometry of [
        createCounter(),
        createDisplay({ product: MarketProduct.Lime, capacity: 4 }),
        createDisplay({ product: MarketProduct.Bottle, capacity: 10 }),
        createDisplay({ product: MarketProduct.Pop, capacity: 4 }),
        createDisplay({ product: MarketProduct.Pop, capacity: 14 }),
        createDisplay({ product: MarketProduct.Orange, capacity: 4 }),
        createDisplay({ product: MarketProduct.Orange, capacity: 14 }),
    ]) {
        const points = geometry.getAttribute("position");
        for (let index = 0; index < points.count; index++) {
            const y = points.getY(index);
            expect(y).toBeGreaterThanOrEqual(-0.05);
            // People walk over the mat in front.
            if (y > 0.03) expect(points.getZ(index)).toBeLessThan(0.57);
        }
    }
});

it("carries a shopper from the jetty onto the checkout deck without stepping off the boards", () => {
    const pier = new Mesh(
        createPier(),
        new MeshBasicMaterial({ side: DoubleSide }),
    );
    const ray = new Raycaster();
    for (const x of [-13.4, -12.4, -11.8, -10.4]) {
        for (const z of [-5.1, -6.5, -7.3]) {
            ray.set(new Vector3(x, 3, z), new Vector3(0, -1, 0));
            const top = ray.intersectObject(pier)[0];
            expect(top?.point.y).toBeCloseTo(0.82, 1);
        }
    }
    pier.geometry.dispose();
    pier.material.dispose();
});

it.each(Object.values(MarketProduct))(
    "mounts the product sign outside the stocked slots on the %s display",
    (product) => {
        const display = createDisplay({ product, capacity: 10 });
        const position = display.getAttribute("position");
        const outside = product === MarketProduct.Lime ? -1 : 1;
        let top = 0;
        for (let index = 0; index < position.count; index++) {
            const y = position.getY(index);
            if (y > 1.1)
                expect(outside * position.getX(index)).toBeGreaterThan(1);
            top = Math.max(top, y);
        }
        expect(top).toBeGreaterThan(1.45);
        display.dispose();
    },
);

it("keeps a dark backing visible between the decking and the sand", () => {
    const pier = new Mesh(
        createPier(),
        new MeshBasicMaterial({ side: DoubleSide }),
    );
    const [x, z] = marketSpots.jetty;
    const downward = new Raycaster(
        new Vector3(x - 0.34, 3, z - 0.19),
        new Vector3(0, -1, 0),
    );
    expect(downward.intersectObject(pier)[0].point.y).toBeGreaterThan(0.8);
    pier.geometry.dispose();
    pier.material.dispose();
});

it("gives a mooring rope visible width when the market camera looks down the pier", () => {
    const pier = createPier();
    const points = pier.getAttribute("position");
    const [x, z] = marketSpots.jetty;
    let min = Infinity,
        max = -Infinity;
    for (let index = 0; index < points.count; index++) {
        const depth = z - points.getZ(index);
        if (
            points.getY(index) < 0.84 ||
            points.getX(index) > x ||
            depth < 2.5 ||
            depth > 2.95
        )
            continue;
        min = Math.min(min, points.getX(index));
        max = Math.max(max, points.getX(index));
    }
    expect(max - min).toBeGreaterThan(0.05);
    pier.dispose();
});

it("blocks the whole wooden counter up to its outer lip", () => {
    const geometry = createCounter();
    const vertices = geometry.getAttribute("position");
    let across = 0;
    let along = 0;
    for (let index = 0; index < vertices.count; index++) {
        if (vertices.getY(index) > 1.1) continue;
        across = Math.max(across, Math.abs(vertices.getX(index)));
        along = Math.max(along, Math.abs(vertices.getZ(index)));
    }
    geometry.dispose();
    expect(counterSize.width).toBeCloseTo(2 * across);
    expect(counterSize.depth).toBeCloseTo(2 * along);
});

it("supports two rows of coins and a wrapping surface beside the register", () => {
    const counter = new Mesh(
        createCounter(),
        new MeshBasicMaterial({ side: DoubleSide }),
    );
    const ray = new Raycaster();
    try {
        for (const x of [-1.82, -0.5, -0.25, 0.55]) {
            for (const z of [-0.41, 0.41]) {
                ray.set(new Vector3(x, 2, z), new Vector3(0, -1, 0));
                const top = ray.intersectObject(counter)[0];
                expect(top?.point.y).toBeCloseTo(1.08, 1);
            }
        }
    } finally {
        counter.geometry.dispose();
        counter.material.dispose();
    }
});

it.each([4, 7, 10, 14])(
    "plants %i pops in snow without burying the ice",
    (capacity) => {
        const geometry = createDisplay({
            product: MarketProduct.Pop,
            capacity,
        });
        const display = new Mesh(
            geometry,
            new MeshBasicMaterial({ side: DoubleSide }),
        );
        const [x, , z] = standFoot(marketSpots.popCase);
        const ray = new Raycaster();
        try {
            for (let index = 0; index < capacity; index++) {
                const [across, up, along] = displaySlot({
                    product: MarketProduct.Pop,
                    index,
                    capacity,
                });
                ray.set(
                    new Vector3(across - x, up + 1, along - z),
                    new Vector3(0, -1, 0),
                );
                const snow = ray.intersectObject(display)[0].point.y + plateau;
                // The ice starts 0.145 above the centre's foot, the stick
                // reaches 0.29 below it.
                expect(up - 0.145 - snow).toBeGreaterThan(0.04);
                expect(up - 0.29 - snow).toBeLessThan(-0.01);
            }
        } finally {
            geometry.dispose();
            display.material.dispose();
        }
    },
);

it("keeps the fully stocked ice pop case light enough for a phone", () => {
    const geometry = createDisplay({
        product: MarketProduct.Pop,
        capacity: 14,
    });
    expect(geometry.getAttribute("position").count / 3).toBeLessThan(2400);
    geometry.dispose();
});

it("paints the orange bin apart from the lime bin at the same light cost", () => {
    const [orange, lime] = [MarketProduct.Orange, MarketProduct.Lime].map(
        (product) => createDisplay({ product, capacity: 14 }),
    );
    const warmth = (geometry: typeof orange) => {
        const color = geometry.getAttribute("color");
        let red = 0;
        let green = 0;
        for (let index = 0; index < color.count; index++) {
            red += color.getX(index);
            green += color.getY(index);
        }
        return red / green;
    };
    expect(warmth(orange)).toBeGreaterThan(warmth(lime) * 1.4);
    expect(orange.getAttribute("position").count / 3).toBeLessThan(1600);
    orange.dispose();
    lime.dispose();
});
