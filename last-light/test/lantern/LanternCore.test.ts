// @vitest-environment node
import { Group, Mesh, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import {
    advanceCoreClock,
    coreTexels,
    createFacingLanternCore,
    faceCoreTo,
    readCoreBreath,
    readCoreTexels,
} from "../../src/lantern/LanternCore";
import { flickerLight, readFlicker } from "../../src/lantern/PaintedFlame";

//  The carried lantern's glow: one soft core with no flame's shape in it,
//  steady but for a slow breath, while its light keeps the flame's flicker.

/** The core's brightness at a texel, the largest of its three colours. */
function readTexel(texels: Uint8Array, column: number, row: number) {
    const at = (row * coreTexels + column) * 4;
    return Math.max(texels[at], texels[at + 1], texels[at + 2]);
}

describe("the lantern's core", () => {
    const texels = readCoreTexels();
    const middle = coreTexels / 2;

    it("is brightest at its middle and falls to none at its rim", () => {
        const peak = readTexel(texels, middle, middle);
        expect(peak).toBe(255);
        for (const [column, row] of [
            [0, middle],
            [coreTexels - 1, middle],
            [middle, 0],
            [middle, coreTexels - 1],
        ])
            expect(readTexel(texels, column, row)).toBe(0);
    });

    it("falls off evenly every way, with no flame's tip or root", () => {
        //  Up and down from the middle alike, and left and right alike, so
        //  no teardrop and no wick reads in it.
        for (let step = 1; step < middle; step++) {
            const up = readTexel(texels, middle, middle - step);
            const down = readTexel(texels, middle, middle + step - 1);
            const left = readTexel(texels, middle - step, middle);
            const right = readTexel(texels, middle + step - 1, middle);
            expect(Math.abs(up - down)).toBeLessThanOrEqual(12);
            expect(Math.abs(left - right)).toBeLessThanOrEqual(12);
            expect(
                readTexel(texels, middle, middle - step),
            ).toBeLessThanOrEqual(readTexel(texels, middle, middle - step + 1));
        }
    });
});

describe("the core's breath", () => {
    const samples = Array.from({ length: 2000 }, (_, at) =>
        readCoreBreath(at / 100, 0.4),
    );

    it("swings a few percent at most", () => {
        for (const breath of samples)
            expect(Math.abs(breath)).toBeLessThan(0.1);
        expect(Math.max(...samples) - Math.min(...samples)).toBeGreaterThan(
            0.04,
        );
    });

    it("is slow: no step of a sixtieth of a second moves it a fifth of a percent", () => {
        for (let at = 0; at < 20; at += 1 / 60)
            expect(
                Math.abs(
                    readCoreBreath(at + 1 / 60, 0.4) - readCoreBreath(at, 0.4),
                ),
            ).toBeLessThan(0.002);
    });
});

describe("the core's clock", () => {
    it("runs on past a thousand seconds, so the breath never jumps", () => {
        let seconds = 999.99;
        const before = readCoreBreath(seconds, 1);
        seconds = advanceCoreClock(seconds, 1 / 60);
        expect(seconds).toBeGreaterThan(1000);
        expect(Math.abs(readCoreBreath(seconds, 1) - before)).toBeLessThan(
            0.002,
        );
    });
});

describe("the carried light's flicker", () => {
    it("swings the light round the intensity the game wrote, by the wave", () => {
        const light = { intensity: 15 };
        const held = { middle: 0, written: Number.NaN };
        flickerLight(light, held, 0.05 * readFlicker(1.3, 0.2));
        expect(light.intensity).toBeCloseTo(
            15 * (1 + 0.05 * readFlicker(1.3, 0.2)),
        );
        //  The flicker's own write is not taken for the game's.
        flickerLight(light, held, 0);
        expect(light.intensity).toBe(15);
        //  A new write by the game moves the middle.
        light.intensity = 6;
        flickerLight(light, held, 0.05);
        expect(light.intensity).toBeCloseTo(6.3);
    });
});

describe("the core's turn to the camera", () => {
    /** A core under a moved, turned and scaled chain, as a carrier's bones
     *  hold it, walked once as the scene's render walks it. */
    function hang() {
        const root = new Group();
        root.position.set(3, 1, -2);
        root.rotation.set(0.3, 1.1, -0.2);
        const arm = new Group();
        arm.position.set(0.4, 1.2, 0.1);
        arm.rotation.set(-0.7, 0.2, 0.9);
        arm.scale.setScalar(1.3);
        const core = new Mesh();
        core.position.set(0, -0.28, 0);
        root.add(arm);
        arm.add(core);
        root.updateMatrixWorld(true);
        return { root, arm, core };
    }

    it("faces the camera as three's lookAt does", () => {
        const camera = new Vector3(-4, 2.5, 6);
        const looked = hang();
        looked.core.lookAt(camera);
        const faced = hang();
        faceCoreTo(faced.core, camera);
        const [x, y, z, w] = faced.core.quaternion.toArray();
        const [lx, ly, lz, lw] = looked.core.quaternion.toArray();
        //  The same turn, whichever sign the quaternion carries.
        const sign = Math.sign(x * lx + y * ly + z * lz + w * lw);
        for (const [value, expected] of [
            [x, lx],
            [y, ly],
            [z, lz],
            [w, lw],
        ])
            expect(value * sign).toBeCloseTo(expected, 6);
    });

    it("draws facing the camera after its parent turned since the last frame, walking none of its parents in its draw", () => {
        const { root, arm, core: hung } = hang();
        //  The lantern's own core, hung where the bare mesh hung.
        const core = createFacingLanternCore();
        core.position.copy(hung.position);
        arm.remove(hung);
        arm.add(core);
        root.updateMatrixWorld(true);
        const camera = new PerspectiveCamera();
        camera.position.set(-4, 2.5, 6);
        camera.updateMatrixWorld();
        //  The carrier turns a quarter between frames; the scene's walk
        //  before the draw carries it to the core's parents, as a render
        //  does, and the core turns in the hook three calls as it draws.
        root.rotation.y += Math.PI / 2;
        root.updateMatrixWorld(true);
        const walks = [root, arm].map((each) => vi.spyOn(each, "updateMatrix"));
        const climbs = vi.spyOn(core, "updateWorldMatrix");
        const draw = core.onBeforeRender as (...args: unknown[]) => void;
        draw(null, null, camera, core.geometry, core.material, null);
        for (const walk of walks) expect(walk).not.toHaveBeenCalled();
        expect(climbs).not.toHaveBeenCalled();
        const normal = new Vector3(0, 0, 1)
            .transformDirection(core.matrixWorld)
            .normalize();
        const middle = new Vector3().setFromMatrixPosition(core.matrixWorld);
        const toCamera = camera.position.clone().sub(middle).normalize();
        expect(normal.dot(toCamera)).toBeCloseTo(1, 6);
        //  The place is the walk's: the turn moves no middle.
        expect(middle.toArray()).toEqual(
            new Vector3()
                .setFromMatrixPosition(
                    arm.matrixWorld.clone().multiply(core.matrix),
                )
                .toArray(),
        );
        core.material.dispose();
    });

    it("walks none of its parents, which a carrier's bones would make costly", () => {
        const { root, arm, core } = hang();
        const walks = [root, arm, core].map((each) =>
            vi.spyOn(each, "updateMatrix"),
        );
        const climbs = vi.spyOn(core, "updateWorldMatrix");
        faceCoreTo(core, new Vector3(-4, 2.5, 6));
        for (const walk of walks) expect(walk).not.toHaveBeenCalled();
        expect(climbs).not.toHaveBeenCalled();
    });
});
