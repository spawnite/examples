// @vitest-environment node
import { Color, DataTexture, Mesh, MeshStandardMaterial } from "three";
import { expect, it } from "vitest";
import {
    digitCells,
    holdMarks,
    markCream,
    markLivery,
    markShare,
    readDigits,
    setMarks,
} from "../../../src/views/car/carMarks";
import { readDrawnUniforms, readNodeSlots } from "../programKeys";

it("draws a number's tens and ones, with a blank tens under ten", () => {
    const { blank } = digitCells;
    expect(readDigits(27)).toEqual({ tens: 2, ones: 7 });
    expect(readDigits(99)).toEqual({ tens: 9, ones: 9 });
    expect(readDigits(7)).toEqual({ tens: blank, ones: 7 });
    expect(readDigits(0)).toEqual({ tens: blank, ones: 0 });
    expect(readDigits(10)).toEqual({ tens: 1, ones: 0 });
});

it("keeps a number it cannot draw within 0 to 99, whole", () => {
    expect(readDigits(140)).toEqual({ tens: 9, ones: 9 });
    expect(readDigits(-3)).toEqual({ tens: digitCells.blank, ones: 0 });
    expect(readDigits(42.8)).toEqual({ tens: 4, ones: 2 });
    expect(readDigits(Number.NaN)).toEqual({ tens: 2, ones: 7 });
});

/** A colour's luminance in the linear working space, as the shader reads
 *  it. */
const lum = (c: Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

it("paints a far, filtered sample of the slash as the same mix of the paint and its dark band", () => {
    const white = new Color(1, 1, 1);
    const dark = new Color("#1a1818");
    const paint = new Color(markCream);
    for (const t of [0, 0.25, 0.5, 0.7, 1]) {
        const sample = white.clone().lerp(dark, t);
        const share = markShare(lum(sample));
        const expected = paint.clone().lerp(dark, t);
        //  The shader's sample plus the paint's step from white, per channel:
        //  three's Color.sub stops at zero.
        expect(sample.r + (paint.r - 1) * share).toBeCloseTo(expected.r, 3);
        expect(sample.g + (paint.g - 1) * share).toBeCloseTo(expected.g, 3);
        expect(sample.b + (paint.b - 1) * share).toBeCloseTo(expected.b, 3);
    }
});

it("leaves the dark band its own colour and gives white the whole paint", () => {
    expect(markShare(lum(new Color("#1a1818")))).toBeCloseTo(0, 6);
    expect(markShare(1)).toBe(1);
    expect(markShare(0)).toBe(0);
});

it("gives a sheet with a map its own marks, in the cream and 27 at first", () => {
    const material = new MeshStandardMaterial({
        map: new DataTexture(new Uint8Array(4), 1, 1),
    });
    const marks = markLivery(material);
    expect(marks).not.toBeNull();
    expect((material as { colorNode?: unknown }).colorNode).toBeDefined();
    expect(marks?.color.value.getHex()).toBe(new Color(markCream).getHex());
    expect([marks?.tens.value, marks?.ones.value]).toEqual([2, 7]);
});

it("sets a car's mark colour and number on its own marks", () => {
    const material = new MeshStandardMaterial({
        map: new DataTexture(new Uint8Array(4), 1, 1),
    });
    const marks = markLivery(material);
    if (!marks) throw new Error("no marks");
    setMarks(marks, "#63d9cf", 7);
    expect(marks.color.value.getHex()).toBe(new Color("#63d9cf").getHex());
    expect([marks.tens.value, marks.ones.value]).toEqual([digitCells.blank, 7]);
});

it("leaves a sheet with no map alone", () => {
    const material = new MeshStandardMaterial();
    expect(markLivery(material)).toBeNull();
    expect((material as { colorNode?: unknown }).colorNode).toBeFalsy();
});

it("keys every car's decal sheet as one program, and draws each car's own marks", () => {
    const map = new DataTexture(new Uint8Array(4), 1, 1);
    const file = new MeshStandardMaterial({ name: "livery", map });
    const left = file.clone();
    const right = file.clone();
    const leftMarks = markLivery(left);
    const rightMarks = markLivery(right);
    if (!leftMarks || !rightMarks) throw new Error("no marks");
    expect(readNodeSlots(right)).toEqual(readNodeSlots(left));
    const leftMesh = new Mesh(undefined, left);
    const rightMesh = new Mesh(undefined, right);
    holdMarks(leftMesh, leftMarks);
    holdMarks(rightMesh, rightMarks);
    setMarks(leftMarks, "#63d9cf", 7);
    setMarks(rightMarks, "#ff0000", 42);
    const drawn = (mesh: Mesh) =>
        readDrawnUniforms(
            (mesh.material as { colorNode?: never }).colorNode,
            mesh,
        );
    expect(drawn(leftMesh)).toEqual(
        expect.arrayContaining([
            new Color("#63d9cf").getHex(),
            digitCells.blank,
            7,
        ]),
    );
    expect(drawn(rightMesh)).toEqual(
        expect.arrayContaining([new Color("#ff0000").getHex(), 4, 2]),
    );
    //  A copy no car holds, such as a hidden warm copy, draws the default.
    expect(drawn(new Mesh(undefined, left))).toEqual(
        expect.arrayContaining([new Color(markCream).getHex(), 2, 7]),
    );
});
