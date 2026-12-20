// @vitest-environment node
import { PerspectiveCamera, Texture, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import {
    boostFire,
    createBurst,
    jumpCore,
    readLick,
    jumpFire,
    mostAmount,
    tickBurst,
    type Burst,
    type BurstLook,
} from "../../../src/views/carEffects/carBursts";
import {
    createCarFireLayer,
    leastPull,
} from "../../../src/views/carEffects/carFireLayer";

//  The fire's sprite is painted on a canvas, which node has none of.
vi.mock("../../../src/views/carEffects/carFireSprite", () => ({
    readFireLick: () => new Texture(),
}));
//  Nor does it have the renderer that builds the fire's node material.
vi.mock("@spawnite/engine/nodes", () => ({ inverseExposure: 1 }));

//  Every car's fire in one mesh: each burning lick one card, drawn while
//  one burns and hidden once every burst has burned out.

const camera = new PerspectiveCamera();
const frame = 1 / 60;

/** A car's three bursts. */
function createCarBursts(): Burst[] {
    return [
        createBurst(boostFire),
        createBurst(jumpFire),
        createBurst(jumpCore),
    ];
}

/** The jump's core drawn round, a lick with no stretch. */
const roundCore: BurstLook = { ...jumpCore, stretch: 0 };

/** Fires each of `bursts` at `amount`, then ages them by `seconds`. */
function burn(bursts: readonly Burst[], amount: number, seconds = 0) {
    for (const burst of bursts) {
        tickBurst(burst, { amount, frameSeconds: frame });
        if (seconds > 0) tickBurst(burst, { amount: 0, frameSeconds: seconds });
    }
}

describe("createCarFireLayer", () => {
    it("draws every car's burning licks in its one mesh", () => {
        const layer = createCarFireLayer();
        const first = createCarBursts();
        const second = createCarBursts();
        layer.addCar(first);
        const leaving = layer.addCar(second);
        const [, jump] = first;
        if (jump) burn([jump], 1);
        const [, otherJump] = second;
        if (otherJump) burn([otherJump], 1);
        expect(layer.draw(camera)).toBe(2 * jumpFire.count);
        expect(layer.mesh.visible).toBe(true);
        //  A car that leaves takes its fire with it.
        leaving.remove();
        expect(layer.draw(camera)).toBe(jumpFire.count);
    });

    it("hides its mesh once every burst has burned out", () => {
        const layer = createCarFireLayer();
        const bursts = createCarBursts();
        layer.addCar(bursts);
        burn(bursts, 1, 0.2);
        expect(layer.draw(camera)).toBe(0);
        expect(layer.mesh.visible).toBe(false);
        expect(layer.mesh.geometry.drawRange.count).toBe(0);
    });

    it("grows past the cars it was made for", () => {
        const layer = createCarFireLayer();
        const cars = Array.from({ length: 6 }, createCarBursts);
        for (const bursts of cars) {
            layer.addCar(bursts);
            burn(bursts, mostAmount);
        }
        const perCar =
            (boostFire.count + jumpFire.count + jumpCore.count) * mostAmount;
        expect(layer.draw(camera)).toBe(6 * perCar);
        expect(layer.mesh.geometry.drawRange.count).toBe(6 * perCar * 6);
        expect(layer.mesh.geometry.index?.count).toBeGreaterThanOrEqual(
            6 * perCar * 6,
        );
    });
});

describe("a fire card", () => {
    it("is drawn nearer the camera by its size or a rear tyre's width, whichever is more, at the same size on the screen", () => {
        const viewer = new PerspectiveCamera();
        viewer.position.set(0, 3, 10);
        viewer.lookAt(0, 0, 0);
        viewer.updateMatrixWorld();
        const layer = createCarFireLayer();
        const burst = createBurst(roundCore);
        layer.addCar([burst]);
        tickBurst(burst, { amount: 1 / roundCore.count, frameSeconds: 0 });
        expect(layer.draw(viewer)).toBe(1);
        const [lick] = burst.licks;
        if (!lick) throw new Error("the burst has no lick");
        const drawn = readLick(
            {
                place: new Vector3(),
                size: 0,
                red: 0,
                green: 0,
                blue: 0,
                alpha: 0,
            },
            burst,
            lick,
        );
        const place = layer.mesh.geometry.getAttribute("position");
        const corners = [0, 1, 2, 3].map((at) =>
            new Vector3().fromBufferAttribute(place, at),
        );
        const middle = corners
            .reduce((sum, corner) => sum.add(corner), new Vector3())
            .divideScalar(4);
        const far = viewer.position.distanceTo(drawn.place);
        //  At least a tyre's width nearer, so a lick that starts inside a
        //  tyre draws in front of it, never cut by it.
        expect(leastPull).toBeGreaterThanOrEqual(0.2);
        const near = far - Math.max(drawn.size, leastPull);
        expect(viewer.position.distanceTo(middle)).toBeCloseTo(near, 6);
        //  On the line from the camera to the lick.
        const toLick = drawn.place.clone().sub(viewer.position).normalize();
        const toCard = middle.clone().sub(viewer.position).normalize();
        expect(toCard.dot(toLick)).toBeCloseTo(1, 9);
        const [first, second] = corners;
        expect(first?.distanceTo(second ?? first)).toBeCloseTo(
            (drawn.size * near) / far,
            6,
        );
    });
});

describe("a stretched lick", () => {
    /** A camera on the z axis looking back at the middle. */
    const viewer = new PerspectiveCamera();
    viewer.position.set(0, 0, 10);
    viewer.lookAt(0, 0, 0);
    viewer.updateMatrixWorld();
    const look = { ...roundCore, stretch: 2 };

    /** The card one lick flying along `flight` is drawn as: its extent
     *  along the world's x and y. */
    function drawFlying(flight: Vector3) {
        const layer = createCarFireLayer();
        const burst = createBurst(look);
        layer.addCar([burst]);
        tickBurst(burst, { amount: 1 / look.count, frameSeconds: 0 });
        const [lick] = burst.licks;
        if (!lick) throw new Error("the burst has no lick");
        lick.start.set(0, 0, 0);
        lick.velocity.copy(flight);
        layer.draw(viewer);
        const place = layer.mesh.geometry.getAttribute("position");
        const corners = [0, 1, 2, 3].map((at) =>
            new Vector3().fromBufferAttribute(place, at),
        );
        const extent = (axis: "x" | "y") =>
            Math.max(...corners.map((corner) => corner[axis])) -
            Math.min(...corners.map((corner) => corner[axis]));
        return { along: extent("x"), across: extent("y") };
    }

    it("is drawn long along its flight across the screen", () => {
        const { along, across } = drawFlying(new Vector3(3, 0, 0));
        expect(along / across).toBeCloseTo(1 + look.stretch, 6);
    });

    it("is drawn round as it flies at the camera", () => {
        const { along, across } = drawFlying(new Vector3(0, 0, 3));
        expect(along / across).toBeCloseTo(1, 6);
    });
});
