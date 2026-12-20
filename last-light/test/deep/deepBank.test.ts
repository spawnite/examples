// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Color } from "three";
import {
    bankBuried,
    bankFarWidth,
    bankLayers,
    bankMoonShare,
    bankSegments,
    bankSmokeShare,
    bankSmokeSteps,
    createBankGeometry,
    readBankColor,
    readNominalCover,
    readBankEyeShare,
    readBankFarShare,
    readBankHomeShare,
    readBankSeen,
    readBankColorAt,
    readBankSmokeSteps,
    readSmokeInBank,
} from "../../src/deep/deepBank";
import { bandAirs, readDeepFogFrame } from "../../src/deep/DeepAir";
import {
    deepReachWidth,
    readDeepFogNightShare,
    woodsBackdropWidth,
} from "../../src/deep/deepFog";
import { Band } from "../../src/gathering/bands";
import { lineRadius, pine } from "../../src/night/dark";
import { arenaPastRim } from "../../src/night/table";

//  The bank of smoke along the Deep's line, as a camera in the valley sees
//  it: layers standing past the line that hide more of what stands deeper,
//  in the colour the Deep's own air closes in at the line, gone once the
//  camera is in the Deep's air or inside a running home's arena.

describe("the bank's cover", () => {
    it("hides nothing at the line and almost all past its last layer", () => {
        expect(readNominalCover(0)).toBe(0);
        expect(readNominalCover(-10)).toBe(0);
        const last = bankLayers[bankLayers.length - 1].depth;
        expect(readNominalCover(last)).toBeGreaterThan(0.95);
        expect(readNominalCover(last + 100)).toBe(readNominalCover(last));
    });

    it("thickens with depth, softly at its edge", () => {
        expect(readNominalCover(5)).toBeLessThan(0.3);
        expect(readNominalCover(25)).toBeGreaterThan(0.6);
        const depths = Array.from({ length: 80 }, (_, metre) => metre);
        const covers = depths.map(readNominalCover);
        for (let index = 1; index < covers.length; index++)
            expect(covers[index]).toBeGreaterThanOrEqual(covers[index - 1]);
    });

    it("rises with depth, so it reads as a bank and not a wall", () => {
        for (let index = 1; index < bankLayers.length; index++) {
            expect(bankLayers[index].depth).toBeGreaterThan(
                bankLayers[index - 1].depth,
            );
            expect(bankLayers[index].height).toBeGreaterThan(
                bankLayers[index - 1].height,
            );
        }
    });
});

describe("the bank's share at the camera", () => {
    it.each([
        [-150, 1],
        [-15, 1],
        [0, 1],
        [deepReachWidth / 2, 0.5],
        [deepReachWidth, 0],
        [200, 0],
    ])("is %s metres past the line: %s", (depth, share) => {
        expect(readBankEyeShare(depth)).toBeCloseTo(share);
    });

    it("gives way to a running home's arena round the camera", () => {
        const home = { x: 0, z: 0, radius: 30, presence: 1 };
        const wall = home.radius + arenaPastRim;
        expect(readBankHomeShare({ x: 10, z: 0 }, [home])).toBe(0);
        expect(readBankHomeShare({ x: wall, z: 0 }, [home])).toBe(0);
        expect(
            readBankHomeShare({ x: wall + woodsBackdropWidth / 2, z: 0 }, [
                home,
            ]),
        ).toBeCloseTo(0.5);
        expect(
            readBankHomeShare({ x: wall + woodsBackdropWidth, z: 0 }, [home]),
        ).toBe(1);
        expect(
            readBankHomeShare({ x: 10, z: 0 }, [{ ...home, presence: 0.25 }]),
        ).toBeCloseTo(0.75);
        expect(readBankHomeShare({ x: 10, z: 0 }, [])).toBe(1);
    });
});

describe("the bank's colour", () => {
    //  The Deep's grade drains its air's colour about Rec. 709 luminance,
    //  so the bank seen from the valley takes the same drain.
    const drain = (color: Color, saturation: number) => {
        const luma = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
        return new Color(luma, luma, luma).lerp(color, 1 + saturation);
    };

    it.each([0, 300, 600, 840, 1100, 1300, 1540, 1650])(
        "is the Deep's air at the line, as its grade drains it, at cycle second %s",
        (cycleSecond) => {
            const inside = new Color();
            readDeepFogFrame(
                { depthPastLine: 0, cycleSecond, fullReach: 1000 },
                inside,
            );
            const nightShare = readDeepFogNightShare(cycleSecond);
            const { day, night } = bandAirs[Band.First];
            const saturation =
                day.saturation +
                (night.saturation - day.saturation) * nightShare;
            const bank = readBankColor(cycleSecond, new Color());
            const drained = drain(inside, saturation);
            expect(bank.r).toBeCloseTo(drained.r, 5);
            expect(bank.g).toBeCloseTo(drained.g, 5);
            expect(bank.b).toBeCloseTo(drained.b, 5);
        },
    );

    it("turns from the line to the valley's air outside it", () => {
        expect(readBankFarShare(0)).toBe(0);
        expect(readBankFarShare(10)).toBe(0);
        expect(readBankFarShare(-bankFarWidth / 2)).toBeCloseTo(0.5);
        expect(readBankFarShare(-bankFarWidth)).toBe(1);
        expect(readBankFarShare(-500)).toBe(1);
    });

    it("keeps the Deep's air by day however far, and turns by night", () => {
        const atLine = readBankColorAt(0, 0, new Color());
        expect(readBankColorAt(0, 1, new Color()).equals(atLine)).toBe(true);
        const nightLine = readBankColorAt(1, 0, new Color());
        const nightFar = readBankColorAt(1, 1, new Color());
        const moon = new Color("#16264a");
        const expected = nightLine.clone().lerp(moon, bankMoonShare);
        expect(nightFar.r).toBeCloseTo(expected.r, 5);
        expect(nightFar.b).toBeCloseTo(expected.b, 5);
        expect(nightFar.b).toBeGreaterThan(nightFar.r);
    });
});

describe("the bank's geometry", () => {
    const readHeight = (x: number, z: number) => 0.01 * x - 0.02 * z + 5;
    const geometry = createBankGeometry(readHeight);
    const position = geometry.getAttribute("position");
    const bank = geometry.getAttribute("bank");

    it("stands each layer on its own circle past the line", () => {
        const columns = bankSegments + 1;
        expect(position.count).toBe(bankLayers.length * columns * 2);
        bankLayers.forEach(({ depth }, layer) => {
            for (const column of [0, 17, bankSegments]) {
                const vertex = (layer * columns + column) * 2;
                const x = position.getX(vertex) - pine.x;
                const z = position.getZ(vertex) - pine.z;
                expect(Math.hypot(x, z)).toBeCloseTo(lineRadius + depth, 3);
            }
        });
    });

    it("buries each foot and raises each top over the ground under it", () => {
        const columns = bankSegments + 1;
        bankLayers.forEach(({ height, opacity }, layer) => {
            const vertex = (layer * columns + 40) * 2;
            const x = position.getX(vertex);
            const z = position.getZ(vertex);
            const ground = readHeight(x, z);
            expect(position.getY(vertex)).toBeCloseTo(ground - bankBuried);
            expect(position.getY(vertex + 1)).toBeCloseTo(ground + height);
            expect(bank.getX(vertex)).toBeCloseTo(opacity);
            expect(bank.getY(vertex)).toBe(0);
            expect(bank.getY(vertex + 1)).toBe(1);
        });
    });

    it("draws two triangles a segment a layer", () => {
        expect(geometry.getIndex()?.count).toBe(
            bankLayers.length * bankSegments * 6,
        );
    });
});

describe("a camp's smoke in the bank", () => {
    const smoke = new Color(0.55, 0.535, 0.515);

    it("steps with the bank the camera sees and the bank's own hour", () => {
        expect(
            readBankSmokeSteps({ share: 0, nightShare: 0, farShare: 0 }),
        ).toEqual([0, 0, 0]);
        expect(
            readBankSmokeSteps({ share: 1, nightShare: 0.5, farShare: 1 }),
        ).toEqual([bankSmokeSteps, bankSmokeSteps / 2, bankSmokeSteps]);
    });

    it("reads the bank each scene drew on its own", () => {
        const outside = {};
        const inside = {};
        expect(readBankSeen(outside)).toEqual({
            share: 0,
            nightShare: 0,
            farShare: 0,
        });
        readBankSeen(outside).share = 1;
        expect(readBankSeen(inside).share).toBe(0);
        expect(readBankSeen(outside).share).toBe(1);
    });

    it("keeps its own colour where the camera sees no bank", () => {
        expect(
            readSmokeInBank(
                smoke,
                [0, bankSmokeSteps, bankSmokeSteps],
                new Color(),
            ).equals(smoke),
        ).toBe(true);
    });

    it("turns toward the bank's colour at the bank's hour", () => {
        const bank = readBankColorAt(0.5, 1, new Color());
        const outside = readSmokeInBank(
            smoke,
            [bankSmokeSteps, bankSmokeSteps / 2, bankSmokeSteps],
            new Color(),
        );
        expect(outside.r).toBeCloseTo(
            smoke.r + (bank.r - smoke.r) * bankSmokeShare,
        );
        expect(outside.b).toBeCloseTo(
            smoke.b + (bank.b - smoke.b) * bankSmokeShare,
        );
        //  The same step at another hour of the bank's own curve.
        const later = readSmokeInBank(
            smoke,
            [bankSmokeSteps, bankSmokeSteps, bankSmokeSteps],
            new Color(),
        );
        expect(later.equals(outside)).toBe(false);
    });
});
