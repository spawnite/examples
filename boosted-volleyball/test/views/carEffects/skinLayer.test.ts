// @vitest-environment node
import { Matrix4, PerspectiveCamera, Vector3 } from "three";
import { MathNode } from "three/webgpu";
import { describe, expect, it } from "vitest";
import { courtBallClear } from "../../../src/views/ball/ballClear";
import { CarSkin } from "../../../src/views/carEffects/carSkins";
import {
    ballAt,
    ballRadius,
    ballRing,
} from "../../../src/views/court/courtTuning";
import {
    atlasTiles,
    paintTexel,
} from "../../../src/views/carEffects/skinAtlas";
import {
    createSkinLayer,
    skinBloomedGlow,
} from "../../../src/views/carEffects/skinLayer";
import {
    readGround,
    stepAmount,
    stepPath,
    tideWater,
    type SkinFrame,
} from "../../../src/views/carEffects/skinTrails";

//  A sold skin's own effects in the scene's shared layer: Night Tide's water
//  beside its rear wheels and on the sand, Predator's heat on its tips and
//  the sand and its sparks, both meshes shared by every car.

const camera = new PerspectiveCamera();
camera.position.set(0, 2, 6);
camera.lookAt(0, 0, 0);
camera.updateMatrixWorld();

/** A frame of a car standing at the origin facing -z, `skin` boosting
 *  `litSeconds` after it lit, its rear wheels `lift` metres up. */
function frameOf(
    skin: CarSkin,
    { seconds = 1, litSeconds = 0.3, lift = 0, boost = 1 } = {},
): SkinFrame {
    const exit = (x: number) => ({
        node: {
            matrixWorld: new Matrix4().makeTranslation(x, 0.25 + lift, 0.9),
        },
        flameEnd: boost > 0 ? new Vector3(x, 0.3 + lift, 1.3) : null,
    });
    return {
        skin,
        reducedMotion: false,
        seconds,
        playSeconds: 1 / 60,
        wheels: [
            new Vector3(-0.5, tideWater.wheelRest + lift, 0.7),
            new Vector3(0.5, tideWater.wheelRest + lift, 0.7),
        ],
        right: new Vector3(1, 0, 0),
        up: new Vector3(0, 1, 0),
        back: new Vector3(0, 0, 1),
        speed: 10,
        glow: 1,
        boost,
        litSeconds: boost > 0 ? litSeconds : -1,
        stream: {
            at: new Vector3(0, 0.3 + lift, 0.9),
            way: new Vector3(0, 0, 1),
            length: 0.6,
        },
        exits: skin === CarSkin.ApexGt ? [exit(-0.15), exit(0.15)] : undefined,
    };
}

/** Steps one car of `skin` for `seconds` of boost at 60 frames a second,
 *  driving it -z at 10 m/s; answers the layer and the indices it drew. */
function drive(skin: CarSkin, seconds: number, options = {}) {
    const layer = createSkinLayer();
    const car = layer.addCar();
    let drawn = 0;
    for (let tick = 1; tick <= Math.round(seconds * 60); tick++) {
        const frame = frameOf(skin, { seconds: tick / 60, ...options });
        for (const wheel of frame.wheels)
            (wheel as Vector3).z -= (tick / 60) * 10;
        car.update(frame);
        drawn = layer.draw(camera);
    }
    const [glow] = layer.others;
    return {
        layer,
        car,
        drawn,
        paint: layer.mesh.geometry.drawRange.count,
        glow: glow.geometry.drawRange.count,
    };
}

describe("the skins' atlas", () => {
    it("draws a streak bright at its head, gone at its tail and its sides", () => {
        const [, tail] = paintTexel(atlasTiles.streak, 0.02, 0.5);
        const [, head] = paintTexel(atlasTiles.streak, 0.9, 0.5);
        const [, edge] = paintTexel(atlasTiles.streak, 0.9, 0.01);
        expect(tail).toBeLessThan(0.05);
        expect(head).toBeGreaterThan(0.6);
        expect(edge).toBeLessThan(0.05);
    });

    it("tiles the foam both ways, so a scrolled pattern shows no seam", () => {
        for (const at of [0.1, 0.4, 0.8]) {
            const [left] = paintTexel(atlasTiles.foam, 0, at);
            const [right] = paintTexel(atlasTiles.foam, 1 - 1e-6, at);
            expect(right).toBeCloseTo(left, 3);
        }
    });

    it("fades the soft tile from whole at its middle to nothing at its rim", () => {
        expect(paintTexel(atlasTiles.soft, 0.5, 0.5)[1]).toBeCloseTo(1, 6);
        expect(paintTexel(atlasTiles.soft, 0, 0.5)[1]).toBe(0);
    });
});

it.each([CarSkin.NightTide, CarSkin.ApexGt])(
    "draws fewer triangles at Low along the same %s path",
    (skin) => {
        const layer = createSkinLayer();
        const car = layer.addCar();
        for (let tick = 0; tick < 60; tick++) {
            const frame = frameOf(skin, { seconds: tick / 60 });
            for (const wheel of frame.wheels)
                wheel.addScaledVector(frame.back, -tick / 4);
            for (const exit of frame.exits ?? [])
                exit.flameEnd?.addScaledVector(frame.back, -tick / 4);
            car.update(frame);
        }
        const trail = (isLow: boolean) => {
            const triangles = layer.draw(camera, isLow) / 3;
            const { index, attributes, drawRange } = layer.mesh.geometry;
            let tail = -Infinity;
            if (!index || !attributes.position)
                throw new Error("Missing trail");
            for (let i = 0; i < drawRange.count; i++)
                tail = Math.max(tail, attributes.position.getZ(index.getX(i)));
            return { triangles, tail };
        };
        const full = trail(false);
        const low = trail(true);
        expect(low.triangles).toBeLessThan(full.triangles);
        expect(low.tail).toBeCloseTo(full.tail);
    },
);

describe("a laid path", () => {
    const path = () => ({
        places: Array.from({ length: 72 }, () => new Vector3()),
        ages: new Float32Array(72),
        breaks: new Uint8Array(72),
        count: 0,
        laid: 0,
        wasLaid: false,
    });

    it("fills the stretch a long frame passed over, and drops its points as they expire", () => {
        const laid = path();
        const step = {
            isLaid: true,
            seconds: 0.1,
            lifeSeconds: 0.5,
            spacing: 0.1,
        };
        stepPath(laid, new Vector3(0, 0, 0), step);
        stepPath(laid, new Vector3(0, 0, -0.5), step);
        expect(laid.count).toBeGreaterThanOrEqual(6);
        for (let frame = 0; frame < 6; frame++)
            stepPath(laid, new Vector3(), { ...step, isLaid: false });
        expect(laid.count).toBe(0);
    });

    it("holds as it is while no play passes", () => {
        const laid = path();
        const step = {
            isLaid: true,
            seconds: 0.05,
            lifeSeconds: 0.5,
            spacing: 0.1,
        };
        stepPath(laid, new Vector3(0, 0, 0), step);
        stepPath(laid, new Vector3(0, 0, -0.5), step);
        const count = laid.count;
        const ages = [...laid.ages];
        for (let frame = 0; frame < 20; frame++)
            stepPath(laid, new Vector3(0, 0, -0.5), { ...step, seconds: 0 });
        expect(laid.count).toBe(count);
        expect([...laid.ages]).toEqual(ages);
    });
});

it("keeps spray and heat clear of the drawn ball and its floor ring", () => {
    // Node tests can check the inputs but cannot evaluate pixel derivatives.
    // The overhead and across-net crossing recordings check the actual fade.
    const { mesh, others } = createSkinLayer();
    for (const node of [
        mesh.material.opacityNode,
        others[0].material.colorNode,
    ]) {
        const inputs = new Set<unknown>();
        node?.traverse((input) => inputs.add(input));
        expect(inputs.has(courtBallClear.centre)).toBe(true);
        expect(inputs.has(courtBallClear.radius)).toBe(true);
        expect(inputs.has(courtBallClear.on)).toBe(true);
        expect(inputs.has(ballAt)).toBe(true);
        expect(inputs.has(ballRadius)).toBe(true);
        expect(inputs.has(ballRing)).toBe(true);
        //  At a grazing angle both the ring depth and the outline width
        //  depend on the span of a pixel on the sand.
        const widths = [...inputs].filter(
            (input) => input instanceof MathNode && input.method === "fwidth",
        );
        expect(widths.length).toBeGreaterThanOrEqual(2);
    }
});

describe("Night Tide's water", () => {
    it("rises over its rise and falls over its fall", () => {
        const { riseSeconds, fallSeconds } = tideWater;
        expect(
            stepAmount(0, true, riseSeconds / 2, {
                rise: riseSeconds,
                fall: fallSeconds,
            }),
        ).toBeCloseTo(0.5, 6);
        expect(
            stepAmount(1, false, fallSeconds, {
                rise: riseSeconds,
                fall: fallSeconds,
            }),
        ).toBe(0);
    });

    it("lies on the sand only while the wheels run near it", () => {
        const on = frameOf(CarSkin.NightTide);
        const off = frameOf(CarSkin.NightTide, { lift: 1 });
        expect(readGround(on.wheels)).toBe(1);
        expect(readGround(off.wheels)).toBe(0);
    });

    it("lights the sand under both sills without boost, fades in a jump and costs no Low draw", () => {
        const layer = createSkinLayer();
        const car = layer.addCar();
        const [glow] = layer.others;
        const light = (lift: number, isLow = false) => {
            const frame = frameOf(CarSkin.NightTide, { boost: 0, lift });
            car.update(frame);
            layer.requestDraw(camera, frame.skin, isLow);
            for (const mesh of [glow, layer.mesh])
                if (mesh.visible) Reflect.apply(mesh.onBeforeRender, mesh, []);
            return glow.visible
                ? glow.geometry.getAttribute("color").getY(0)
                : 0;
        };
        const grounded = light(0);
        expect(grounded).toBeGreaterThan(0);
        expect(glow.geometry.drawRange.count).toBe(12);
        const positions = glow.geometry.getAttribute("position");
        expect(positions.getX(0)).toBeLessThan(0);
        expect(positions.getX(5)).toBeGreaterThan(0);
        expect(light(tideWater.groundReach / 2)).toBeCloseTo(grounded / 2);
        expect(light(1)).toBe(0);
        expect(light(0, true)).toBe(0);
        car.update(frameOf(CarSkin.NightTide));
        expect(layer.draw(camera, true)).toBeGreaterThan(0);
        expect(glow.visible).toBe(false);
    });

    it("keeps its jet's mist in the air, with less painted than on the sand", () => {
        const sand = drive(CarSkin.NightTide, 0.6).paint;
        const air = drive(CarSkin.NightTide, 0.6, { lift: 1 }).paint;
        expect(air).toBeGreaterThan(0);
        expect(air).toBeLessThan(sand / 3);
    });

    it("keeps the mist in place as the wheels leave the sand late in a match", () => {
        const layer = createSkinLayer();
        const car = layer.addCar();
        // Hold the clock and move the car a millimeter halfway through
        // takeoff. No water has built up on the wheels yet, just the jet.
        const mist = (lift: number) => {
            const frame = frameOf(CarSkin.NightTide, { seconds: 180, lift });
            car.update({ ...frame, playSeconds: 0 });
            expect(layer.draw(camera)).toBeGreaterThan(0);
            const { geometry } = layer.mesh;
            return geometry.getAttribute("position").array.slice();
        };
        const before = mist(0.25);
        const after = mist(0.251);
        const moved = after.map((value, index) =>
            Math.abs(value - (before[index] ?? 0)),
        );
        expect(Math.max(...moved)).toBeLessThan(0.01);
    });
});

describe("Predator's heat", () => {
    it("hides the tips, glow and sparks with the car after the camera moves", () => {
        const layer = createSkinLayer();
        const car = layer.addCar();
        const body = { visible: true };
        const frame = frameOf(CarSkin.ApexGt, { litSeconds: 0.05 });
        car.update({ ...frame, body });
        // The rig can hide a car after its step but before the batch draws.
        const lit = layer.draw(camera, true);
        body.visible = false;
        const hidden = layer.draw(camera, true);
        expect(hidden).toBeLessThan(lit);
        body.visible = true;
        expect(layer.draw(camera, true)).toBe(lit);

        // Even at rest the first frame seeds each ribbon with two points.
        // Clear the paths to isolate the two pools on the sand.
        body.visible = false;
        car.clear();
        expect(hidden).toBeGreaterThan(12);
        expect(layer.draw(camera, true)).toBe(12);
    });

    it("breathes at rest unless motion is reduced and flares faster than it cools", () => {
        const car = createSkinLayer().addCar();
        const heatGain = { value: 1 };
        let reducedMotion = false;
        const step = (seconds: number, boost = 0, playSeconds = 0.1) => {
            car.update({
                ...frameOf(CarSkin.ApexGt, { seconds, boost }),
                playSeconds,
                heatGain,
                reducedMotion,
            });
            return heatGain.value;
        };
        expect(step(0)).toBeCloseTo(0.49);
        expect(step(0.6)).toBeCloseTo(0.9);
        expect(step(1.8)).toBeCloseTo(0.08);
        expect(step(3)).toBeCloseTo(0.9);
        expect(step(3.05, 1, 0.05)).toBeGreaterThan(1.05);
        expect(step(3.1, 1, 0.05)).toBeCloseTo(1.5);
        expect(step(4.2, 1)).toBeCloseTo(1.5);
        expect(step(4.3)).toBeGreaterThan(1.3);
        reducedMotion = true;
        for (let tick = 1; tick <= 8; tick++) step(4.3 + tick / 10);
        expect(step(5.4)).toBe(1);
        expect(step(6.6)).toBe(1);
        expect(step(6.7, 1)).toBeCloseTo(1.5);
    });

    it("keeps the showroom face lit at the same phase and boost peak", () => {
        const car = createSkinLayer().addCar();
        const heatGain = { value: 1 };
        const step = (seconds: number, boost = 0, reducedMotion = false) => {
            car.update({
                ...frameOf(CarSkin.ApexGt, { seconds, boost }),
                playSeconds: 0.1,
                heatGain,
                isShowroom: true,
                reducedMotion,
            });
            return heatGain.value;
        };
        expect(step(0.6)).toBeCloseTo(0.9);
        expect(step(1.8)).toBeCloseTo(0.45);
        expect(step(3)).toBeCloseTo(0.9);
        expect(step(4.2, 0, true)).toBe(1);
        expect(step(4.3, 1)).toBeCloseTo(1.5);
    });

    it("leaves lime light on the sand and behind the car", () => {
        const layer = createSkinLayer();
        const car = layer.addCar();
        for (let tick = 0; tick < 12; tick++) {
            const frame = frameOf(CarSkin.ApexGt, { seconds: tick / 60 });
            for (const exit of frame.exits ?? [])
                exit.flameEnd?.addScaledVector(frame.back, -tick * 0.2);
            car.update(frame);
        }
        // Let go to stop the sparks. The pools and
        // ribbons still glow while the exhausts cool.
        car.update(frameOf(CarSkin.ApexGt, { boost: 0 }));
        for (const low of [true, false]) {
            layer.draw(camera, low);
            const geometry = layer.others[0].geometry;
            const index = geometry.index;
            if (!index) throw new Error("Missing heat mesh");
            const positions = geometry.getAttribute("position");
            const colors = geometry.getAttribute("color");
            let pool = false;
            let trail = false;
            for (let i = 0; i < geometry.drawRange.count; i++) {
                const v = index.getX(i);
                const y = positions.getY(v);
                if (y > 0.04 && positions.getZ(v) > 0) continue;
                if (colors.getW(v) <= 0 || colors.getY(v) <= 0) continue;
                if (y <= 0.04) pool = true;
                else trail = true;
                expect(colors.getY(v)).toBeGreaterThan(colors.getX(v));
                expect(colors.getX(v)).toBeGreaterThan(colors.getZ(v));
            }
            expect(pool).toBe(true);
            expect(trail).toBe(true);
        }
    });

    it("keeps the full taper behind the nozzle on alternate Low frames", () => {
        const layer = createSkinLayer();
        const car = layer.addCar();
        // At 10 m/s this lays a new point every other frame. Stop
        // drawing the pipes to measure only the two ribbons.
        for (const ticks of [30, 31]) {
            car.reset();
            for (let tick = 0; tick <= ticks; tick++) {
                const frame = frameOf(CarSkin.ApexGt, { seconds: tick / 60 });
                for (const exit of frame.exits ?? [])
                    exit.flameEnd?.addScaledVector(frame.back, -tick / 6);
                car.update(frame);
            }
            car.update({
                ...frameOf(CarSkin.ApexGt, { boost: 0 }),
                exits: [],
                playSeconds: 0,
            });
            const span = (isLow: boolean) => {
                layer.draw(camera, isLow);
                const { index, drawRange, attributes } = layer.mesh.geometry;
                if (!index || !attributes.position || !attributes.sprite)
                    throw new Error("Missing jet");
                let head = 0;
                let widest = 0;
                let near = 0;
                for (let i = 0; i < drawRange.count; i++) {
                    const vertex = index.getX(i);
                    const z = attributes.position.getZ(vertex);
                    const x = attributes.position.getX(vertex);
                    if (Math.abs(z - (1.3 - 28 / 6)) < 0.001)
                        head = Math.max(head, x);
                    if (z - (1.3 - ticks / 6) < 1.25) near = Math.max(near, x);
                    widest = Math.max(widest, x);
                    if (attributes.sprite.getW(vertex) >= 0)
                        throw new Error("Jet ink over the ball ring");
                }
                // Each outlet is 15 cm from the centre. The two bands
                // leave a gap for a car length, then their edges meet.
                expect(head).toBeGreaterThan(0.2);
                expect(near).toBeLessThan(0.3);
                expect(widest).toBeGreaterThan(0.3);
                return head;
            };
            expect(span(true)).toBeCloseTo(span(false), 5);
        }
    });

    it("keeps a fading trail equally bright with and without bloom", () => {
        const trail = (glow: number) => {
            const layer = createSkinLayer();
            const car = layer.addCar();
            for (let tick = 0; tick < 12; tick++) {
                const frame = frameOf(CarSkin.ApexGt, { seconds: tick / 60 });
                for (const exit of frame.exits ?? [])
                    exit.flameEnd?.addScaledVector(frame.back, -tick * 0.2);
                car.update({ ...frame, glow });
            }
            // Only the laid light remains once the exits stop drawing.
            const off = frameOf(CarSkin.ApexGt, { boost: 0 });
            car.update({ ...off, exits: [], glow });
            layer.draw(camera);
            const { geometry } = layer.others[0];
            expect(geometry.drawRange.count).toBeGreaterThan(0);
            return geometry.getAttribute("color").array;
        };
        expect(trail(skinBloomedGlow)).toEqual(trail(1));
    });

    it("adds its light, and paints only the lime edge round its trails", () => {
        const { paint, glow } = drive(CarSkin.ApexGt, 0.6);
        expect(glow).toBeGreaterThan(0);
        expect(paint).toBeGreaterThan(0);
        expect(paint).toBeLessThan(glow);
    });

    it("throws its ignition's sparks only as the boost lights", () => {
        const early = drive(CarSkin.ApexGt, 0.3, { litSeconds: 0.05 }).glow;
        const late = drive(CarSkin.ApexGt, 0.3, { litSeconds: 2 }).glow;
        expect(early).toBeGreaterThan(late);
    });
});

describe("the stock car", () => {
    it("draws nothing in the skin layer", () => {
        const { drawn } = drive(CarSkin.Stock, 0.4);
        expect(drawn).toBe(0);
    });
});

describe("a change of body", () => {
    it("leaves nothing drawn once the last skinned car goes back to stock or leaves", () => {
        const tide = drive(CarSkin.NightTide, 0.4);
        expect(tide.paint).toBeGreaterThan(0);
        //  A stock car still holds the layer while the skinned one resets.
        tide.layer.addCar();
        tide.car.reset();
        expect(tide.layer.mesh.geometry.drawRange.count).toBe(0);
        const apex = drive(CarSkin.ApexGt, 0.4);
        expect(apex.glow).toBeGreaterThan(0);
        apex.layer.addCar();
        apex.car.remove();
        const [glow] = apex.layer.others;
        expect(glow.geometry.drawRange.count).toBe(0);
        expect(apex.layer.mesh.geometry.drawRange.count).toBe(0);
    });
});

it("keeps the match's nine embers on both tips and clears the tires in the Garage", () => {
    const layer = createSkinLayer();
    const car = layer.addCar();
    const mesh = layer.others[0];
    const sparks = (sparkClearance?: number) => {
        const frame = frameOf(CarSkin.ApexGt, { litSeconds: 2 });
        if (sparkClearance) frame.sparkClearance = sparkClearance;
        car.update(frame);
        layer.draw(camera);
        const position = mesh.geometry.getAttribute("position");
        const sprite = mesh.geometry.getAttribute("sprite");
        const result: Vector3[] = [];
        for (let i = 0; i < mesh.geometry.drawRange.count; i++) {
            const at = mesh.geometry.index?.getX(i) ?? i;
            if (sprite.getZ(at) === atlasTiles.streak)
                result.push(new Vector3().fromBufferAttribute(position, at));
        }
        return result;
    };
    const match = sparks();
    expect(match).toHaveLength(18 * 6);
    // First ember at each pipe in the unmodified match shot.
    expect(match[0].z).toBeCloseTo(0.959076, 5);
    expect(match[9 * 6].z).toBeCloseTo(1.032649, 5);
    const preview = sparks(0.1);
    expect(preview.length).toBeGreaterThan(0);
    expect(preview.every(({ z }) => z > 0.96)).toBe(true);
    expect(preview.every(({ x }) => x > -0.18)).toBe(true);
});
