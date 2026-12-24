// @vitest-environment node
import {
    InstancedMesh,
    Matrix4,
    Vector3,
    RingGeometry,
    Mesh,
    MeshBasicMaterial,
    Raycaster,
} from "three";
import { expect, it } from "vitest";
import {
    createPressMotion,
    setDial,
} from "../../../src/market/grove/pressMotion";
import { hopperAnchor, spoutAnchor } from "../../../src/market/grove/anchors";
import {
    createPress,
    dialCentre,
    dialTilt,
} from "../../../src/market/grove/workshopModels";
import { woodworkMaterial } from "../../../src/views/woodwork";
import { plateau } from "../../../src/land/layout";
import { stockSeconds } from "../../../src/market/products";
import { marketSpots } from "../../../src/market/layout";

it("leaves every solo bottle cap visible past the copper spout", () => {
    const machine = new Mesh(createPress(), woodworkMaterial);
    const [x, z] = marketSpots.pressBody;
    machine.position.set(x, plateau, z);
    machine.updateMatrixWorld();
    const towardCamera = new Vector3(
        0,
        Math.sin(-dialTilt),
        Math.cos(dialTilt),
    );
    const hidden = [];
    for (let index = 0; index < 4; index++) {
        const cap = new Vector3(...spoutAnchor(index));
        cap.y += 0.26;
        if (new Raycaster(cap, towardCamera).intersectObject(machine).length)
            hidden.push(index);
    }
    expect(hidden).toEqual([]);
    machine.geometry.dispose();
});

it("keeps the entire clock and bottle neck in front of the motor", () => {
    const motor = new Mesh(createPress(), woodworkMaterial);
    const right = new Vector3(1, 0, 0);
    const toCamera = new Vector3(0, 0, 1).applyAxisAngle(right, dialTilt);
    const centre = new Vector3(...dialCentre);
    const clock = new RingGeometry(0.54, 0.635, 60);
    const edge = clock.getAttribute("position");
    const points = [new Vector3(0, 0.42, 0.13)];
    for (let index = 0; index < edge.count; index++)
        points.push(new Vector3().fromBufferAttribute(edge, index).setZ(0.045));
    const blocked = points.filter((point) => {
        point.applyAxisAngle(right, dialTilt).add(centre);
        return new Raycaster(point, toCamera).intersectObject(motor).length > 0;
    });
    expect(blocked.length).toBe(0);
    clock.dispose();
    motor.geometry.dispose();
});

function mountPress() {
    const fruit = new InstancedMesh(undefined, undefined, 10);
    const bottles = new InstancedMesh(undefined, undefined, 10);
    const market = { pressLevel: 1, hopper: 1, spout: 0, bottleAtSeconds: 103 };
    const press = createPressMotion();
    const draw = (nowSeconds: number) =>
        press.draw({ market, fruit, bottles, nowSeconds, reduced: false });
    return { press, draw, market, fruit, bottles };
}

function centre(mesh: InstancedMesh, index: number) {
    const matrix = new Matrix4();
    mesh.getMatrixAt(index, matrix);
    return new Vector3().setFromMatrixPosition(matrix);
}

it("rolls one real input into the press and fills on the room clock without anticipating the cap", () => {
    const { draw, fruit, bottles, market } = mountPress();
    const start = draw(100);
    expect(start.fill).toBe(0);
    expect(fruit.count).toBe(1);
    expect(
        centre(fruit, 0).distanceTo(new Vector3(...hopperAnchor(0))),
    ).toBeLessThan(0.001);
    draw(100.6);
    expect(centre(fruit, 0).x).toBeGreaterThan(hopperAnchor(0)[0]);
    const half = draw(101.5);
    expect(half.share).toBeCloseTo(0.5);
    expect(half.fill).toBeGreaterThan(0);
    expect(half.fill).toBeLessThan(1);
    expect(fruit.count).toBe(0);
    expect(draw(103.05).fill).toBe(1);
    expect(bottles.count).toBe(0);
    market.hopper = 0;
    market.spout = 1;
    market.bottleAtSeconds = 0;
    expect(draw(103.1).fill).toBe(0);
    draw(103.5);
    expect(bottles.count).toBe(1);
    expect(
        centre(bottles, 0).distanceTo(new Vector3(...spoutAnchor(0))),
    ).toBeLessThan(0.001);
});

it.each([4, 7, 9, 10])(
    "holds every lime and bottle on a full %i-place press without running",
    (count) => {
        const { draw, fruit, bottles, market } = mountPress();
        Object.assign(market, {
            hopper: count,
            spout: count,
            bottleAtSeconds: 0,
        });
        expect(draw(200).share).toBe(0);
        expect(fruit.count).toBe(count);
        expect(bottles.count).toBe(count);
        for (const tray of [fruit, bottles]) {
            const positions = Array.from({ length: count }, (_, index) =>
                centre(tray, index),
            );
            for (const [index, point] of positions.entries()) {
                expect(point.z).toBeGreaterThan(5.3);
                for (const other of positions.slice(index + 1))
                    expect(point.distanceTo(other)).toBeGreaterThan(0.28);
            }
        }
    },
);

it("lands each incoming lime only after the flight unless motion is reduced", () => {
    const { press, market, fruit, bottles, draw } = mountPress();
    market.hopper = 2;
    press.feed(1, 100);
    draw(100.1);
    expect(fruit.count).toBe(1);
    draw(100.01 + stockSeconds);
    expect(fruit.count).toBe(2);
    press.feed(2, 100.3);
    market.hopper = 3;
    press.draw({ market, fruit, bottles, reduced: true, nowSeconds: 100.31 });
    expect(fruit.count).toBe(3);
});

it("pops only the new capped bottles out of the nozzle", () => {
    const { draw, market, bottles } = mountPress();
    market.spout = 1;
    draw(102);
    market.spout = 3;
    draw(103);
    expect(bottles.count).toBe(3);
    expect(
        centre(bottles, 0).distanceTo(new Vector3(...spoutAnchor(0))),
    ).toBeLessThan(0.001);
    expect(centre(bottles, 2).x).toBeLessThan(spoutAnchor(2)[0] - 0.5);
    draw(103.35);
    expect(
        centre(bottles, 2).distanceTo(new Vector3(...spoutAnchor(2))),
    ).toBeLessThan(0.001);
});

it("shows the clock and rising juice one half-cycle in, then clears both on idle", () => {
    const { draw, market } = mountPress();
    const dial = new RingGeometry(0.35, 0.44, 60);
    const liquid = new Mesh(undefined, new MeshBasicMaterial());
    const cap = new Mesh(undefined, new MeshBasicMaterial());
    setDial({ dial, liquid, cap, reading: draw(101.5) });
    expect(dial.drawRange.count).toBe(180);
    expect(liquid.visible).toBe(true);
    expect(liquid.scale.y).toBeGreaterThan(0);
    expect(liquid.scale.y).toBeLessThan(1);
    market.bottleAtSeconds = 0;
    setDial({ dial, liquid, cap, reading: draw(103.01) });
    expect(dial.drawRange.count).toBe(0);
    expect(liquid.visible).toBe(false);
    dial.dispose();
    liquid.geometry.dispose();
    liquid.material.dispose();
    cap.geometry.dispose();
    cap.material.dispose();
});

it("snaps the cap even when a waiting player takes the bottle on the same tick", () => {
    const { draw, press, market, fruit, bottles } = mountPress();
    expect(draw(102.99).cap).toBe(0);
    press.bottle(103);
    market.hopper = 0;
    market.bottleAtSeconds = 0;
    const clicked = draw(103.04);
    expect(clicked.cap).toBeGreaterThan(0);
    expect(clicked.fill).toBe(1);
    expect(bottles.count).toBe(0);
    expect(draw(103.14).cap).toBe(1);
    expect(draw(103.35).cap).toBe(0);
    expect(draw(103.35).fill).toBe(0);
    press.bottle(106);
    const still = press.draw({
        market,
        fruit,
        bottles,
        nowSeconds: 106.01,
        reduced: true,
    });
    expect(still.cap).toBe(0);
    expect(still.fill).toBe(0);
});

it("seats the cap above a phone-sized column of juice with a fixed bottom", () => {
    const { draw, press, market } = mountPress();
    const dial = new RingGeometry(0.53, 0.61, 60);
    const liquid = new Mesh(undefined, new MeshBasicMaterial());
    const cap = new Mesh(undefined, new MeshBasicMaterial());
    const show = (seconds: number) =>
        setDial({ dial, liquid, cap, reading: draw(seconds) });
    show(101.5);
    expect(cap.visible).toBe(false);
    const base = liquid.position.y - liquid.scale.y / 2;
    press.bottle(103);
    market.bottleAtSeconds = 0;
    show(103.04);
    const falling = cap.position.y;
    show(103.15);
    expect(cap.visible).toBe(true);
    expect(cap.position.y).toBeLessThan(falling);
    expect(cap.position.y).toBeGreaterThan(
        liquid.position.y + liquid.scale.y / 2,
    );
    expect(liquid.position.y - liquid.scale.y / 2).toBeCloseTo(base);
    expect((liquid.scale.x * 390) / 17.6).toBeGreaterThan(9);
    expect((liquid.scale.y * 390) / 17.6).toBeGreaterThan(12);
    show(103.4);
    expect(cap.visible).toBe(false);
    dial.dispose();
    liquid.geometry.dispose();
    cap.geometry.dispose();
    cap.material.dispose();
    liquid.material.dispose();
});

it("dispenses a clearly visible bottle under the nozzle before settling in a slot", () => {
    const { draw, market, bottles } = mountPress();
    draw(102.99);
    market.spout = 1;
    draw(103);
    const first = new Matrix4();
    bottles.getMatrixAt(0, first);
    expect((first.getMaxScaleOnAxis() * 0.28 * 390) / 17.6).toBeGreaterThan(9);
    const start = centre(bottles, 0);
    draw(103.16);
    expect(centre(bottles, 0).y).toBeGreaterThan(start.y);
    draw(103.4);
    expect(
        centre(bottles, 0).distanceTo(new Vector3(...spoutAnchor(0))),
    ).toBeLessThan(0.001);
});

it("times the fill arc from the upgraded press cycle", () => {
    const { market, draw } = mountPress();
    Object.assign(market, { pressLevel: 4, bottleAtSeconds: 102.1 });
    expect(draw(101.05).share).toBeCloseTo(0.5);
});
