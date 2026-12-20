import type { CharacterSheet } from "../kits/diorama-village/characters";

//  Hay Day and most builders show a character still to come as a solid
//  tinted silhouette; Animal Crossing shows no figure, only the plot's
//  sign naming who comes. A random per-pixel fade, as three.js's
//  `alphaHash` draws, re-rolls as the camera moves and reads as a fault,
//  so the cottage shows Hazel still to come as a solid silhouette.
/** The silhouette's one colour, a cool slate that reads on the meadow by
 *  day and on the dark doorway by night. */
export const neighbourSilhouetteColor = [0x7f, 0x8b, 0xa6] as const;

/** The share of its own colour the silhouette gives off, so it stands a
 *  step lighter than the wall behind it at night; by day the sun
 *  outweighs it. */
export const neighbourSilhouetteGlow = 0.12;

/** The alpha at and over which a sprite's texel is part of the figure. */
const figureAlpha = 128;

/** Paints `pixels`, one sprite frame as RGBA bytes, into the silhouette
 *  in place: every texel whole or gone, none part-seen, so the figure
 *  draws as a cut-out that holds still as the camera moves. */
export function paintNeighbourFigure(pixels: Uint8ClampedArray) {
    for (let at = 0; at < pixels.length; at += 4) {
        const isFigure = pixels[at + 3] >= figureAlpha;
        pixels[at + 3] = isFigure ? 255 : 0;
        if (isFigure) pixels.set(neighbourSilhouetteColor, at);
    }
}

/** What `paintFrameCanvas` takes. */
export interface PaintFrameCanvasOptions {
    /** The sheet's decoded image. */
    image: CanvasImageSource & { height: number };
    /** Whether `image` holds its bottom row first, as a sprite texture's
     *  image does where its `flipY` is false. */
    isBottomRowFirst: boolean;
    /** The frame's rectangle on the sheet, in texels from its top left. */
    frame: Pick<
        CharacterSheet["frames"][number],
        "x" | "y" | "width" | "height"
    >;
}

/** The first of `frame`'s rows in an image `imageHeight` rows tall: its
 *  top row, or its bottom row where the image holds its bottom row
 *  first. */
export function readFrameFirstRow({
    frame,
    imageHeight,
    isBottomRowFirst,
}: Pick<PaintFrameCanvasOptions, "frame" | "isBottomRowFirst"> & {
    imageHeight: number;
}) {
    return isBottomRowFirst ? imageHeight - frame.y - frame.height : frame.y;
}

/** A canvas of `frame` cut from `image` and painted as the silhouette, or null
 *  where the browser gives no 2D canvas, which it names on the console:
 *  the card over the door then stands alone. */
export function paintFrameCanvas({
    image,
    isBottomRowFirst,
    frame,
}: PaintFrameCanvasOptions): HTMLCanvasElement | null {
    const canvas = document.createElement("canvas");
    canvas.width = frame.width;
    canvas.height = frame.height;
    //  ponytail: a browser that cannot make a 2D context, out of memory or
    //  with canvases blocked, is known only at run time; a figure drawn
    //  through a node material would need no canvas.
    //  On the CPU: a GPU canvas uploads the whole sheet to draw one frame
    //  of it, and reads the frame back from the GPU process.
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
        console.warn(
            "Homestead's neighbour figure: the browser gave no 2D canvas to paint Hazel's figure, so the cottage shows her reputation card alone.",
        );
        return null;
    }
    //  An image that holds its bottom row first draws turned upright.
    if (isBottomRowFirst) context.setTransform(1, 0, 0, -1, 0, frame.height);
    context.drawImage(
        image,
        frame.x,
        readFrameFirstRow({
            frame,
            imageHeight: image.height,
            isBottomRowFirst,
        }),
        frame.width,
        frame.height,
        0,
        0,
        frame.width,
        frame.height,
    );
    context.setTransform(1, 0, 0, 1, 0, 0);
    const pixels = context.getImageData(0, 0, frame.width, frame.height);
    paintNeighbourFigure(pixels.data);
    context.putImageData(pixels, 0, 0);
    return canvas;
}
