// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    neighbourSilhouetteColor,
    paintFrameCanvas,
    paintNeighbourFigure,
    readFrameFirstRow,
} from "../../src/farm/neighbourGhost";

/** A 2 by 2 frame: three texels of the figure in their own colours, at
 *  full, half and faint alpha, and one empty. */
const readFrame = () =>
    new Uint8ClampedArray([
        200, 40, 40, 255, 40, 200, 40, 160, 40, 40, 200, 255, 0, 0, 0, 20,
    ]);

const readAlphas = (pixels: Uint8ClampedArray) =>
    [3, 7, 11, 15].map((at) => pixels[at]);

describe("paintNeighbourFigure", () => {
    it("draws the silhouette whole in its one colour, with no texel part-seen", () => {
        const pixels = readFrame();
        paintNeighbourFigure(pixels);
        expect(readAlphas(pixels)).toEqual([255, 255, 255, 0]);
        for (const at of [0, 4, 8])
            expect([...pixels.slice(at, at + 3)]).toEqual([
                ...neighbourSilhouetteColor,
            ]);
    });
});

describe("readFrameFirstRow", () => {
    //  A frame 3 rows tall, 5 rows down a sheet 20 rows tall: rows 5 to 7
    //  from the top, so rows 12 to 14 from the bottom.
    const frame = { x: 4, y: 5, width: 2, height: 3 };

    it.each([
        { isBottomRowFirst: false, first: 5 },
        { isBottomRowFirst: true, first: 12 },
    ])(
        "reads a frame from the image's top, or its foot where the image holds its bottom row first: %o",
        ({ isBottomRowFirst, first }) => {
            expect(
                readFrameFirstRow({ frame, imageHeight: 20, isBottomRowFirst }),
            ).toBe(first);
        },
    );
});

describe("paintFrameCanvas", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("paints the frame on a canvas kept off the GPU", () => {
        //  A GPU canvas uploads the whole sheet to draw one frame of it,
        //  and reads the frame back from the GPU process.
        const asked: unknown[] = [];
        const context = {
            setTransform: () => undefined,
            drawImage: () => undefined,
            getImageData: () => ({ data: readFrame() }),
            putImageData: () => undefined,
        };
        vi.stubGlobal("document", {
            createElement: () => ({
                getContext: (_kind: string, options?: unknown) => {
                    asked.push(options);
                    return context;
                },
            }),
        });
        paintFrameCanvas({
            image: { height: 4 } as CanvasImageSource & { height: number },
            isBottomRowFirst: false,
            frame: { x: 0, y: 0, width: 2, height: 2 },
        });
        expect(asked).toEqual([{ willReadFrequently: true }]);
    });
});
