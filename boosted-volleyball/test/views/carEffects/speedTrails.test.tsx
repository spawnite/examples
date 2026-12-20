// @vitest-environment node
import { act, create } from "@react-three/test-renderer";
import { StrictMode } from "react";
import { Mesh, PerspectiveCamera, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { tuningEntries } from "../../../src/tuning/defaults";
import {
    createSpeedTrailLayer,
    isTrailLit,
    trailColors,
    trailLetGo,
    trailSpacing,
    useSpeedTrails,
    type CarSpeedTrails,
} from "../../../src/views/carEffects/speedTrails";

//  The thin trails off a car's rear wheels at top speed: lit from a speed
//  and let go a little under it, laid where the wheels pass and gone after
//  their seconds, every car's in one draw and none while nothing is laid.

const from = 22;
const frame = 1 / 60;
const lifeSeconds = 0.3;
/** The longest trail the tuning panel allows, seconds. */
const mostTrailSeconds = tuningEntries.motionSpeedTrailSeconds.max;

describe("the trails' switch", () => {
    it("lights at the speed and holds a little under it", () => {
        expect(isTrailLit(false, from - 0.1, from)).toBe(false);
        expect(isTrailLit(false, from, from)).toBe(true);
        expect(isTrailLit(true, from - trailLetGo + 0.1, from)).toBe(true);
        expect(isTrailLit(true, from - trailLetGo - 0.1, from)).toBe(false);
    });
});

describe("the trails' light", () => {
    it.each(Object.entries(trailColors))(
        "is violet at its %s, under the bloom",
        (_, color) => {
            expect(color.b).toBeGreaterThan(color.r);
            expect(color.r).toBeGreaterThan(color.g);
            expect(Math.max(color.r, color.g, color.b)).toBeLessThanOrEqual(1);
        },
    );

    it("lasts a short default, so four cars draw no lines across the court", () => {
        expect(
            tuningEntries.motionSpeedTrailSeconds.default,
        ).toBeLessThanOrEqual(0.15);
    });
});

describe("the trails", () => {
    const camera = new PerspectiveCamera();
    camera.position.set(0, 3, 10);
    camera.updateMatrixWorld();
    const left = new Vector3();
    const right = new Vector3();

    /** Drives `car` `seconds` at `speed` along -z, its wheels a metre
     *  apart at `x`, a frame of `frameSeconds` at a time with its trails
     *  `lifeSeconds` long, and answers whether it lays a trail after it. */
    function drive(
        car: CarSpeedTrails,
        options: {
            speed: number;
            seconds: number;
            at: { x: number; z: number };
            frameSeconds?: number;
            lifeSeconds?: number;
        },
    ) {
        const step = options.frameSeconds ?? frame;
        let isLaid = false;
        for (let time = 0; time < options.seconds; time += step) {
            options.at.z -= options.speed * step;
            left.set(options.at.x - 0.5, 0.1, options.at.z);
            right.set(options.at.x + 0.5, 0.1, options.at.z);
            isLaid = car.update({
                wheels: [left, right],
                speed: options.speed,
                from,
                lifeSeconds: options.lifeSeconds ?? lifeSeconds,
                frameSeconds: step,
            });
        }
        return isLaid;
    }

    it("tapers both ends of a released strip and fades near the lens", () => {
        const layer = createSpeedTrailLayer();
        const car = layer.addCar();
        const at = { x: 0, z: 0 };
        drive(car, { speed: 23, seconds: 0.2, at });
        drive(car, { speed: 0, seconds: frame, at });
        const count = layer.draw(camera);
        const { geometry } = layer.mesh;
        const place = geometry.getAttribute("position");
        const color = geometry.getAttribute("color");
        const width = (vertex: number) =>
            new Vector3()
                .fromBufferAttribute(place, vertex)
                .distanceTo(
                    new Vector3().fromBufferAttribute(place, vertex + 1),
                );
        const tail = geometry.index?.getX(count / 2 - 1) ?? 0;
        expect(width(0)).toBe(0);
        expect(width(tail)).toBe(0);
        expect(width(4)).toBeGreaterThan(0);
        expect(color.getZ(4)).toBeGreaterThan(0);
        const near = new PerspectiveCamera();
        near.position.fromBufferAttribute(place, 4);
        near.position.y += 0.1;
        expect(layer.draw(near)).toBe(count);
        expect(color.getZ(4)).toBe(0);
    });

    it("lays nothing and draws nothing under the speed", () => {
        const layer = createSpeedTrailLayer();
        const car = layer.addCar();
        expect(drive(car, { speed: 20, seconds: 1, at: { x: 0, z: 0 } })).toBe(
            false,
        );
        expect(layer.draw(camera)).toBe(0);
        expect(layer.mesh.visible).toBe(false);
    });

    it("lays points as the wheels pass and fades them after their seconds", () => {
        const layer = createSpeedTrailLayer();
        const car = layer.addCar();
        const at = { x: 0, z: 0 };
        expect(drive(car, { speed: 23, seconds: 1, at })).toBe(true);
        expect(layer.draw(camera)).toBeGreaterThan(0);
        expect(layer.mesh.visible).toBe(true);
        //  Each wheel's trail runs back about its seconds of travel.
        const laid = car.readLength(0);
        expect(laid).toBeGreaterThan(23 * lifeSeconds - 2 * trailSpacing);
        expect(laid).toBeLessThan(23 * lifeSeconds + 2 * trailSpacing);
        //  Slowed under the switch, the trail lays nothing more and is gone
        //  once its last point's seconds have passed.
        expect(drive(car, { speed: 15, seconds: 0.2, at })).toBe(true);
        expect(drive(car, { speed: 15, seconds: 0.15, at })).toBe(false);
        expect(layer.draw(camera)).toBe(0);
        expect(layer.mesh.visible).toBe(false);
    });

    it.each([30, 60, 144])(
        "lays the longest trail the panel allows whole at %i frames a second",
        (rate) => {
            const layer = createSpeedTrailLayer();
            const car = layer.addCar();
            const at = { x: 0, z: 0 };
            const options = {
                speed: 23,
                at,
                frameSeconds: 1 / rate,
                lifeSeconds: mostTrailSeconds,
            };
            drive(car, { ...options, seconds: 2 });
            const whole = 23 * mostTrailSeconds;
            const slack = 23 / rate + trailSpacing;
            expect(car.readLength(0)).toBeGreaterThan(whole - 2 * slack);
            expect(car.readLength(0)).toBeLessThan(whole + slack);
            //  Lengthened while it is laid, it grows to its new length.
            drive(car, { ...options, lifeSeconds: 0.3, seconds: 1 });
            drive(car, { ...options, seconds: 2 });
            expect(car.readLength(0)).toBeGreaterThan(whole - 2 * slack);
        },
    );

    /** The longest edge of any triangle `layer` draws, metres. */
    function readLongestEdge(layer: ReturnType<typeof createSpeedTrailLayer>) {
        const { geometry } = layer.mesh;
        const place = geometry.getAttribute("position");
        const index = geometry.index;
        const corners = [new Vector3(), new Vector3(), new Vector3()];
        let longest = 0;
        for (let at = 0; at < geometry.drawRange.count; at += 3) {
            for (const [corner, point] of corners.entries())
                point.fromBufferAttribute(place, index?.getX(at + corner) ?? 0);
            const [a, b, c] = corners;
            if (!a || !b || !c) continue;
            longest = Math.max(
                longest,
                a.distanceTo(b),
                b.distanceTo(c),
                c.distanceTo(a),
            );
        }
        return longest;
    }

    /** The furthest back along -z any drawn triangle reaches, and the
     *  nearest, z. */
    function readDrawnSpan(layer: ReturnType<typeof createSpeedTrailLayer>) {
        const { geometry } = layer.mesh;
        const place = geometry.getAttribute("position");
        let back = -Infinity;
        let front = Infinity;
        for (let at = 0; at < geometry.drawRange.count; at++) {
            const z = place.getZ(geometry.index?.getX(at) ?? 0);
            back = Math.max(back, z);
            front = Math.min(front, z);
        }
        return { back, front };
    }

    it("keeps each run apart and alive until it fades, however often it lights again", () => {
        const layer = createSpeedTrailLayer();
        const car = layer.addCar();
        const at = { x: 0, z: 0 };
        const longest = { lifeSeconds: mostTrailSeconds };
        drive(car, { speed: 23, seconds: 1, at, ...longest });
        //  Under the switch for a tenth of a second at a time: three runs.
        for (let crossing = 0; crossing < 2; crossing++) {
            drive(car, { speed: 20, seconds: 0.1, at, ...longest });
            drive(car, { speed: 23, seconds: 0.1, at, ...longest });
        }
        layer.draw(camera);
        expect(readLongestEdge(layer)).toBeLessThan(1);
        //  The first run, begun 1.4 s ago, still reaches back to its start.
        expect(readDrawnSpan(layer).back).toBeGreaterThan(-1);
        expect(car.readLength(0)).toBeLessThan(23 * 0.1 + trailSpacing);
        //  Its start fades once its seconds have passed.
        drive(car, { speed: 23, seconds: 0.3, at, ...longest });
        layer.draw(camera);
        expect(readDrawnSpan(layer).back).toBeLessThan(-3);
        expect(readLongestEdge(layer)).toBeLessThan(1);
        //  Shortened while laid, every run behind the new length is gone.
        drive(car, { speed: 23, seconds: 0.1, at, lifeSeconds: 0.3 });
        layer.draw(camera);
        const { back, front } = readDrawnSpan(layer);
        expect(back - front).toBeLessThan(23 * 0.3 + 2 * trailSpacing);
        //  A set-down drops every run.
        drive(car, { speed: 20, seconds: 0.1, at, ...longest });
        drive(car, { speed: 23, seconds: 0.05, at, ...longest });
        car.clear();
        expect(layer.draw(camera)).toBe(0);
    });

    it("starts again clean after the car is set down elsewhere", () => {
        const layer = createSpeedTrailLayer();
        const car = layer.addCar();
        const at = { x: 0, z: 0 };
        drive(car, { speed: 23, seconds: 0.5, at });
        car.clear();
        at.z = 40;
        drive(car, { speed: 23, seconds: 0.1, at });
        expect(car.readLength(0)).toBeLessThan(23 * 0.1 + trailSpacing);
    });

    it("draws every car's trails in its one mesh, past the cars it was made for", () => {
        const layer = createSpeedTrailLayer();
        const cars = Array.from({ length: 6 }, () => layer.addCar());
        const one = createSpeedTrailLayer();
        const alone = one.addCar();
        for (const [index, car] of cars.entries())
            drive(car, { speed: 23, seconds: 0.5, at: { x: index * 3, z: 0 } });
        drive(alone, { speed: 23, seconds: 0.5, at: { x: 0, z: 0 } });
        expect(layer.draw(camera)).toBe(6 * one.draw(camera));
        //  A car that leaves takes its trails with it.
        cars[0]?.remove();
        expect(layer.draw(camera)).toBe(5 * one.draw(camera));
    });
});

describe("useSpeedTrails", () => {
    type HeldTrails = ReturnType<typeof useSpeedTrails>;
    const held = new Map<string, HeldTrails>();
    let renderer: Awaited<ReturnType<typeof create>> | undefined;
    afterEach(async () => {
        await renderer?.unmount();
        renderer = undefined;
        held.clear();
    });

    function Car({ name }: { name: string }) {
        held.set(name, useSpeedTrails());
        return null;
    }

    /** The cars `names` in one scene, as a replayed effect runs them. */
    function Cars({ names }: { names: readonly string[] }) {
        return (
            <StrictMode>
                {names.map((name) => (
                    <Car key={name} name={name} />
                ))}
            </StrictMode>
        );
    }

    /** Every trail mesh mounted in the renderer's scene. */
    function readTrailMeshes() {
        const scene = renderer?.scene.instance;
        const meshes: Mesh[] = [];
        scene?.traverse((child) => {
            if (child instanceof Mesh && child.name === "speed trails")
                meshes.push(child);
        });
        return meshes;
    }

    /** Lays half a second of trail behind the held car `name`, at `x`. */
    function lay(name: string, x: number) {
        const camera = new PerspectiveCamera();
        camera.position.set(0, 3, 10);
        const left = new Vector3();
        const right = new Vector3();
        for (let step = 0; step < 30; step++) {
            left.set(x - 0.5, 0.1, -step * 23 * frame);
            right.set(x + 0.5, 0.1, -step * 23 * frame);
            held.get(name)?.update(
                {
                    wheels: [left, right],
                    speed: 23,
                    from,
                    lifeSeconds,
                    frameSeconds: frame,
                },
                camera,
            );
        }
    }

    it("keeps one mesh as a car replaces the last one and another joins", async () => {
        renderer = await create(<Cars names={["old"]} />);
        expect(readTrailMeshes()).toHaveLength(1);
        await act(async () => renderer?.update(<Cars names={["new"]} />));
        expect(readTrailMeshes()).toHaveLength(1);
        await act(async () =>
            renderer?.update(<Cars names={["new", "joined"]} />),
        );
        const meshes = readTrailMeshes();
        expect(meshes).toHaveLength(1);
        //  Both cars' trails draw in that mesh, twice one car's.
        lay("new", 0);
        const one = meshes[0]?.geometry.drawRange.count ?? 0;
        expect(one).toBeGreaterThan(0);
        lay("joined", 4);
        expect(meshes[0]?.geometry.drawRange.count).toBe(2 * one);
    });

    it("takes the mesh down with the last car", async () => {
        renderer = await create(<Cars names={["one", "two"]} />);
        await act(async () => renderer?.update(<Cars names={[]} />));
        expect(readTrailMeshes()).toHaveLength(0);
    });
});
