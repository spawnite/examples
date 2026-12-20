// @vitest-environment node
import {
    BufferAttribute,
    BufferGeometry,
    Color,
    DataTexture,
    Mesh,
    MeshStandardMaterial,
} from "three";
import { expect, it } from "vitest";
import {
    isPainted,
    keepOwnColour,
    paintCar,
} from "../../../src/views/car/carPaint";
import { readDrawnUniforms, readNodeSlots } from "../programKeys";

/** A geometry of four vertices: the body's paint, the trim, the decal and
 *  an untinted part, as the model's `_tint` attribute marks them. */
function makeTinted() {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(12), 3),
    );
    geometry.setAttribute(
        "_tint",
        new BufferAttribute(
            new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
            3,
        ),
    );
    return geometry;
}

function readColour(geometry: BufferGeometry, index: number) {
    const colour = geometry.getAttribute("color");
    return [colour.getX(index), colour.getY(index), colour.getZ(index)];
}

it("writes the body's colour, the trim's and the decal's by the tint, and white elsewhere", () => {
    const geometry = makeTinted();
    paintCar(geometry, {
        body: new Color(1, 0.5, 0),
        trim: new Color(0, 0, 1),
        decal: new Color(0.2, 0.2, 0.2),
    });
    expect(readColour(geometry, 0)).toEqual([1, 0.5, 0]);
    expect(readColour(geometry, 1)).toEqual([0, 0, 1]);
    expect(readColour(geometry, 2).map((c) => c.toFixed(3))).toEqual([
        "0.200",
        "0.200",
        "0.200",
    ]);
    expect(readColour(geometry, 3)).toEqual([1, 1, 1]);
});

it("repaints in place, marking the colours for upload", () => {
    const geometry = makeTinted();
    const first = new Color(1, 0, 0);
    paintCar(geometry, { body: first, trim: first, decal: first });
    const colour = geometry.getAttribute("color") as BufferAttribute;
    const version = colour.version;
    paintCar(geometry, {
        body: new Color(0, 1, 0),
        trim: first,
        decal: first,
    });
    expect(geometry.getAttribute("color")).toBe(colour);
    expect(colour.version).toBeGreaterThan(version);
    expect(readColour(geometry, 0)).toEqual([0, 1, 0]);
});

it("leaves a geometry with no tint alone", () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
        "position",
        new BufferAttribute(new Float32Array(3), 3),
    );
    const white = new Color(1, 1, 1);
    paintCar(geometry, { body: white, trim: white, decal: white });
    expect(geometry.getAttribute("color")).toBeUndefined();
});

it("counts a part as painted only when its tint marks a vertex", () => {
    expect(isPainted(makeTinted())).toBe(true);
    const wheel = new BufferGeometry();
    wheel.setAttribute("position", new BufferAttribute(new Float32Array(6), 3));
    wheel.setAttribute("_tint", new BufferAttribute(new Float32Array(6), 3));
    expect(isPainted(wheel)).toBe(false);
    wheel.deleteAttribute("_tint");
    expect(isPainted(wheel)).toBe(false);
});

it("gives a mapped paint a colour node that keeps the map's own colour where its alpha falls", () => {
    const paint = new MeshStandardMaterial({ map: new DataTexture() });
    keepOwnColour(paint);
    expect(paint.colorNode).toBeTruthy();
    const plain = new MeshStandardMaterial();
    keepOwnColour(plain);
    expect(plain.colorNode ?? null).toBeNull();
});

it("tints a mapped paint by the bare colour of its mesh's own material, in every pass", () => {
    const paint = new MeshStandardMaterial({ map: new DataTexture() });
    paint.color.set("#d04020");
    keepOwnColour(paint);
    const mesh = new Mesh(undefined, paint);
    //  three's materialColor already carries the map, so the tinted branch
    //  reads the bare colour instead, from the mesh's own material even
    //  where a pass draws it with another, as a shadow's does.
    const colour = (drawnWith?: MeshStandardMaterial) =>
        readDrawnUniforms(
            (paint as unknown as { colorNode?: never }).colorNode,
            mesh,
            drawnWith,
        );
    expect(colour()).toEqual([paint.color.getHex()]);
    expect(colour(new MeshStandardMaterial({ color: "#00ff00" }))).toEqual([
        paint.color.getHex(),
    ]);
});

it("keys every car's coat from one file as one program, and draws each in its own colour", () => {
    const map = new DataTexture(new Uint8Array(4), 1, 1);
    const file = new MeshStandardMaterial({ name: "paint", map });
    const left = keepOwnColour(file.clone());
    const right = keepOwnColour(file.clone());
    expect(readNodeSlots(right)).toEqual(readNodeSlots(left));
    left.color.set("#ff8800");
    right.color.set("#2266ff");
    const colour = (material: MeshStandardMaterial) =>
        readDrawnUniforms(
            (material as unknown as { colorNode?: never }).colorNode,
            new Mesh(undefined, material),
        );
    expect(colour(left)).toEqual([left.color.getHex()]);
    expect(colour(right)).toEqual([right.color.getHex()]);
});
