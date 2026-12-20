// @vitest-environment node
import {
    BoxGeometry,
    DoubleSide,
    FrontSide,
    Group,
    Mesh,
    MeshStandardMaterial,
} from "three";
import { expect, it } from "vitest";
import {
    castsShadow,
    decalMaterial,
    finishCarMaterials,
} from "../../../src/views/car/carFinish";

/** A file's stripe, tail lamps and paint, shared by every car. */
function makeFile() {
    const stripe = new MeshStandardMaterial({
        name: "stripe",
        color: "#f3e2c2",
    });
    const lampRed = new MeshStandardMaterial({
        name: "lampRed",
        emissive: "#ff0503",
    });
    lampRed.emissiveIntensity = 3;
    const paint = new MeshStandardMaterial({ name: "paint" });
    const file = new Group();
    for (const material of [stripe, lampRed, paint])
        file.add(new Mesh(new BoxGeometry(), material));
    return { file, stripe, lampRed, paint };
}

it("lifts the stripe by 0.15 of its own colour, so its shaded half stays cream, the same however many cars mount", () => {
    const { file, stripe } = makeFile();
    const lifted = stripe.color.clone().multiplyScalar(0.15);
    for (let car = 0; car < 2; car++) {
        finishCarMaterials(file.clone(true));
        expect(stripe.emissive.r).toBeCloseTo(lifted.r, 6);
        expect(stripe.emissive.g).toBeCloseTo(lifted.g, 6);
        expect(stripe.emissive.b).toBeCloseTo(lifted.b, 6);
        expect(stripe.emissiveIntensity).toBe(1);
    }
});

it("dims the tail lamps from the file's 3 to 1.5, under the tone curve's shoulder, and leaves the paint alone", () => {
    const { file, lampRed, paint } = makeFile();
    finishCarMaterials(file.clone(true));
    expect(lampRed.emissiveIntensity).toBe(1.5);
    expect(paint.emissive.getHex()).toBe(0);
});

it("draws the decal sheet in front of the paint it floats 0.9 mm above, and leaves the paint's depth alone", () => {
    const { file, paint } = makeFile();
    const decal = new MeshStandardMaterial({
        name: decalMaterial,
        side: DoubleSide,
    });
    file.add(new Mesh(new BoxGeometry(), decal));
    finishCarMaterials(file.clone(true));
    expect(decal.polygonOffset).toBe(true);
    expect(decal.polygonOffsetFactor).toBeLessThan(0);
    expect(decal.polygonOffsetUnits).toBeLessThan(0);
    //  One pass: a blended double-sided material draws its back, then its
    //  front.
    expect(decal.side).toBe(FrontSide);
    expect(paint.polygonOffset).toBe(false);
});

it("casts a shadow from every part but the decal sheet, which lies on the paint", () => {
    expect(castsShadow(new MeshStandardMaterial({ name: decalMaterial }))).toBe(
        false,
    );
    expect(castsShadow(new MeshStandardMaterial({ name: "paint" }))).toBe(true);
    expect(castsShadow([new MeshStandardMaterial()])).toBe(true);
});
