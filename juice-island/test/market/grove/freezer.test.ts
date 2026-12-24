// @vitest-environment node
import {
    Box3,
    InstancedMesh,
    Matrix4,
    Mesh,
    Quaternion,
    Raycaster,
    Vector3,
} from "three";
import { expect, it } from "vitest";
import { plateau } from "../../../src/land/layout";
import {
    compostAnchor,
    freezerInAnchor,
    freezerOutAnchor,
} from "../../../src/market/grove/anchors";
import {
    createFreezer,
    createLid,
    createPopFill,
    lidRest,
    readFillCount,
    windowCentre,
    windowRadius,
} from "../../../src/market/grove/freezerModel";
import {
    createFreezerMotion,
    frostCount,
} from "../../../src/market/grove/freezerMotion";
import { dialTilt } from "../../../src/market/grove/workshopModels";
import { marketSpots, workRadius } from "../../../src/market/layout";
import { stockSeconds } from "../../../src/market/products";
import { woodworkMaterial } from "../../../src/views/woodwork";

const towardCamera = new Vector3(0, Math.sin(-dialTilt), Math.cos(dialTilt));
const [bodyX, bodyZ] = marketSpots.freezerBody;

function placeMachine() {
    const parts = [
        new Mesh(createFreezer(), woodworkMaterial),
        new Mesh(createLid(), woodworkMaterial),
    ];
    parts[1].position.set(...lidRest);
    for (const part of parts) {
        part.position.add(new Vector3(bodyX, plateau, bodyZ));
        part.updateMatrixWorld();
    }
    return parts;
}

it("stands clear of the player's lane, the compost and the trees", () => {
    const box = new Box3();
    for (const part of placeMachine()) box.expandByObject(part);
    const islanderRadius = 0.4;
    expect(box.max.x).toBeLessThan(marketSpots.freezerIn[0] - islanderRadius);
    expect(box.max.x).toBeLessThan(compostAnchor[0] - 1.6);
    expect(box.max.z).toBeLessThan(marketSpots.tree[1]);
    expect(box.max.y).toBeGreaterThan(plateau + 1.4);
});

it("keeps both trays within a hand of their mark for a crew of four", () => {
    for (let index = 0; index < 10; index++) {
        for (const [anchor, spot] of [
            [freezerInAnchor(index), marketSpots.freezerIn],
            [freezerOutAnchor(index), marketSpots.freezerOut],
        ] as const) {
            expect(Math.abs(anchor[2] - spot[1])).toBeLessThan(workRadius / 2);
            expect(spot[0] - anchor[0]).toBeGreaterThan(0.5);
            expect(spot[0] - anchor[0]).toBeLessThan(2);
        }
    }
});

it("shows the camera every finished pop over the closed lid", () => {
    const parts = placeMachine();
    const hidden = [];
    for (let index = 0; index < 10; index++) {
        const ice = new Vector3(...freezerOutAnchor(index));
        ice.y += 0.12;
        const ray = new Raycaster(ice, towardCamera);
        if (ray.intersectObjects(parts).length) hidden.push(index);
    }
    expect(hidden).toEqual([]);
});

it("keeps the whole round window in front of the bowl and the lid", () => {
    const parts = placeMachine();
    const right = new Vector3(1, 0, 0);
    const hidden = [];
    for (let step = 0; step < 24; step++) {
        const angle = (step * Math.PI) / 12;
        const edge = new Vector3(Math.cos(angle), Math.sin(angle), 0)
            .multiplyScalar(windowRadius)
            .setZ(0.06)
            .applyAxisAngle(right, dialTilt)
            .add(new Vector3(...windowCentre))
            .add(new Vector3(bodyX, plateau, bodyZ));
        if (new Raycaster(edge, towardCamera).intersectObjects(parts).length)
            hidden.push(step);
    }
    expect(hidden).toEqual([]);
});

it("fills the pop in the window from the stick up", () => {
    const fill = createPopFill();
    const height = (share: number) => {
        const count = readFillCount(share);
        const position = fill.getAttribute("position");
        let top = -Infinity;
        for (let index = 0; index < count; index++)
            top = Math.max(top, position.getY(index));
        return top;
    };
    expect(readFillCount(0)).toBe(0);
    expect(readFillCount(1)).toBe(fill.getAttribute("position").count);
    fill.computeBoundingBox();
    const top = fill.boundingBox?.max.y ?? 0;
    const bottom = fill.boundingBox?.min.y ?? 0;
    expect(height(1)).toBeCloseTo(top);
    expect((height(0.5) - bottom) / (top - bottom)).toBeCloseTo(0.5, 1);
    fill.dispose();
});

function mountFreezer() {
    const fruit = new InstancedMesh(undefined, undefined, 10);
    const pops = new InstancedMesh(undefined, undefined, 10);
    const frost = new InstancedMesh(undefined, undefined, frostCount);
    const market = {
        freezerFruit: 1,
        frozenPops: 0,
        popAtSeconds: 105,
        popSales: 1,
    };
    const freezer = createFreezerMotion();
    const draw = (nowSeconds: number, reduced = false) => ({
        ...freezer.draw({ market, fruit, pops, frost, nowSeconds, reduced }),
    });
    return { freezer, draw, market, fruit, pops, frost };
}

function centre(mesh: InstancedMesh, index: number) {
    const matrix = new Matrix4();
    mesh.getMatrixAt(index, matrix);
    return new Vector3().setFromMatrixPosition(matrix);
}

const from = (mesh: InstancedMesh, index: number, anchor: number[]) =>
    centre(mesh, index).distanceTo(new Vector3().fromArray(anchor));

it("lifts the lid for one real lime, then shuts it before the pop freezes", () => {
    const { draw, fruit } = mountFreezer();
    const start = draw(100);
    expect(start.fill).toBe(0);
    expect(from(fruit, 0, freezerInAnchor(0))).toBeLessThan(0.001);
    let highest = 0;
    let open = 0;
    for (let seconds = 100; seconds < 101; seconds += 0.02) {
        const { lift } = draw(seconds);
        const { y } = centre(fruit, 0);
        if (!fruit.count) continue;
        if (y > highest) highest = y;
        open = Math.max(open, lift);
    }
    expect(highest).toBeGreaterThan(plateau + lidRest[1] + 0.3);
    expect(open).toBeGreaterThan(0.3);
    const shut = draw(101);
    expect(fruit.count).toBe(0);
    expect(shut.lift).toBeLessThan(0.02);
    expect(shut.fill).toBeLessThan(0.1);
});

it("reads the wait off the room clock without promising an early pop", () => {
    const { draw, pops } = mountFreezer();
    draw(100);
    const half = draw(102.5);
    expect(half.share).toBeCloseTo(0.5);
    expect(half.fill).toBeGreaterThan(0.3);
    expect(half.fill).toBeLessThan(0.7);
    const late = draw(105.2);
    expect(late.fill).toBe(1);
    expect(late.lift).toBeLessThan(0.1);
    expect(pops.count).toBe(0);
});

it("trembles harder as the pop is about to come out", () => {
    const { draw } = mountFreezer();
    const reach = (start: number) => {
        let widest = 0;
        for (let step = 0; step < 40; step++)
            widest = Math.max(
                widest,
                Math.abs(draw(start + step * 0.015).shake),
            );
        return widest;
    };
    const early = reach(102);
    expect(early).toBeGreaterThan(0);
    expect(reach(104.3)).toBeGreaterThan(early * 2);
});

it("throws only the new pops out of the open lid, stick down in the snow", () => {
    const { draw, market, pops } = mountFreezer();
    market.frozenPops = 1;
    draw(104.9);
    Object.assign(market, { frozenPops: 3, freezerFruit: 0, popAtSeconds: 0 });
    draw(105);
    expect(pops.count).toBe(3);
    expect(from(pops, 0, freezerOutAnchor(0))).toBeLessThan(0.001);
    expect(from(pops, 1, freezerOutAnchor(1))).toBeGreaterThan(0.5);
    const middle = draw(105.2);
    expect(middle.lift).toBeGreaterThan(0.3);
    expect(centre(pops, 1).y).toBeGreaterThan(freezerOutAnchor(1)[1] + 0.3);
    const settled = draw(106.2);
    expect(settled.lift).toBeCloseTo(0);
    expect(settled.fill).toBe(0);
    const matrix = new Matrix4();
    const turn = new Quaternion();
    for (const index of [0, 1, 2]) {
        expect(from(pops, index, freezerOutAnchor(index))).toBeLessThan(0.001);
        pops.getMatrixAt(index, matrix);
        matrix.decompose(new Vector3(), turn, new Vector3());
        expect(turn.angleTo(new Quaternion())).toBeLessThan(0.001);
    }
});

it("bursts open even when a waiting player takes the pop on the same tick", () => {
    const { draw, freezer, market, pops, frost } = mountFreezer();
    draw(104.99);
    freezer.freeze(105);
    Object.assign(market, { freezerFruit: 0, popAtSeconds: 0 });
    const open = draw(105.12);
    expect(open.lift).toBeGreaterThan(0.2);
    expect(frost.count).toBeGreaterThan(3);
    expect(pops.count).toBe(0);
    draw(107);
    expect(frost.count).toBe(0);
});

it("lands each incoming lime only after its flight", () => {
    const { freezer, market, fruit, draw } = mountFreezer();
    market.popAtSeconds = 0;
    market.freezerFruit = 2;
    freezer.feed(1, 100);
    draw(100.1);
    expect(fruit.count).toBe(1);
    draw(100.01 + stockSeconds);
    expect(fruit.count).toBe(2);
});

it.each([4, 7, 9, 10])(
    "holds %i limes and as many pops apart when a crew fills both trays",
    (count) => {
        const { draw, market, fruit, pops } = mountFreezer();
        Object.assign(market, {
            freezerFruit: count,
            frozenPops: count,
            popAtSeconds: 0,
        });
        expect(draw(200).share).toBe(0);
        for (const tray of [fruit, pops]) {
            expect(tray.count).toBe(count);
            const spots = Array.from({ length: count }, (_, index) =>
                centre(tray, index),
            );
            for (const [index, spot] of spots.entries())
                for (const other of spots.slice(index + 1))
                    expect(spot.distanceTo(other)).toBeGreaterThan(0.32);
        }
    },
);

it("holds still for reduced motion and still shows the wait", () => {
    const { draw, freezer, market, fruit, pops, frost } = mountFreezer();
    freezer.feed(0, 100);
    for (const seconds of [100.05, 100.4, 102.5, 104.8]) {
        const { lift, shake } = draw(seconds, true);
        expect([lift, shake]).toEqual([0, 0]);
        expect(frost.count).toBe(0);
        if (fruit.count)
            expect(from(fruit, 0, freezerInAnchor(0))).toBeLessThan(0.001);
    }
    expect(draw(102.5, true).fill).toBeGreaterThan(0.3);
    freezer.freeze(105);
    market.frozenPops = 1;
    expect(draw(105, true).lift).toBe(0);
    expect(from(pops, 0, freezerOutAnchor(0))).toBeLessThan(0.001);
});

it("rewrites no stock while the machine rests", () => {
    const { draw, market, fruit, pops, frost } = mountFreezer();
    Object.assign(market, {
        freezerFruit: 2,
        frozenPops: 4,
        popAtSeconds: 0,
    });
    draw(200);
    draw(203);
    const versions = () =>
        [fruit, pops, frost].map(
            ({ instanceMatrix }) => instanceMatrix.version,
        );
    const before = versions();
    draw(203.5);
    draw(204);
    expect(versions()).toEqual(before);
});
