import { Color, Vector3, type BufferGeometry } from "three";
import { expect, it } from "vitest";
import { createPopGeometry } from "../../../src/market/cues/pop";

interface Tint {
    point: Vector3;
    colour: Color;
}

function readTints(pop: BufferGeometry): Tint[] {
    const position = pop.getAttribute("position");
    const colour = pop.getAttribute("color");
    return Array.from({ length: position.count }, (_, index) => ({
        point: new Vector3().fromBufferAttribute(position, index),
        colour: new Color().fromBufferAttribute(colour, index),
    }));
}

const isWood = ({ r, b }: Color) => r > 0.3 && b < r * 0.45;

it("fits an ice pop in a centred slot at the size of the other goods", () => {
    const pop = createPopGeometry();
    pop.computeBoundingBox();
    const box = pop.boundingBox;
    if (!box) throw new Error("Expected a display mesh");
    expect(box.getCenter(new Vector3()).length()).toBeLessThan(0.01);
    const size = box.getSize(new Vector3());
    expect(size.x).toBeCloseTo(0.28);
    expect(size.y).toBeCloseTo(0.58);
    expect(size.z).toBeLessThan(0.28);
    expect(pop.getAttribute("color").count).toBe(
        pop.getAttribute("position").count,
    );
    pop.dispose();
});

it("points the wooden stick down below the ice", () => {
    const pop = createPopGeometry();
    const lowest = readTints(pop).filter(({ point }) => point.y < -0.25);
    expect(lowest.length).toBeGreaterThan(0);
    for (const { point, colour } of lowest) {
        expect(isWood(colour)).toBe(true);
        expect(Math.abs(point.x)).toBeLessThan(0.06);
    }
    pop.dispose();
});

it("crosses the lime with a cream stripe that climbs to one side on both faces", () => {
    const pop = createPopGeometry();
    const tints = readTints(pop);
    for (const side of [-1, 1]) {
        const cream = tints.filter(
            ({ point, colour }) =>
                point.z * side > 0.05 && colour.r > 0.7 && colour.b > 0.4,
        );
        const low = cream.filter(({ point }) => point.x < -0.06);
        const high = cream.filter(({ point }) => point.x > 0.06);
        expect(low.length).toBeGreaterThan(0);
        expect(high.length).toBeGreaterThan(0);
        const average = (points: Tint[]) =>
            points.reduce((sum, { point }) => sum + point.y, 0) / points.length;
        expect(average(high) - average(low)).toBeGreaterThan(0.08);
    }
    pop.dispose();
});
