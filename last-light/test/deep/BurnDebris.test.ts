// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readLengthTilt } from "../../src/deep/BurnDebris";
import { Debris } from "../../src/deep/burnScatter";

//  The burnt debris laid along the slope under it, so neither end of a
//  fallen limb floats or sinks.

/** A ground rising 0.1 m a metre toward +x. */
const rising = (x: number) => 0.1 * x;

describe("a fallen limb on a slope", () => {
    it("tilts its +x end up the slope", () => {
        const limb = {
            kind: Debris.Limb,
            x: 10,
            z: 5,
            yawRadians: 0,
            scale: 1,
        };
        const tilt = readLengthTilt(limb, rising);
        expect(tilt.radians).toBeCloseTo(Math.atan(0.1), 5);
    });

    it("lies level across the slope, turned a quarter", () => {
        const limb = {
            kind: Debris.Limb,
            x: 10,
            z: 5,
            yawRadians: Math.PI / 2,
            scale: 1,
        };
        expect(readLengthTilt(limb, rising).radians).toBeCloseTo(0, 5);
    });

    it("tilts its +x end down where it points down the slope", () => {
        const branch = {
            kind: Debris.Branch,
            x: 10,
            z: 5,
            yawRadians: Math.PI,
            scale: 0.5,
        };
        const tilt = readLengthTilt(branch, rising);
        expect(tilt.radians).toBeCloseTo(-Math.atan(0.1), 5);
    });

    it("lays a stone flat on the ground under it", () => {
        const stone = {
            kind: Debris.Stone,
            x: 10,
            z: 5,
            yawRadians: 1,
            scale: 0.5,
        };
        expect(readLengthTilt(stone, rising)).toEqual({
            radians: 0,
            foot: rising(10),
        });
    });

    /** Each end's height and place, as the engine tilts the copy about
     *  its origin and stands its lowest point on the foot. */
    const readEnds = (
        piece: { x: number; z: number; yawRadians: number; scale: number },
        span: readonly [number, number],
        tilt: { radians: number; foot: number },
    ) => {
        const rise = (end: number) =>
            end * piece.scale * Math.sin(tilt.radians);
        const lowest = Math.min(rise(span[0]), rise(span[1]));
        return span.map((end) => ({
            x:
                piece.x +
                end *
                    piece.scale *
                    Math.cos(tilt.radians) *
                    Math.cos(piece.yawRadians),
            y: tilt.foot + rise(end) - lowest,
        }));
    };

    it("lays a centred limb along a steep bank, both ends on the ground", () => {
        const steep = (x: number) => 1.2 * x;
        const limb = {
            kind: Debris.Limb,
            x: 10,
            z: 5,
            yawRadians: 0,
            scale: 0.8,
        };
        const tilt = readLengthTilt(limb, steep);
        expect(tilt.radians).toBeCloseTo(Math.atan(1.2), 5);
        for (const end of readEnds(limb, [-1.4, 1.4], tilt))
            expect(end.y).toBeCloseTo(steep(end.x), 5);
    });

    it("lays a branch pointing down a steep bank, both ends on the ground", () => {
        const steep = (x: number) => 0.7 * x;
        const branch = {
            kind: Debris.Branch,
            x: 10,
            z: 5,
            yawRadians: Math.PI,
            scale: 0.4,
        };
        const tilt = readLengthTilt(branch, steep);
        for (const end of readEnds(branch, [0, 4.78], tilt))
            expect(end.y).toBeCloseTo(steep(end.x), 5);
    });
});
