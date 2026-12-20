// @vitest-environment node
import {
    Box3,
    Matrix4,
    PerspectiveCamera,
    Vector3,
    WebGPUCoordinateSystem,
    WebGLCoordinateSystem,
} from "three";
import { expect, it } from "vitest";
import {
    createCarFade,
    stepCarFade,
    isCarBlockingView,
} from "../../../src/views/car/carNear";

it.each([WebGPUCoordinateSystem, WebGLCoordinateSystem] as const)(
    "hides a car enclosing the eye or cutting the near plane in system %i",
    (system) => {
        const camera = new PerspectiveCamera(60, 16 / 9, 0.1);
        camera.coordinateSystem = system;
        camera.updateProjectionMatrix();
        const matrix = new Matrix4();
        const bounds = new Box3(
            new Vector3(-0.4, -0.2, -0.6),
            new Vector3(0.4, 0.3, 0.6),
        );
        const clips = (x: number, z: number) =>
            isCarBlockingView(camera, {
                matrix: matrix.makeTranslation(x, 0, z),
                bounds,
                driver: new Vector3(-5, 0, -1),
                hidden: false,
            });
        expect(clips(0, 0)).toBe(true);
        expect(clips(0.45, -0.65)).toBe(true);
        expect(clips(0.55, -0.65)).toBe(false);
        expect(clips(0, -0.8)).toBe(false);
    },
);

it("keeps a crossing car out of sight until it clears the line to the driver", () => {
    const camera = new PerspectiveCamera(60, 16 / 9, 0.1);
    const matrix = new Matrix4();
    const bounds = new Box3(
        new Vector3(-0.4, -0.2, -0.6),
        new Vector3(0.4, 0.3, 0.6),
    );
    const driver = new Vector3(0, 0, -6.52);
    const blocked = (x: number, z: number, hidden = false) =>
        isCarBlockingView(camera, {
            matrix: matrix.makeTranslation(x, 0, z),
            bounds,
            driver,
            hidden,
        });
    expect(blocked(0.41, -2.11)).toBe(false);
    expect(blocked(0.39, -2.11)).toBe(true);
    expect(blocked(0.41, -2, true)).toBe(true);
    expect(blocked(0.47, -2, true)).toBe(false);
    expect(blocked(0, -7.8)).toBe(false);
    expect(blocked(0, 1)).toBe(false);
    expect(blocked(0, -0.65, true)).toBe(true);
    expect(blocked(0, 0, true)).toBe(true);
});

it("does not start hiding a teammate on a line below the frame", () => {
    const camera = new PerspectiveCamera(60, 16 / 9, 0.1);
    const bounds = new Box3(
        new Vector3(-0.4, -0.2, -0.6),
        new Vector3(0.4, 0.3, 0.6),
    );
    // The teammate's roof is in view but the driver's centre is not.
    const driver = new Vector3(0, -4, -6);
    const matrix = new Matrix4().makeTranslation(0, -1.33, -2);
    expect(
        isCarBlockingView(camera, { matrix, bounds, driver, hidden: false }),
    ).toBe(false);
    // A hide already in progress holds across the frame edge.
    expect(
        isCarBlockingView(camera, { matrix, bounds, driver, hidden: true }),
    ).toBe(true);
});

it("fades a crossing body before it meets the sight line and brings it back after clearance", () => {
    const camera = new PerspectiveCamera(60, 16 / 9, 0.1);
    const bounds = new Box3(
        new Vector3(-0.4, -0.2, -0.6),
        new Vector3(0.4, 0.3, 0.6),
    );
    const driver = new Vector3(0, 0, -6);
    const matrix = new Matrix4();
    const fade = createCarFade();
    const step = (x: number) =>
        stepCarFade(camera, {
            matrix: matrix.makeTranslation(x, 0, -2),
            bounds,
            driver,
            seconds: 1 / 60,
            fade,
        });
    // A stationary car beside the line stays solid.
    expect(step(1.2)).toBe(1);
    expect(step(1.2)).toBe(1);
    const approach = [1.1, 1, 0.9, 0.8, 0.7, 0.6, 0.5].map(step);
    expect(approach[3]).toBeGreaterThan(0);
    expect(approach[3]).toBeLessThan(1);
    expect(approach[6]).toBeLessThan(approach[3]);
    expect(step(0.39)).toBe(0);
    expect(step(-0.43)).toBe(0);
    expect(step(-0.46)).toBeGreaterThan(0);
    expect(step(-0.56)).toBeLessThan(1);
    for (let tick = 0; tick < 7; tick++) step(-0.7);
    expect(step(-0.7)).toBe(1);
});
