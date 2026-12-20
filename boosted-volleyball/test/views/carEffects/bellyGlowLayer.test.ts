// @vitest-environment node
import { Color, PerspectiveCamera, Texture, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { bellyGlow } from "../../../src/views/carEffects/bellyGlow";
import {
    createBellyGlowLayer,
    type BellyGlowLight,
} from "../../../src/views/carEffects/bellyGlowLayer";

//  The glow's sprite is painted on a canvas, which node has none of.
vi.mock("../../../src/views/effects/effectSprites", () => ({
    readGlow: () => new Texture(),
}));

//  Every car's belly glow in one mesh, so any number of cars lit at once
//  costs one draw: each lit glow one card facing the camera.

const camera = new PerspectiveCamera();

/** A glow lit at `x`, at whole brightness. */
function createLight(x: number): BellyGlowLight {
    return { isShown: true, place: new Vector3(x, 0.3, 0), brightness: 1 };
}

describe("createBellyGlowLayer", () => {
    it("draws every car's lit glow in its one mesh, and none that is out", () => {
        const layer = createBellyGlowLayer();
        const lights = [0, 2, 4, 6].map(createLight);
        for (const light of lights) layer.addCar(light);
        expect(layer.draw(camera)).toBe(4);
        expect(layer.mesh.visible).toBe(true);
        expect(layer.mesh.geometry.drawRange.count).toBe(4 * 6);
        const [first] = lights;
        if (first) first.isShown = false;
        expect(layer.draw(camera)).toBe(3);
        for (const light of lights) light.isShown = false;
        expect(layer.draw(camera)).toBe(0);
        expect(layer.mesh.visible).toBe(false);
    });

    it("lays a skin's light flat along its own halves, in its own colour, in the same mesh", () => {
        const layer = createBellyGlowLayer();
        const camera = new PerspectiveCamera();
        camera.position.set(0, 2, 6);
        camera.updateMatrixWorld();
        const place = new Vector3(1, 0.03, -2);
        layer.addCar({
            isShown: true,
            place,
            brightness: 0.5,
            color: new Color(0.1, 0.8, 0.7),
            halves: {
                across: new Vector3(0.1, 0, 0),
                up: new Vector3(0, 0, 0.4),
            },
        });
        expect(layer.draw(camera)).toBe(1);
        const position = layer.mesh.geometry.getAttribute("position");
        const color = layer.mesh.geometry.getAttribute("color");
        for (let corner = 0; corner < 4; corner++) {
            expect(position.getY(corner)).toBeCloseTo(place.y, 6);
            expect(Math.abs(position.getX(corner) - place.x)).toBeCloseTo(
                0.1,
                6,
            );
            expect(Math.abs(position.getZ(corner) - place.z)).toBeCloseTo(
                0.4,
                6,
            );
            expect(color.getY(corner)).toBeCloseTo(0.4, 6);
        }
    });

    it("draws no car it no longer holds", () => {
        const layer = createBellyGlowLayer();
        layer.addCar(createLight(0));
        const leaving = layer.addCar(createLight(2));
        leaving.remove();
        expect(layer.draw(camera)).toBe(1);
    });

    it("draws with one material every scene's layer shares, which a layer taken down never disposes", () => {
        expect(createBellyGlowLayer().mesh.material).toBe(
            createBellyGlowLayer().mesh.material,
        );
    });

    it("grows past the cars it was first made for", () => {
        const layer = createBellyGlowLayer();
        for (let car = 0; car < 9; car++) layer.addCar(createLight(car));
        expect(layer.draw(camera)).toBe(9);
    });

    it("lays a card the glow's size round its place, square to the camera", () => {
        const layer = createBellyGlowLayer();
        const light = createLight(1);
        layer.addCar(light);
        layer.draw(camera);
        const position = layer.mesh.geometry.getAttribute("position");
        const corners = [0, 1, 2, 3].map((corner) =>
            new Vector3().fromBufferAttribute(position, corner),
        );
        const [a, b, c] = corners;
        if (!a || !b || !c) throw new Error("the card has no corners");
        const middle = corners
            .reduce((sum, corner) => sum.add(corner), new Vector3())
            .divideScalar(4);
        expect(middle.distanceTo(light.place)).toBeCloseTo(0, 6);
        expect(a.distanceTo(b)).toBeCloseTo(bellyGlow.width, 6);
        expect(b.distanceTo(c)).toBeCloseTo(bellyGlow.height, 6);
        //  The default camera looks down -z, so the card lies in x and y.
        for (const corner of corners) expect(corner.z).toBeCloseTo(0, 6);
    });
});
