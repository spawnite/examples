// @vitest-environment node
import {
    BufferAttribute,
    BufferGeometry,
    Mesh,
    MeshStandardMaterial,
    Object3D,
} from "three";
import { expect, it } from "vitest";
import { CarBody } from "../../../src/views/car/carBodies";
import { decalMaterial } from "../../../src/views/car/carFinish";
import { copySkinNumber } from "../../../src/views/car/skinNumber";

/** A stock sheet with the slash, then both doors' tens and ones. */
function makeStock() {
    const marks: number[] = [];
    const places: number[] = [];
    const index: number[] = [];
    const quad = (mark: number, x: number, z: number) => {
        const first = marks.length;
        for (const [dz, dy] of [
            [0, 0],
            [-0.08, 0],
            [-0.08, 0.09],
            [0, 0.09],
        ] as const) {
            marks.push(mark);
            places.push(x, 0.04 + dy, z + dz);
        }
        index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    };
    for (const x of [0.2555, -0.2555]) {
        quad(1, x, 0.2);
        quad(2, x, -0.12);
        quad(3, x, -0.2);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(places), 3),
    );
    geometry.setAttribute(
        "_mark",
        new BufferAttribute(new Float32Array(marks), 1),
    );
    geometry.setIndex(index);
    const material = new MeshStandardMaterial({ name: decalMaterial });
    return new Object3D().add(new Mesh(geometry, material));
}

it.each([CarBody.NightTide, CarBody.ApexGt])(
    "lays the stock car's digits alone on both of %s's doors, at one size",
    (body) => {
        const number = copySkinNumber(makeStock(), body);
        if (!number) throw new Error("No number.");
        const marks = number.geometry.getAttribute("_mark");
        expect(new Set(marks.array)).toEqual(new Set([2, 3]));
        expect(number.geometry.index?.count).toBe(24);
        number.geometry.computeBoundingBox();
        const box = number.geometry.boundingBox;
        if (!box) throw new Error("No box.");
        // On the door's plate, and smaller than the stock car's 9 cm.
        expect(box.max.x).toBeCloseTo(0.2555);
        expect(box.min.x).toBeCloseTo(-0.2555);
        const height = box.max.y - box.min.y;
        expect(height).toBeGreaterThan(0.054);
        expect(height).toBeLessThan(0.065);
        expect((box.max.z - box.min.z) / height).toBeCloseTo(0.16 / 0.09);
        // Clear of the crease along the door's top.
        expect(box.max.y).toBeLessThan(0.155);
    },
);

it("shares one geometry between a skin's cars, and leaves the stock car its own", () => {
    const stock = makeStock();
    const first = copySkinNumber(stock, CarBody.ApexGt);
    const second = copySkinNumber(stock, CarBody.ApexGt);
    expect(first).not.toBe(second);
    expect(first?.geometry).toBe(second?.geometry);
    expect(copySkinNumber(stock, CarBody.RallyBuggy)).toBeNull();
});
