// @vitest-environment node
import { MathUtils } from "three";
import { describe, expect, it } from "vitest";
import {
    glassFloors,
    insideLines,
    readWallPattern,
    readLowRows,
    readGlassCue,
    readInsideGlass,
    readInsideLines,
    readEdgeStroke,
    readInsideStroke,
    readOutsideGlass,
    type GlassMath,
    type InsideSight,
} from "../../../src/views/court/glassFloor";

//  The court's glass is never fully see-through where a face is in view:
//  from inside, outside a wall and above the roof, near and far, edge on
//  and where the lattice's cells shrink under a pixel. Only the holes
//  round the player's car and the ball clear it, so the play reads.

/** The rule's arithmetic on numbers: the shader runs the same rule on its
 *  nodes. */
const numbers: GlassMath<number> = {
    of: (value) => value,
    max: Math.max,
    plus: (a, b) => a + b,
    times: (a, b) => a * b,
    minus: (a, b) => a - b,
    over: (a, b) => a / b,
    oneMinus: (a) => 1 - a,
    saturate: (a) => MathUtils.clamp(a, 0, 1),
    ease: (from, to, at) => MathUtils.smoothstep(at, from, to),
};

/** One pixel of glass, face on and well away from the eye where `over`
 *  leaves it out. */
interface Sight {
    isOutside: boolean;
    resting: number;
    lattice: number;
    facing: number;
    eye: number;
    hole: number;
}

function readGlassOpacity(sight: Sight) {
    return sight.isOutside
        ? readOutsideGlass(numbers, sight).opacity
        : readInsideGlass(numbers, sight.resting);
}

function sight(over: Partial<Sight>): Sight {
    return {
        isOutside: false,
        resting: 0,
        lattice: 0,
        facing: 1,
        eye: 20,
        hole: 0,
        ...over,
    };
}

describe("the glass's floor", () => {
    //  Each row is a pixel of glass whose lattice today's fades take to
    //  nothing: by the eye's nearness, by an edge on look, by a cell under
    //  a pixel, or on a face the eye stands outside of.
    it.each([
        { name: "inside, far, its cells under a pixel", over: {} },
        { name: "inside, by the eye", over: { eye: 0.2 } },
        { name: "inside, edge on", over: { facing: 0 } },
        { name: "outside a wall, between lines", over: { isOutside: true } },
        {
            name: "outside a wall, on a line by the eye",
            over: { isOutside: true, lattice: 1, eye: 0.2 },
        },
        {
            name: "outside a wall, on a line edge on",
            over: { isOutside: true, lattice: 1, facing: 0 },
        },
        {
            name: "above the roof, far, its cells under a pixel",
            over: { isOutside: true, eye: 80 },
        },
    ])("never clears $name", ({ over }) => {
        expect(readGlassOpacity(sight(over))).toBeGreaterThan(0.02);
    });

    it("keeps a 4% veil inside and a 6% one outside", () => {
        expect(readGlassOpacity(sight({}))).toBeCloseTo(0.04, 9);
        expect(readGlassOpacity(sight({ isOutside: true }))).toBeCloseTo(
            0.06,
            9,
        );
    });

    it("keeps today's lattice inside where it is stronger than the floor", () => {
        expect(readGlassOpacity(sight({ resting: 0.3 }))).toBeCloseTo(0.3, 9);
    });

    it("draws the outside's lines at their strength away from the eye", () => {
        expect(
            readGlassOpacity(sight({ isOutside: true, lattice: 1 })),
        ).toBeCloseTo(glassFloors.outsideLine, 9);
    });

    //  A camera backed a few metres out past a wall looks through it at the
    //  play: the lines go, the veil stays. The metres are along the eye's
    //  ray, so toward a frame's edge the glass stands farther off.
    it.each([0.4, 2.5, 4])(
        "draws only the veil outside a wall %s m from the eye",
        (eye) => {
            const glass = readOutsideGlass(
                numbers,
                sight({ isOutside: true, lattice: 1, eye }),
            );
            expect(glass.line).toBe(0);
            expect(glass.opacity).toBeCloseTo(glassFloors.outsideVeil, 9);
        },
    );

    it("brings the outside's lines in from 4 m to whole by 12 m", () => {
        const at = (eye: number) =>
            readOutsideGlass(
                numbers,
                sight({ isOutside: true, lattice: 1, eye }),
            ).line;
        expect(at(5)).toBeGreaterThan(0);
        expect(at(5)).toBeLessThan(glassFloors.outsideVeil);
        expect(at(8)).toBeGreaterThan(at(5));
        expect(at(8)).toBeLessThan(glassFloors.outsideLine);
        expect(at(12)).toBeCloseTo(glassFloors.outsideLine, 9);
    });

    it("is stronger outside than inside, so a wall reads as a wall", () => {
        expect(glassFloors.outsideVeil).toBeGreaterThan(glassFloors.insideVeil);
        expect(glassFloors.outsideLine).toBeGreaterThan(
            glassFloors.outsideVeil,
        );
    });

    //  The play's read wins: the hole round the car or the ball clears
    //  the glass from outside, its edge soft.
    it.each([
        { hole: 1, most: 0 },
        { hole: 0.5, most: 0.5 },
        { hole: 0, most: 1 },
    ])(
        "clears from outside to $most of itself at a hole of $hole",
        ({ hole, most }) => {
            const whole = readGlassOpacity(
                sight({ isOutside: true, lattice: 1 }),
            );
            expect(
                readGlassOpacity(sight({ isOutside: true, lattice: 1, hole })),
            ).toBeCloseTo(whole * most, 9);
        },
    );
});

/** One pixel on a line of the lattice up a wall, face on, its cells well
 *  over a pixel and away from the car and the ball where `over` leaves it
 *  out. */
function readLine(over: Partial<InsideSight<number>>) {
    return readInsideLines(numbers, {
        lattice: 1,
        band: 1,
        eye: 25,
        facing: 1,
        cellPixels: 100,
        rise: 0,
        ...over,
    });
}

describe("the lattice above the walls", () => {
    it.each([7, 20, 83])(
        "keeps a quieter grid across the bend and roof at %s m",
        (eye) => {
            const line = (slope: number) =>
                readLine({ band: readWallPattern(numbers, slope), eye });
            const wall = readLine({ eye });
            expect(line(0)).toBe(wall);
            expect(line(0.15)).toBe(wall);
            expect(line(1)).toBeGreaterThan(glassFloors.insideVeil);
            expect(line(1)).toBeLessThan(0.75 * wall);
            for (let step = 1; step <= 100; step++) {
                const drop = line((step - 1) / 100) - line(step / 100);
                expect(drop).toBeGreaterThanOrEqual(0);
                expect(drop).toBeLessThan(0.01 * wall);
            }
            expect(line(1) + 0.24).toBeCloseTo(
                readLine({
                    band: readWallPattern(numbers, 1),
                    eye,
                    rise: 0.24,
                }),
            );
        },
    );
    it.each([
        { face: "first row", above: 2, height: 17, expected: 1 },
        { face: "middle rows", above: 5, height: 17, expected: 0.5 },
        { face: "high sky", above: 8, height: 17, expected: 0 },
        { face: "roof", above: 21, height: 17, expected: 0 },
        { face: "short wall", above: 1, height: 4, expected: 1 },
        { face: "low bend", above: 4, height: 4, expected: 0 },
        { face: "bend at the rail", above: 0, height: 0, expected: 0 },
    ])(
        "checks the lower row weight on the $face",
        ({ above, height, expected }) => {
            const band = readLowRows(numbers, above, height);
            expect(band).toBeCloseTo(expected);
            expect(
                readLine({ band, rise: insideLines.reveal }) -
                    readLine({ band }),
            ).toBeCloseTo(insideLines.reveal, 6);
        },
    );
});

describe("the local rebound cue", () => {
    it.each([
        // Height above the rail, distances to the ball and car, rise and minimum pixels.
        [2, 2.5, 6, 0.11, 1.35],
        [5, 2.5, 6, 0.175, 1.5],
        [8, 2.5, 6, 0.24, 2],
        [12, 4.25, 6, 0.12, 1.5],
        [12, 6, 6, 0, 1.35],
        [12, 6, 2.5, 0.11, 1.35],
        [12, 4.25, 2.5, 0.12, 1.5],
        [5, 4.25, 2.5, 0.11, 1.35],
    ])(
        "at %d m above the rail, ball %d m away, car %d m away",
        (above, ballDistance, carDistance, rise, pixels) => {
            const cue = readGlassCue(numbers, {
                lowRows: readLowRows(numbers, above, 17),
                ballDistance,
                carDistance,
            });
            expect(cue.rise).toBeCloseTo(rise, 6);
            expect(cue.minimumPixels).toBeCloseTo(pixels, 6);
        },
    );
});

// Keep a nearby rebound legible and leave a far ball a quiet background.
describe("the lines seen from inside", () => {
    const distances = [6, 10, 25, 45, 62];

    it("fade with distance to a quiet far wall", () => {
        const lines = distances.map((eye) => readLine({ eye }));
        expect(lines).toEqual([...lines].sort((a, b) => b - a));
        expect(readLine({ eye: 62 })).toBeLessThan(insideLines.near * 0.75);
    });

    it("stay over the veil everywhere, so the far end is found", () => {
        for (const eye of distances)
            expect(readLine({ eye })).toBeGreaterThan(glassFloors.insideVeil);
        expect(readLine({ eye: 62 })).toBeGreaterThan(
            glassFloors.insideVeil * 2,
        );
    });

    //  The rise round the car shows the wall it drives on, and is not a
    //  bright patch the rest of the wall fades away from.
    it("show a near rebound without rising past twice the local strength", () => {
        const near = readLine({ eye: 7, rise: insideLines.reveal });
        expect(near).toBeGreaterThan(readLine({ eye: 7 }));
        expect(near).toBeLessThan(readLine({ eye: 7 }) * 2);
    });

    it.each([
        {
            name: "right by the eye",
            over: { eye: 0.4, rise: insideLines.reveal },
        },
        { name: "edge on", over: { facing: 0.02, rise: insideLines.reveal } },
        { name: "where cells shrink to a few pixels", over: { cellPixels: 4 } },
        {
            name: "between lines",
            over: { lattice: 0, rise: insideLines.reveal },
        },
    ])("are gone $name, so none crawls or crosses the frame", ({ over }) => {
        expect(readLine(over)).toBe(0);
    });

    it("ease over every fade, with no step from one metre to the next", () => {
        for (let eye = 0; eye < 90; eye += 0.1)
            expect(
                Math.abs(readLine({ eye: eye + 0.1 }) - readLine({ eye })),
            ).toBeLessThan(insideLines.near / 10);
    });
});

interface StrokeOptions {
    pixel: number;
    phase: number;
    minimumPixels?: number;
}

describe("a line's stroke seen from inside", () => {
    /** The pixels a line covers more than half of, and its whole light in
     *  pixels, sampled at pixels `phase` of one off its middle. */
    function drawStroke({ pixel, phase, minimumPixels }: StrokeOptions) {
        const shares = Array.from({ length: 81 }, (_, index) =>
            readInsideStroke(numbers, {
                gap: Math.abs(index - 40 + phase) * pixel,
                pixel,
                line: 0.012,
                minimumPixels,
            }),
        );
        return {
            wide: shares.filter((share) => share > 0.5).length,
            light: shares.reduce((sum, share) => sum + share, 0),
        };
    }

    it.each([0.04, 0.08, 0.2])(
        "is under two pixels wide where a pixel spans %d m",
        (pixel) => {
            for (let phase = 0; phase < 1; phase += 0.1) {
                const stroke = drawStroke({ pixel, phase });
                expect(stroke.wide).toBeLessThanOrEqual(2);
                expect(stroke.light).toBeGreaterThan(0.9);
                expect(stroke.light).toBeLessThan(1.6);
            }
        },
    );

    it("keeps its light as it slides between two pixels, so none crawls", () => {
        const lights = Array.from(
            { length: 20 },
            (_, step) => drawStroke({ pixel: 0.08, phase: step / 20 }).light,
        );
        expect(Math.max(...lights) - Math.min(...lights)).toBeLessThan(0.1);
    });

    it.each([1, 1.25, 1.35, 1.5, 1.75, 2])(
        "keeps a %s pixel stroke steady through a pan",
        (minimumPixels) => {
            for (let offset = 0; offset < 20; offset++) {
                const cue = { phase: offset / 20, minimumPixels };
                expect(drawStroke({ pixel: 0.08, ...cue }).light).toBeCloseTo(
                    minimumPixels,
                    6,
                );
                expect(drawStroke({ pixel: 0.001, ...cue }).light).toBeCloseTo(
                    24,
                    6,
                );
            }
        },
    );

    it("draws at its own metres by the eye", () => {
        expect(drawStroke({ pixel: 0.001, phase: 0 }).light).toBeCloseTo(24, 0);
    });
});

//  The roof's seam runs along the edge of the bend it is drawn on, and the
//  roof past it draws none of it.
describe("the seam's stroke along the roof's edge", () => {
    /** Its whole light in pixels, `phase` of a pixel off the edge. */
    const draw = (pixel: number, phase: number, line = 0.03) =>
        Array.from({ length: 81 }, (_, index) => index + phase)
            .map((step) =>
                readEdgeStroke(numbers, { gap: step * pixel, pixel, line }),
            )
            .reduce((sum, share) => sum + share, 0);

    it.each([0.004, 0.02, 0.08, 0.3])(
        "keeps its light as the eye moves, a pixel spanning %d m",
        (pixel) => {
            const lights = Array.from({ length: 20 }, (_, step) =>
                draw(pixel, step / 20),
            );
            expect(Math.min(...lights)).toBeGreaterThan(0.9);
            expect(Math.max(...lights) - Math.min(...lights)).toBeLessThan(0.1);
        },
    );

    it("draws nothing past the edge", () => {
        for (const pixel of [0.004, 0.08])
            expect(
                readEdgeStroke(numbers, { gap: -pixel / 4, pixel, line: 0.03 }),
            ).toBeLessThan(0.01);
    });
});
