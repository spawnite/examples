import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
    closeSeconds,
    CrackMaskChannel,
    CrackPart,
    openAfterSeconds,
    paintCrackFrame,
    paintCrackMask,
    paintCrackSteps,
    readCrackReach,
    readOpenSeconds,
    type CrackMask,
} from "../../src/combat/groundCracks";

const reach = 3.8;
const tellSeconds = 1.9;
const paint = (seed: number) =>
    paintCrackMask({
        reach,
        source: { x: 10.2, z: 10.2 },
        seed,
        isGrass: () => true,
    });

/** Each open texel's metres from the post and turn round it. */
function readCracks({ data, size, left, top }: CrackMask) {
    const cracks: { away: number; eighth: number }[] = [];
    for (let row = 0; row < size; row++)
        for (let column = 0; column < size; column++) {
            const part =
                data[(row * size + column) * 4 + CrackMaskChannel.Part];
            if (part === CrackPart.Pressed || part === CrackPart.Edge) continue;
            const x = left + (column + 0.5) / 16;
            const z = top + (row + 0.5) / 16;
            cracks.push({
                away: Math.hypot(x, z),
                eighth: Math.floor((Math.atan2(z, x) / Math.PI + 1) * 3.9999),
            });
        }
    return cracks;
}

/** The texels a frame paints, `sinceHit` seconds after the slam. */
function countPainted(sinceHit: number) {
    const mask = paint(1);
    const picture = new Uint8Array(mask.data.length);
    paintCrackFrame(
        mask,
        { seconds: tellSeconds + sinceHit, tellSeconds, sinceHit },
        readOpenSeconds(tellSeconds),
        picture,
    );
    return picture.filter((value, index) => index % 4 === 3 && value > 0)
        .length;
}

describe("the cracks of a slam", () => {
    it.each([1, 2, 3, 4, 5, 6])(
        "end at the edge of the hit all the way round, draw %i",
        (seed) => {
            const cracks = readCracks(paint(seed));
            expect(
                Math.max(...cracks.map(({ away }) => away)),
            ).toBeLessThanOrEqual(reach);
            for (let eighth = 0; eighth < 8; eighth++) {
                const farthest = Math.max(
                    ...cracks
                        .filter((crack) => crack.eighth === eighth)
                        .map(({ away }) => away),
                );
                expect(farthest).toBeGreaterThan(reach * 0.85);
            }
        },
    );

    it.each([
        { x: 10.2, z: 10.2 },
        { x: 0, z: 0 },
        { x: -3.31, z: 7.77 },
    ])(
        "mark every texel the hit reaches and none past it, post at $x, $z",
        (source) => {
            const mask = paintCrackMask({
                reach,
                source,
                seed: 1,
                isGrass: () => true,
            });
            const { data, size, left, top } = mask;
            const opens = readOpenSeconds(tellSeconds);
            const wrong: string[] = [];
            for (const seconds of [
                0,
                1,
                tellSeconds - 0.01,
                tellSeconds,
                tellSeconds + 0.12,
            ]) {
                //  No clod is up yet at 0: one stands up past the rim.
                const spill = seconds === 0 ? 0 : 0.5;
                const picture = new Uint8Array(data.length);
                paintCrackFrame(
                    mask,
                    { seconds, tellSeconds, sinceHit: seconds - tellSeconds },
                    opens,
                    picture,
                );
                for (let row = 0; row < size; row++)
                    for (let column = 0; column < size; column++) {
                        const away = Math.hypot(
                            left + (column + 0.5) / 16,
                            top + (row + 0.5) / 16,
                        );
                        const isPainted =
                            picture[(row * size + column) * 4 + 3] > 0;
                        if (away <= reach && !isPainted)
                            wrong.push(`${seconds} s, ${away.toFixed(2)} m`);
                        if (away > reach + spill && isPainted)
                            wrong.push(`${seconds} s, ${away.toFixed(2)} m`);
                    }
            }
            expect(wrong).toEqual([]);
        },
    );

    it("gives every clod a place beside its crack", () => {
        for (let seed = 1; seed <= 20; seed++)
            for (const { column, row } of paint(seed).clods) {
                expect(column).toBeGreaterThanOrEqual(0);
                expect(row).toBeGreaterThanOrEqual(0);
            }
    });

    it("draws the same cracks for the same slam and others for the next", () => {
        expect(paint(4).data).toEqual(paint(4).data);
        expect(paint(4).data).not.toEqual(paint(5).data);
    });

    it("touches the rim on the slam, not before, and stands still between bursts", () => {
        expect(readCrackReach(tellSeconds, tellSeconds)).toBe(1);
        expect(readCrackReach(tellSeconds - 0.03, tellSeconds)).toBeLessThan(1);
        expect(readCrackReach(0.5, tellSeconds)).toBe(
            readCrackReach(0.6, tellSeconds),
        );
    });

    it("opens each texel as the run of cracks passes it", () => {
        const opens = readOpenSeconds(tellSeconds);
        for (const order of [10, 60, 130, 200, 255])
            expect(readCrackReach(opens[order], tellSeconds)).toBeCloseTo(
                order / 255,
                3,
            );
    });

    it("closes over a second and leaves nothing", () => {
        const open = countPainted(0.3);
        const closing = countPainted(openAfterSeconds + closeSeconds / 2);
        expect(closing).toBeGreaterThan(0);
        expect(closing).toBeLessThan(open / 2);
        expect(countPainted(openAfterSeconds + closeSeconds)).toBe(0);
    });

    it("draws the hit's edge from the first frame and fills behind the cracks", () => {
        const mask = paint(1);
        const opens = readOpenSeconds(tellSeconds);
        /** Each texel's metres from the post, its eighth and its alpha. */
        const readFrame = (seconds: number) => {
            const picture = new Uint8Array(mask.data.length);
            paintCrackFrame(
                mask,
                { seconds, tellSeconds, sinceHit: seconds - tellSeconds },
                opens,
                picture,
            );
            const texels: {
                away: number;
                eighth: number;
                alpha: number;
                part: number;
            }[] = [];
            for (let row = 0; row < mask.size; row++)
                for (let column = 0; column < mask.size; column++) {
                    const texel = (row * mask.size + column) * 4;
                    const x = mask.left + (column + 0.5) / 16;
                    const z = mask.top + (row + 0.5) / 16;
                    texels.push({
                        away: Math.hypot(x, z),
                        eighth: Math.floor(
                            (Math.atan2(z, x) / Math.PI + 1) * 3.9999,
                        ),
                        alpha: picture[texel + 3],
                        part: mask.data[texel + CrackMaskChannel.Part],
                    });
                }
            return texels;
        };
        const first = readFrame(0);
        for (let eighth = 0; eighth < 8; eighth++) {
            const rim = first.filter(
                (texel) =>
                    texel.eighth === eighth &&
                    texel.away > reach - 4 / 16 &&
                    texel.away < reach,
            );
            const drawn = rim.filter(({ alpha }) => alpha >= 230);
            expect(drawn.length / rim.length).toBeGreaterThan(0.4);
        }
        expect(
            first.filter(
                ({ away, alpha }) => away > reach + 1 / 16 && alpha > 0,
            ),
        ).toEqual([]);
        const half = tellSeconds / 2;
        const reached = readCrackReach(half, tellSeconds) * reach;
        const filled = readFrame(half).filter(
            ({ alpha, part }) => part === CrackPart.Pressed && alpha === 205,
        );
        expect(filled.length).toBeGreaterThan(100);
        expect(Math.max(...filled.map(({ away }) => away))).toBeLessThan(
            reached + 1 / 16,
        );
    });

    it("paints the same frames for a seed as the slam the maintainer approved", () => {
        //  Hashes of the frames below, with the hit's edge and the fill
        //  behind the cracks.
        const approved = {
            1: "21c2d8ced8c00a1a",
            2: "f8e0f27e1e44d445",
            3: "da1fe979a4287324",
        };
        const opens = readOpenSeconds(tellSeconds);
        for (const [seed, expected] of Object.entries(approved)) {
            const mask = paintCrackMask({
                reach,
                source: { x: 10.2, z: 10.2 },
                seed: Number(seed),
                isGrass: (x, z) => Math.floor(x * 2 + z * 3) % 2 === 0,
            });
            const hash = createHash("sha256");
            for (const seconds of [
                0, 0.1, 0.2394, 0.24, 0.5, 1, 1.85, 1.9, 2, 2.3, 2.6, 3.5,
            ]) {
                const picture = new Uint8Array(mask.data.length);
                paintCrackFrame(
                    mask,
                    { seconds, tellSeconds, sinceHit: seconds - tellSeconds },
                    opens,
                    picture,
                );
                hash.update(picture);
            }
            expect(hash.digest("hex").slice(0, 16)).toBe(expected);
        }
    });

    it("draws every frame before the first burst from the first step alone", () => {
        const opens = readOpenSeconds(tellSeconds);
        const whole = paint(2);
        const steps = paintCrackSteps({
            reach,
            source: { x: 10.2, z: 10.2 },
            seed: 2,
            isGrass: () => true,
        });
        const first = steps.next().value;
        const readFrame = (mask: CrackMask, seconds: number) => {
            const picture = new Uint8Array(mask.data.length);
            paintCrackFrame(
                mask,
                { seconds, tellSeconds, sinceHit: seconds - tellSeconds },
                opens,
                picture,
            );
            return picture;
        };
        while (!steps.next().done)
            for (const seconds of [0, opens[0] / 2, opens[0] - 0.001])
                expect(readFrame(first, seconds)).toEqual(
                    readFrame(whole, seconds),
                );
        expect(first.data).toEqual(whole.data);
        expect(first.clods).toEqual(whole.clods);
    });

    it("walks the cracks over several steps", () => {
        //  Each clod a walk throws reads its ground once.
        let clodsRead = 0;
        const steps = paintCrackSteps({
            reach,
            source: { x: 10.2, z: 10.2 },
            seed: 2,
            isGrass: () => {
                clodsRead += 1;
                return true;
            },
        });
        const readAfterStep: number[] = [];
        while (!steps.next().done) readAfterStep.push(clodsRead);

        const total = paint(2).clods.length;
        expect(readAfterStep[0]).toBe(0);
        expect(
            readAfterStep.filter((read) => read > 0 && read < total).length,
        ).toBeGreaterThan(3);
        expect(clodsRead).toBe(total);
    });
});
