// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Matrix4, Vector3, type BufferAttribute } from "three";
import { createDraws, followEye } from "../../src/border/BorderEmbers";
import { readShellRadius } from "../../src/border/BorderSmoke";
import {
    emberBand,
    emberCapacity,
    emberReach,
    glowVertices,
    isEmberLineNear,
    layEmbers,
    layGlow,
    listGlowIndices,
    type EmberLine,
    type LineEmber,
} from "../../src/border/emberLine";

//  The embers along the stop: on the ground, at the stop's own circle,
//  within reach of the camera, and placed by the stop rather than by it.

const radius = 1172;
const ground = (x: number, z: number) => Math.sin(x / 7) + z / 90;
const lineAt = (bearing: number, out: number): EmberLine => ({
    radius,
    middle: { x: 10, z: -4 },
    eye: {
        x: 10 + Math.cos(bearing) * out,
        y: ground(10 + Math.cos(bearing) * out, -4 + Math.sin(bearing) * out),
        z: -4 + Math.sin(bearing) * out,
    },
    reach: emberReach,
    readHeight: ground,
});
const listEmbers = (line: EmberLine) => {
    const embers: LineEmber[] = [];
    const count = layEmbers(line, (index, ember) => {
        expect(index).toBe(embers.length);
        embers.push({ ...ember });
    });
    expect(count).toBe(embers.length);
    return embers;
};
const measureOut = ({ middle }: EmberLine, at: { x: number; z: number }) =>
    Math.hypot(at.x - middle.x, at.z - middle.z);

//  Round the circle, and either side of the bearing where the angle turns
//  over.
describe.each([0, 1.1, Math.PI - 0.001, -Math.PI + 0.001, -0.8])(
    "from a camera by the stop at %f radians",
    (bearing) => {
        const line = lineAt(bearing, radius - 5);

        it("lays every ember on the ground, at the stop and just past it", () => {
            const embers = listEmbers(line);
            expect(embers.length).toBeGreaterThan(500);
            expect(embers.length).toBeLessThanOrEqual(emberCapacity);
            for (const ember of embers) {
                expect(ember.y).toBe(ground(ember.x, ember.z));
                const past = measureOut(line, ember) - radius;
                expect(past).toBeGreaterThanOrEqual(-emberBand.before);
                expect(past).toBeLessThanOrEqual(emberBand.past);
                expect(ember.brightness).toBeGreaterThan(0);
                expect(ember.brightness).toBeLessThanOrEqual(1);
                expect(
                    Math.hypot(ember.x - line.eye.x, ember.z - line.eye.z),
                ).toBeLessThan(emberReach);
            }
        });

        it("lays the glow's strip on the ground, dark at its sides and its ends", () => {
            const positions = new Float32Array(glowVertices * 3);
            const colours = new Float32Array(glowVertices * 3);
            layGlow(line, positions, colours);
            let brightest = 0;
            for (let vertex = 0; vertex < glowVertices; vertex++) {
                const [x, y, z] = positions.subarray(
                    vertex * 3,
                    vertex * 3 + 3,
                );
                expect(y - ground(x, z)).toBeGreaterThan(0);
                expect(y - ground(x, z)).toBeLessThan(0.1);
                const past = measureOut(line, { x, z }) - radius;
                const bright = colours[vertex * 3];
                brightest = Math.max(brightest, bright);
                if (
                    past < -emberBand.before + 0.01 ||
                    past > emberBand.past - 0.01 ||
                    Math.hypot(x - line.eye.x, z - line.eye.z) > emberReach
                )
                    expect(bright).toBe(0);
            }
            expect(brightest).toBeGreaterThan(0.3);
            expect(brightest).toBeLessThanOrEqual(1);
            expect(Math.max(...listGlowIndices())).toBe(glowVertices - 1);
        });
    },
);

/** Where the draws hold something lit. */
function listDrawn({ glints, glow }: ReturnType<typeof createDraws>) {
    const drawn: Vector3[] = [];
    if (glints.visible)
        for (let index = 0; index < glints.count; index++)
            drawn.push(
                new Vector3().setFromMatrixPosition(
                    new Matrix4().fromArray(
                        glints.instanceMatrix.array,
                        index * 16,
                    ),
                ),
            );
    const { position, color } = glow.geometry.attributes as Record<
        string,
        BufferAttribute
    >;
    if (glow.visible)
        for (let vertex = 0; vertex < glowVertices; vertex++)
            if (color.getX(vertex) > 0)
                drawn.push(new Vector3().fromBufferAttribute(position, vertex));
    return drawn;
}

//  Each walk in steps under the refill's metre, so most frames draw a line
//  laid from an earlier eye.
it.each([
    ["out past the stop", 1140, 0, [1, 0, 0], 40],
    ["in from past the stop", 1176, 0, [-1, 0, 0], 40],
    ["along the stop", 1168, 0, [0, 0, 1], 40],
    ["up over the stop", 1168, 0, [0, 1, 0], 24],
    ["down to the stop", 1168, 24, [0, -1, 0], 36],
    ["out and up", 1150, 0, [0.7, 0.7, 0], 30],
] as const)(
    "draws nothing the smoke's shell cuts, at any frame of a camera moving %s",
    (_, out, over, [outward, upward, aside], metres) => {
        const edge = 1200;
        const bearing = 0.5;
        const start = lineAt(bearing, out);
        const draws = createDraws();
        const line = { ...start, eye: { x: Infinity, y: Infinity, z: 0 } };
        let most = 0;
        for (let moved = 0; moved <= metres; moved += 0.3) {
            const eye = {
                x:
                    start.eye.x +
                    moved *
                        (Math.cos(bearing) * outward -
                            Math.sin(bearing) * aside),
                y: start.eye.y + over + moved * upward,
                z:
                    start.eye.z +
                    moved *
                        (Math.sin(bearing) * outward +
                            Math.cos(bearing) * aside),
            };
            followEye(line, eye, edge, draws);
            const drawn = listDrawn(draws);
            most = Math.max(most, drawn.length);
            const shell = readShellRadius(edge, measureOut(line, eye));
            for (const { x, y, z } of drawn)
                expect(
                    Math.hypot(x - eye.x, y - eye.y, z - eye.z),
                ).toBeLessThan(shell);
        }
        expect(most).toBeGreaterThan(50);
    },
);

it("holds each ember where it lies as the camera walks along the stop", () => {
    const place = ({ x, z, size }: LineEmber) =>
        `${x.toFixed(3)} ${z.toFixed(3)} ${size.toFixed(3)}`;
    const before = new Set(
        listEmbers(lineAt(0.5, radius - 5)).map((each) => place(each)),
    );
    const after = listEmbers(lineAt(0.5 + 6 / radius, radius - 5));
    const kept = after.filter((each) => before.has(place(each)));
    expect(kept.length / after.length).toBeGreaterThan(0.85);
});

it("holds the line as the camera crosses the bearing that turns over", () => {
    const before = lineAt(Math.PI - 0.6 / radius, radius - 5);
    const after = lineAt(-Math.PI + 0.6 / radius, radius - 5);
    const place = ({ x, z, size }: LineEmber) =>
        `${x.toFixed(3)} ${z.toFixed(3)} ${size.toFixed(3)}`;
    const held = new Set(listEmbers(before).map((each) => place(each)));
    const embers = listEmbers(after);
    expect(
        embers.filter((each) => held.has(place(each))).length / embers.length,
    ).toBeGreaterThan(0.95);
    //  The glow at the metre both see beside them is as bright.
    const readGlow = (line: EmberLine) => {
        const positions = new Float32Array(glowVertices * 3);
        const colours = new Float32Array(glowVertices * 3);
        layGlow(line, positions, colours);
        return new Map(
            Array.from({ length: glowVertices }, (_, vertex) => [
                `${positions[vertex * 3].toFixed(1)} ${positions[vertex * 3 + 2].toFixed(1)}`,
                colours[vertex * 3],
            ]),
        );
    };
    const from = readGlow(before);
    const shared = [...readGlow(after)].filter(([at]) => from.has(at));
    expect(shared.length).toBeGreaterThan(glowVertices * 0.9);
    for (const [at, bright] of shared)
        expect(Math.abs(bright - (from.get(at) ?? 0))).toBeLessThan(0.08);
});

it("draws only within reach of the stop", () => {
    expect(isEmberLineNear(lineAt(0, radius - emberReach + 1))).toBe(true);
    expect(isEmberLineNear(lineAt(0, radius - emberReach - 1))).toBe(false);
    expect(isEmberLineNear(lineAt(0, radius + emberReach + 1))).toBe(false);
});
